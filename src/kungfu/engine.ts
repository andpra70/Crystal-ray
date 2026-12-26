import { KungFuAudio } from './audio';
import {
  CombatEvent,
  CombatSnapshot,
  KungFuGame,
  PLAYER_COLORS,
} from './game';
import { FighterPose, Vec3 } from './poses';
import { FRAGMENT_SHADER_SOURCE, VERTEX_SHADER_SOURCE } from './shaders';

export type CameraMode = 'dynamic' | 'arcade';

export interface EngineCallbacks {
  onSnapshot?: (snapshot: CombatSnapshot) => void;
  onMutedChange?: (muted: boolean) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  onError?: (message: string) => void;
  onContextLost?: (lost: boolean) => void;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-6) return [0, 0, -1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

interface Uniforms {
  resolution: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
  camPos: WebGLUniformLocation | null;
  camForward: WebGLUniformLocation | null;
  camRight: WebGLUniformLocation | null;
  camUp: WebGLUniformLocation | null;
  focalLength: WebGLUniformLocation | null;
  skyTop: WebGLUniformLocation | null;
  skyHorizon: WebGLUniformLocation | null;
  moonColor: WebGLUniformLocation | null;
  gongPulse: WebGLUniformLocation | null;

  pCapA: WebGLUniformLocation | null;
  pCapB: WebGLUniformLocation | null;
  pHead: WebGLUniformLocation | null;
  pBoundCenter: WebGLUniformLocation | null;
  pBoundRadius: WebGLUniformLocation | null;
  pColors: WebGLUniformLocation | null;
  pHitFlash: WebGLUniformLocation | null;
  pGuardGlow: WebGLUniformLocation | null;

  eCapA: WebGLUniformLocation | null;
  eCapB: WebGLUniformLocation | null;
  eHead: WebGLUniformLocation | null;
  eBoundCenter: WebGLUniformLocation | null;
  eBoundRadius: WebGLUniformLocation | null;
  eColors: WebGLUniformLocation | null;
  eHitFlash: WebGLUniformLocation | null;
  eGuardGlow: WebGLUniformLocation | null;

  eWeaponA: WebGLUniformLocation | null;
  eWeaponB: WebGLUniformLocation | null;

  projCount: WebGLUniformLocation | null;
  projPosSpin: WebGLUniformLocation | null;

  sparkCount: WebGLUniformLocation | null;
  sparkPosR: WebGLUniformLocation | null;
  sparkCol: WebGLUniformLocation | null;
}

function packPose(
  pose: FighterPose,
  capA: Float32Array,
  capB: Float32Array
): { cx: number; cy: number; cz: number; rad: number } {
  let minX = pose.head.center[0] - pose.head.radius;
  let maxX = pose.head.center[0] + pose.head.radius;
  let minY = pose.head.center[1] - pose.head.radius;
  let maxY = pose.head.center[1] + pose.head.radius;
  let minZ = pose.head.center[2] - pose.head.radius;
  let maxZ = pose.head.center[2] + pose.head.radius;

  for (let i = 0; i < 12; i++) {
    const c = pose.capsules[i];
    const o = i * 4;
    capA[o] = c.a[0];
    capA[o + 1] = c.a[1];
    capA[o + 2] = c.a[2];
    capA[o + 3] = c.r;

    capB[o] = c.b[0];
    capB[o + 1] = c.b[1];
    capB[o + 2] = c.b[2];
    capB[o + 3] = c.mat;

    minX = Math.min(minX, c.a[0] - c.r, c.b[0] - c.r);
    maxX = Math.max(maxX, c.a[0] + c.r, c.b[0] + c.r);
    minY = Math.min(minY, c.a[1] - c.r, c.b[1] - c.r);
    maxY = Math.max(maxY, c.a[1] + c.r, c.b[1] + c.r);
    minZ = Math.min(minZ, c.a[2] - c.r, c.b[2] - c.r);
    maxZ = Math.max(maxZ, c.a[2] + c.r, c.b[2] + c.r);
  }

  if (pose.weaponCapsule) {
    const w = pose.weaponCapsule;
    minX = Math.min(minX, w.a[0] - w.r, w.b[0] - w.r);
    maxX = Math.max(maxX, w.a[0] + w.r, w.b[0] + w.r);
    minY = Math.min(minY, w.a[1] - w.r, w.b[1] - w.r);
    maxY = Math.max(maxY, w.a[1] + w.r, w.b[1] + w.r);
    minZ = Math.min(minZ, w.a[2] - w.r, w.b[2] - w.r);
    maxZ = Math.max(maxZ, w.a[2] + w.r, w.b[2] + w.r);
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const rad =
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 0.14;
  return { cx, cy, cz, rad };
}

export class KungFuRaytraceEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private uniforms: Uniforms | null = null;

  public game: KungFuGame;
  public audio: KungFuAudio;
  private callbacks: EngineCallbacks;

  private cameraMode: CameraMode = 'dynamic';
  private camPos: Vec3 = [0, 2.2, 8.2];
  private camTarget: Vec3 = [0, 1.1, 0];
  private focalLength = 1.65;
  private zoomPunch = 0;
  private shakeAmp = 0;
  private gongPulse = 0;

  private contextLost = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private snapshotTimer = 0;

  // Preallocated uniform buffers
  private pCapA = new Float32Array(48);
  private pCapB = new Float32Array(48);
  private eCapA = new Float32Array(48);
  private eCapB = new Float32Array(48);
  private pColorArr = new Float32Array(12);
  private eColorArr = new Float32Array(12);
  private projArr = new Float32Array(16);
  private sparkPosArr = new Float32Array(64);
  private sparkColArr = new Float32Array(48);

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.audio = new KungFuAudio();
    this.game = new KungFuGame((ev) => this.handleEvent(ev));

    this.pColorArr.set([
      ...PLAYER_COLORS.skinColor,
      ...PLAYER_COLORS.giColor,
      ...PLAYER_COLORS.beltColor,
      ...PLAYER_COLORS.accentColor,
    ]);
  }

  private handleEvent(ev: CombatEvent) {
    switch (ev.type) {
      case 'whoosh':
        this.audio.playWhoosh(ev.heavy);
        break;
      case 'jump':
        this.audio.playJump();
        break;
      case 'hit':
        this.audio.playHit(ev.heavy);
        this.zoomPunch = Math.max(this.zoomPunch, ev.heavy ? 0.55 : 0.28);
        this.shakeAmp = Math.max(this.shakeAmp, ev.heavy ? 0.24 : 0.12);
        this.emitSnapshot();
        break;
      case 'block':
        this.audio.playBlock();
        this.shakeAmp = Math.max(this.shakeAmp, 0.10);
        this.emitSnapshot();
        break;
      case 'shuriken':
        this.audio.playShuriken();
        break;
      case 'gong':
        this.audio.playGong();
        this.gongPulse = 1.0;
        this.emitSnapshot();
        break;
      case 'ko':
        this.audio.playGong();
        this.gongPulse = 1.25;
        this.zoomPunch = 0.92;
        this.shakeAmp = 0.36;
        this.emitSnapshot();
        break;
      case 'stageClear':
        this.audio.playStageClear();
        this.emitSnapshot();
        break;
      case 'gameOver':
        this.audio.playGameOver();
        this.emitSnapshot();
        break;
    }
  }

  public init(): boolean {
    const gl = this.canvas.getContext('webgl2', {
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      this.callbacks.onError?.(
        'WebGL2 non è supportato da questo browser o dispositivo.'
      );
      return false;
    }

    this.gl = gl;
    if (!this.buildResources(gl)) return false;

    this.attachEvents();
    this.resize();
    this.emitSnapshot();

    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
    return true;
  }

  private compileShader(
    gl: WebGL2RenderingContext,
    type: number,
    src: string
  ): WebGLShader | null {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s) || 'Errore compilazione shader';
      console.error(log);
      this.callbacks.onError?.(log);
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  private buildResources(gl: WebGL2RenderingContext): boolean {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this.compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      FRAGMENT_SHADER_SOURCE
    );
    if (!vs || !fs) return false;

    const program = gl.createProgram();
    if (!program) return false;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Errore link programma WebGL';
      console.error(log);
      this.callbacks.onError?.(log);
      gl.deleteProgram(program);
      return false;
    }
    this.program = program;

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    this.vao = vao;

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    this.vbo = vbo;

    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.uniforms = {
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      time: gl.getUniformLocation(program, 'u_time'),
      camPos: gl.getUniformLocation(program, 'u_camPos'),
      camForward: gl.getUniformLocation(program, 'u_camForward'),
      camRight: gl.getUniformLocation(program, 'u_camRight'),
      camUp: gl.getUniformLocation(program, 'u_camUp'),
      focalLength: gl.getUniformLocation(program, 'u_focalLength'),
      skyTop: gl.getUniformLocation(program, 'u_skyTop'),
      skyHorizon: gl.getUniformLocation(program, 'u_skyHorizon'),
      moonColor: gl.getUniformLocation(program, 'u_moonColor'),
      gongPulse: gl.getUniformLocation(program, 'u_gongPulse'),

      pCapA: gl.getUniformLocation(program, 'u_pCapA'),
      pCapB: gl.getUniformLocation(program, 'u_pCapB'),
      pHead: gl.getUniformLocation(program, 'u_pHead'),
      pBoundCenter: gl.getUniformLocation(program, 'u_pBoundCenter'),
      pBoundRadius: gl.getUniformLocation(program, 'u_pBoundRadius'),
      pColors: gl.getUniformLocation(program, 'u_pColors'),
      pHitFlash: gl.getUniformLocation(program, 'u_pHitFlash'),
      pGuardGlow: gl.getUniformLocation(program, 'u_pGuardGlow'),

      eCapA: gl.getUniformLocation(program, 'u_eCapA'),
      eCapB: gl.getUniformLocation(program, 'u_eCapB'),
      eHead: gl.getUniformLocation(program, 'u_eHead'),
      eBoundCenter: gl.getUniformLocation(program, 'u_eBoundCenter'),
      eBoundRadius: gl.getUniformLocation(program, 'u_eBoundRadius'),
      eColors: gl.getUniformLocation(program, 'u_eColors'),
      eHitFlash: gl.getUniformLocation(program, 'u_eHitFlash'),
      eGuardGlow: gl.getUniformLocation(program, 'u_eGuardGlow'),

      eWeaponA: gl.getUniformLocation(program, 'u_eWeaponA'),
      eWeaponB: gl.getUniformLocation(program, 'u_eWeaponB'),

      projCount: gl.getUniformLocation(program, 'u_projCount'),
      projPosSpin: gl.getUniformLocation(program, 'u_projPosSpin'),

      sparkCount: gl.getUniformLocation(program, 'u_sparkCount'),
      sparkPosR: gl.getUniformLocation(program, 'u_sparkPosR'),
      sparkCol: gl.getUniformLocation(program, 'u_sparkCol'),
    };
    return true;
  }

  public startGame() {
    this.audio.unlock();
    this.game.startNewGame();
    this.emitSnapshot();
  }

  public togglePause() {
    this.game.togglePause();
    this.emitSnapshot();
  }

  public toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.callbacks.onMutedChange?.(muted);
    return muted;
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    this.callbacks.onCameraModeChange?.(mode);
  }

  public setTouchInput(
    key: 'left' | 'right' | 'up' | 'down' | 'guard',
    pressed: boolean
  ) {
    this.audio.unlock();
    this.game.input[key] = pressed;
  }

  public triggerAttack(kind: 'punch' | 'kick') {
    this.audio.unlock();
    if (kind === 'punch') this.game.queuePunch();
    else this.game.queueKick();
  }

  public emitSnapshot() {
    this.callbacks.onSnapshot?.(this.game.getSnapshot());
  }

  private getDesiredCamera(): { pos: Vec3; target: Vec3; focal: number } {
    const t = this.game.time;
    const p = this.game.player;
    const e = this.game.enemy;
    const midX = clamp((p.x + e.x) * 0.5, -2.4, 2.4);
    const midY = clamp(Math.max(p.y, e.y) * 0.35 + 1.05, 0.95, 1.85);
    const sep = Math.abs(p.x - e.x);

    const aspect = Math.max(
      0.5,
      this.canvas.width / Math.max(1, this.canvas.height)
    );
    const portraitBoost = aspect < 1.0 ? clamp(1.38 - aspect * 0.38, 1.0, 1.55) : 1.0;

    if (this.cameraMode === 'arcade') {
      const dist = Math.max(7.6, sep * 0.9 + 5.6) * portraitBoost;
      return {
        pos: [midX * 0.65, 1.9, dist],
        target: [midX * 0.65, 1.18, 0.0],
        focal: 1.62,
      };
    }

    if (this.game.phase === 'title') {
      const orbit = Math.sin(t * 0.35) * 2.8;
      return {
        pos: [midX + orbit, 1.72 + Math.sin(t * 0.55) * 0.25, 7.2 * portraitBoost],
        target: [midX, 1.08, -0.35],
        focal: 1.62,
      };
    }

    if (this.game.phase === 'ko' || this.game.phase === 'victory') {
      const winner = this.game.winner === 'enemy' ? e : p;
      const swirl = Math.sin(t * 0.9) * 1.4;
      return {
        pos: [winner.x + swirl, 1.52, 5.4 * portraitBoost],
        target: [lerp(midX, winner.x, 0.5), 0.92, -0.2],
        focal: 1.86,
      };
    }

    // Dynamic grazing fighting-game camera: low enough for bold mirror reflections!
    const baseDist = clamp(5.8 + sep * 0.72, 6.2, 9.6) * portraitBoost;
    const desiredZ = baseDist - this.zoomPunch * 1.4;
    const desiredY = lerp(1.58, 2.15, clamp(sep / 8.0, 0, 1));
    const swayX = Math.sin(t * 0.48) * 0.35;

    return {
      pos: [midX * 0.85 + swayX, desiredY, desiredZ],
      target: [midX * 0.82, midY, -0.25],
      focal: 1.66 + this.zoomPunch * 0.14,
    };
  }

  private updateCamera(dt: number) {
    this.zoomPunch *= Math.exp(-5.5 * dt);
    this.shakeAmp *= Math.exp(-10.5 * dt);
    this.gongPulse *= Math.exp(-1.8 * dt);

    const d = this.getDesiredCamera();
    const kPos = 1 - Math.exp(-5.0 * dt);
    const kTgt = 1 - Math.exp(-7.2 * dt);

    this.camPos[0] = lerp(this.camPos[0], d.pos[0], kPos);
    this.camPos[1] = lerp(this.camPos[1], d.pos[1], kPos);
    this.camPos[2] = lerp(this.camPos[2], d.pos[2], kPos);

    this.camTarget[0] = lerp(this.camTarget[0], d.target[0], kTgt);
    this.camTarget[1] = lerp(this.camTarget[1], d.target[1], kTgt);
    this.camTarget[2] = lerp(this.camTarget[2], d.target[2], kTgt);
    this.focalLength = lerp(this.focalLength, d.focal, 1 - Math.exp(-6.0 * dt));

    const sx =
      this.shakeAmp > 0.002 ? Math.sin(this.game.time * 68) * this.shakeAmp : 0;
    const sy =
      this.shakeAmp > 0.002
        ? Math.cos(this.game.time * 74) * this.shakeAmp * 0.65
        : 0;

    const effPos: Vec3 = [
      this.camPos[0] + sx,
      Math.max(0.45, this.camPos[1] + sy),
      this.camPos[2],
    ];
    const forward = normalize([
      this.camTarget[0] - effPos[0],
      this.camTarget[1] - effPos[1],
      this.camTarget[2] - effPos[2],
    ]);
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    return { pos: effPos, forward, right, up };
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.game.input.left = true;
    else if (e.code === 'ArrowRight' || e.code === 'KeyD')
      this.game.input.right = true;
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') this.game.input.up = true;
    else if (e.code === 'ArrowDown' || e.code === 'KeyS')
      this.game.input.down = true;
    else if (
      e.code === 'KeyL' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight'
    ) {
      this.game.input.guard = true;
    } else if (
      (e.code === 'KeyJ' || e.code === 'KeyZ' || e.code === 'Space') &&
      !e.repeat
    ) {
      if (this.game.phase === 'title' || this.game.phase === 'gameOver' || this.game.phase === 'victory') {
        this.startGame();
      } else {
        this.triggerAttack('punch');
      }
    } else if ((e.code === 'KeyK' || e.code === 'KeyX') && !e.repeat) {
      this.triggerAttack('kick');
    } else if (e.code === 'KeyP' && !e.repeat) {
      this.togglePause();
    } else if (e.code === 'KeyM' && !e.repeat) {
      this.toggleMute();
    } else if (e.code === 'KeyC' && !e.repeat) {
      this.setCameraMode(this.cameraMode === 'dynamic' ? 'arcade' : 'dynamic');
    } else if (
      e.code === 'Enter' &&
      (this.game.phase === 'title' ||
        this.game.phase === 'gameOver' ||
        this.game.phase === 'victory')
    ) {
      this.startGame();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.game.input.left = false;
    else if (e.code === 'ArrowRight' || e.code === 'KeyD')
      this.game.input.right = false;
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') this.game.input.up = false;
    else if (e.code === 'ArrowDown' || e.code === 'KeyS')
      this.game.input.down = false;
    else if (
      e.code === 'KeyL' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight'
    ) {
      this.game.input.guard = false;
    }
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    if (this.gl && this.buildResources(this.gl)) {
      this.resize();
      this.callbacks.onContextLost?.(false);
      this.lastFrameTime = performance.now();
      this.loop(this.lastFrameTime);
    }
  };

  private resize = () => {
    if (!this.gl) return;
    // Cap DPR slightly so full-screen 3-bounce raytracing stays buttery 60fps
    const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
    const width = Math.max(1, Math.floor(window.innerWidth * dpr));
    const height = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  };

  private attachEvents() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored
    );
  }

  private loop = (now: number) => {
    if (this.contextLost || !this.gl || !this.program || !this.uniforms) return;

    const dt = clamp((now - this.lastFrameTime) * 0.001, 0, 0.05);
    this.lastFrameTime = now;

    this.game.update(dt);
    const basis = this.updateCamera(dt);

    const pBound = packPose(this.game.player.pose, this.pCapA, this.pCapB);
    const eBound = packPose(this.game.enemy.pose, this.eCapA, this.eCapB);

    const opp = this.game.currentOpponent;
    this.eColorArr.set([
      ...opp.skinColor,
      ...opp.giColor,
      ...opp.beltColor,
      ...opp.accentColor,
    ]);

    const projCount = Math.min(4, this.game.projectiles.length);
    for (let i = 0; i < projCount; i++) {
      const pr = this.game.projectiles[i];
      this.projArr[i * 4] = pr.x;
      this.projArr[i * 4 + 1] = pr.y;
      this.projArr[i * 4 + 2] = 0.08;
      this.projArr[i * 4 + 3] = pr.spin;
    }

    const sparkCount = Math.min(16, this.game.sparks.length);
    for (let i = 0; i < sparkCount; i++) {
      const s = this.game.sparks[i];
      const fade = Math.max(0, 1 - s.life / s.maxLife);
      this.sparkPosArr[i * 4] = s.x;
      this.sparkPosArr[i * 4 + 1] = s.y;
      this.sparkPosArr[i * 4 + 2] = s.z;
      this.sparkPosArr[i * 4 + 3] = s.size * (0.4 + fade * 0.9);
      this.sparkColArr[i * 3] = s.color[0] * fade;
      this.sparkColArr[i * 3 + 1] = s.color[1] * fade;
      this.sparkColArr[i * 3 + 2] = s.color[2] * fade;
    }

    const gl = this.gl;
    const u = this.uniforms;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(u.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.time, this.game.time);
    gl.uniform3fv(u.camPos, basis.pos);
    gl.uniform3fv(u.camForward, basis.forward);
    gl.uniform3fv(u.camRight, basis.right);
    gl.uniform3fv(u.camUp, basis.up);
    gl.uniform1f(u.focalLength, this.focalLength);

    gl.uniform3fv(u.skyTop, opp.skyTop);
    gl.uniform3fv(u.skyHorizon, opp.skyHorizon);
    gl.uniform3fv(u.moonColor, opp.moonColor);
    gl.uniform1f(u.gongPulse, this.gongPulse);

    gl.uniform4fv(u.pCapA, this.pCapA);
    gl.uniform4fv(u.pCapB, this.pCapB);
    gl.uniform4f(
      u.pHead,
      this.game.player.pose.head.center[0],
      this.game.player.pose.head.center[1],
      this.game.player.pose.head.center[2],
      this.game.player.pose.head.radius
    );
    gl.uniform3f(u.pBoundCenter, pBound.cx, pBound.cy, pBound.cz);
    gl.uniform1f(u.pBoundRadius, pBound.rad);
    gl.uniform3fv(u.pColors, this.pColorArr);
    gl.uniform1f(u.pHitFlash, this.game.player.hitFlash);
    gl.uniform1f(u.pGuardGlow, this.game.player.action === 'guard' ? 1.0 : 0.0);

    gl.uniform4fv(u.eCapA, this.eCapA);
    gl.uniform4fv(u.eCapB, this.eCapB);
    gl.uniform4f(
      u.eHead,
      this.game.enemy.pose.head.center[0],
      this.game.enemy.pose.head.center[1],
      this.game.enemy.pose.head.center[2],
      this.game.enemy.pose.head.radius
    );
    gl.uniform3f(u.eBoundCenter, eBound.cx, eBound.cy, eBound.cz);
    gl.uniform1f(u.eBoundRadius, eBound.rad);
    gl.uniform3fv(u.eColors, this.eColorArr);
    gl.uniform1f(u.eHitFlash, this.game.enemy.hitFlash);
    gl.uniform1f(u.eGuardGlow, this.game.enemy.action === 'guard' ? 1.0 : 0.0);

    const wc = this.game.enemy.pose.weaponCapsule;
    if (wc) {
      gl.uniform4f(u.eWeaponA, wc.a[0], wc.a[1], wc.a[2], wc.r);
      gl.uniform4f(u.eWeaponB, wc.b[0], wc.b[1], wc.b[2], wc.mat);
    } else {
      gl.uniform4f(u.eWeaponA, 0, 0, 0, 0);
      gl.uniform4f(u.eWeaponB, 0, 0, 0, 0);
    }

    gl.uniform1i(u.projCount, projCount);
    gl.uniform4fv(u.projPosSpin, this.projArr);

    gl.uniform1i(u.sparkCount, sparkCount);
    gl.uniform4fv(u.sparkPosR, this.sparkPosArr);
    gl.uniform3fv(u.sparkCol, this.sparkColArr);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.06) {
      this.snapshotTimer = 0;
      this.emitSnapshot();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  public destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.audio.destroy();

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored
    );

    if (this.gl) {
      if (this.vbo) this.gl.deleteBuffer(this.vbo);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.program) this.gl.deleteProgram(this.program);
    }

    this.gl = null;
    this.program = null;
    this.vao = null;
    this.vbo = null;
    this.uniforms = null;
  }
}

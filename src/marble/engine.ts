import { MarbleAudio } from './audio';
import { GameEvent, MarbleGame, MARBLE_RADIUS, MarbleSnapshot } from './game';
import { encodeLevelTexture, LevelDef } from './levels';
import { FRAGMENT_SHADER_SOURCE, VERTEX_SHADER_SOURCE } from './shaders';

export type CameraMode = 'isometric' | 'chase';
export type RayQuality = 'fast' | 'balanced' | 'ultra';

export interface EngineCallbacks {
  onSnapshot?: (snapshot: MarbleSnapshot) => void;
  onMutedChange?: (muted: boolean) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  onQualityChange?: (quality: RayQuality) => void;
  onError?: (message: string) => void;
  onContextLost?: (lost: boolean) => void;
}

type Vec3 = [number, number, number];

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

function detectSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return (
    /^((?!chrome|android|crios|fxios|edgios).)*safari/i.test(ua) ||
    (/iPad|iPhone|iPod/.test(ua) && !('MSStream' in window))
  );
}

interface Uniforms {
  resolution: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
  quality: WebGLUniformLocation | null;

  camPos: WebGLUniformLocation | null;
  camForward: WebGLUniformLocation | null;
  camRight: WebGLUniformLocation | null;
  camUp: WebGLUniformLocation | null;
  focalLength: WebGLUniformLocation | null;

  levelTex: WebGLUniformLocation | null;
  gridSize: WebGLUniformLocation | null;

  skyTop: WebGLUniformLocation | null;
  skyHorizon: WebGLUniformLocation | null;
  sunDir: WebGLUniformLocation | null;
  sunColor: WebGLUniformLocation | null;
  fogColor: WebGLUniformLocation | null;
  fogDensity: WebGLUniformLocation | null;
  tileA: WebGLUniformLocation | null;
  tileB: WebGLUniformLocation | null;
  sideColor: WebGLUniformLocation | null;
  accentColor: WebGLUniformLocation | null;
  acidColor: WebGLUniformLocation | null;
  floorReflect: WebGLUniformLocation | null;
  waterLevel: WebGLUniformLocation | null;
  waterColor: WebGLUniformLocation | null;

  marblePos: WebGLUniformLocation | null;
  marbleRadius: WebGLUniformLocation | null;
  marbleRot: WebGLUniformLocation | null;
  marbleFlash: WebGLUniformLocation | null;
  marbleShatter: WebGLUniformLocation | null;

  enemyCount: WebGLUniformLocation | null;
  enemy0: WebGLUniformLocation | null;
  enemy1: WebGLUniformLocation | null;
  enemy2: WebGLUniformLocation | null;
  enemyKind: WebGLUniformLocation | null;

  sweeperCount: WebGLUniformLocation | null;
  sweeper0PosH: WebGLUniformLocation | null;
  sweeper0Size: WebGLUniformLocation | null;
  sweeper1PosH: WebGLUniformLocation | null;
  sweeper1Size: WebGLUniformLocation | null;

  gemCount: WebGLUniformLocation | null;
  gemPos: (WebGLUniformLocation | null)[];
  gemCol: (WebGLUniformLocation | null)[];

  sparkCount: WebGLUniformLocation | null;
  sparkPosR: WebGLUniformLocation | null;
  sparkCol: WebGLUniformLocation | null;

  finishXZ: WebGLUniformLocation | null;
}

export class MarbleRaytraceEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private levelTex: WebGLTexture | null = null;
  private uniforms: Uniforms | null = null;

  public game: MarbleGame;
  public audio: MarbleAudio;
  private callbacks: EngineCallbacks;

  private isSafari: boolean;
  private cameraMode: CameraMode = 'isometric';
  private quality: RayQuality;
  private renderScale: number;
  private frameAvgMs = 16.6;
  private scaleCooldown = 0;

  private camPos: Vec3 = [14.0, 14.5, 35.5];
  private camTarget: Vec3 = [8.0, 7.2, 28.0];
  private focalLength = 1.65;
  private shakeAmp = 0;

  private contextLost = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private snapshotTimer = 0;

  // Input states
  private keys = new Set<string>();
  private touchVecX = 0;
  private touchVecY = 0;

  // Pre-allocated buffers (zero GC in loop)
  private sparkPosArr = new Float32Array(48);
  private sparkColArr = new Float32Array(36);
  private uploadedLevelId = -1;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.isSafari = detectSafari();
    // Smart defaults optimized for Safari Metal & Retina GPUs
    this.quality = this.isSafari ? 'balanced' : 'ultra';
    this.renderScale = this.isSafari ? 0.85 : 1.0;

    this.audio = new MarbleAudio();
    this.game = new MarbleGame((ev) => this.handleEvent(ev));
  }

  private handleEvent(ev: GameEvent) {
    switch (ev.type) {
      case 'clack':
        this.audio.playClack(ev.intensity);
        this.shakeAmp = Math.max(this.shakeAmp, ev.intensity * 0.08);
        break;
      case 'bumper':
        this.audio.playBumper();
        this.shakeAmp = Math.max(this.shakeAmp, 0.14);
        break;
      case 'boost':
        this.audio.playBoost();
        break;
      case 'gem':
        this.audio.playGem();
        this.emitSnapshot();
        break;
      case 'checkpoint':
        this.audio.playCheckpoint();
        this.emitSnapshot();
        break;
      case 'jump':
        this.audio.playJump();
        break;
      case 'fall':
        this.audio.playFall();
        this.shakeAmp = 0.22;
        this.emitSnapshot();
        break;
      case 'acid':
        this.audio.playAcid();
        this.shakeAmp = 0.2;
        this.emitSnapshot();
        break;
      case 'tick':
        this.audio.playTick();
        break;
      case 'levelStart':
        this.audio.playLevelStart();
        this.snapCameraToMarble();
        this.emitSnapshot();
        break;
      case 'stageClear':
        this.audio.playStageClear();
        this.emitSnapshot();
        break;
      case 'victory':
        this.audio.playStageClear();
        this.emitSnapshot();
        break;
      case 'gameOver':
        this.audio.playGameOver();
        this.emitSnapshot();
        break;
      case 'levelChanged':
        if (this.gl) this.uploadLevelTexture(this.gl, this.game.level);
        this.snapCameraToMarble();
        this.emitSnapshot();
        break;
    }
  }

  public init(): boolean {
    const gl = this.canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
      stencil: false,
      alpha: false,
      preserveDrawingBuffer: false,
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
    this.uploadLevelTexture(gl, this.game.level);
    this.snapCameraToMarble();

    this.attachEvents();
    this.resize();
    this.callbacks.onQualityChange?.(this.quality);
    this.callbacks.onCameraModeChange?.(this.cameraMode);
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
      console.error('Shader error:', log);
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

    // Create NEAREST RGBA8 texture for instant Safari/Metal level reads
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      16,
      32,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );
    this.levelTex = tex;
    this.uploadedLevelId = -1;

    const gemPos: (WebGLUniformLocation | null)[] = [];
    const gemCol: (WebGLUniformLocation | null)[] = [];
    for (let i = 0; i < 7; i++) {
      gemPos.push(gl.getUniformLocation(program, `u_gemPos${i}`));
      gemCol.push(gl.getUniformLocation(program, `u_gemCol${i}`));
    }

    this.uniforms = {
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      time: gl.getUniformLocation(program, 'u_time'),
      quality: gl.getUniformLocation(program, 'u_quality'),

      camPos: gl.getUniformLocation(program, 'u_camPos'),
      camForward: gl.getUniformLocation(program, 'u_camForward'),
      camRight: gl.getUniformLocation(program, 'u_camRight'),
      camUp: gl.getUniformLocation(program, 'u_camUp'),
      focalLength: gl.getUniformLocation(program, 'u_focalLength'),

      levelTex: gl.getUniformLocation(program, 'u_levelTex'),
      gridSize: gl.getUniformLocation(program, 'u_gridSize'),

      skyTop: gl.getUniformLocation(program, 'u_skyTop'),
      skyHorizon: gl.getUniformLocation(program, 'u_skyHorizon'),
      sunDir: gl.getUniformLocation(program, 'u_sunDir'),
      sunColor: gl.getUniformLocation(program, 'u_sunColor'),
      fogColor: gl.getUniformLocation(program, 'u_fogColor'),
      fogDensity: gl.getUniformLocation(program, 'u_fogDensity'),
      tileA: gl.getUniformLocation(program, 'u_tileA'),
      tileB: gl.getUniformLocation(program, 'u_tileB'),
      sideColor: gl.getUniformLocation(program, 'u_sideColor'),
      accentColor: gl.getUniformLocation(program, 'u_accentColor'),
      acidColor: gl.getUniformLocation(program, 'u_acidColor'),
      floorReflect: gl.getUniformLocation(program, 'u_floorReflect'),
      waterLevel: gl.getUniformLocation(program, 'u_waterLevel'),
      waterColor: gl.getUniformLocation(program, 'u_waterColor'),

      marblePos: gl.getUniformLocation(program, 'u_marblePos'),
      marbleRadius: gl.getUniformLocation(program, 'u_marbleRadius'),
      marbleRot: gl.getUniformLocation(program, 'u_marbleRot'),
      marbleFlash: gl.getUniformLocation(program, 'u_marbleFlash'),
      marbleShatter: gl.getUniformLocation(program, 'u_marbleShatter'),

      enemyCount: gl.getUniformLocation(program, 'u_enemyCount'),
      enemy0: gl.getUniformLocation(program, 'u_enemy0'),
      enemy1: gl.getUniformLocation(program, 'u_enemy1'),
      enemy2: gl.getUniformLocation(program, 'u_enemy2'),
      enemyKind: gl.getUniformLocation(program, 'u_enemyKind'),

      sweeperCount: gl.getUniformLocation(program, 'u_sweeperCount'),
      sweeper0PosH: gl.getUniformLocation(program, 'u_sweeper0PosH'),
      sweeper0Size: gl.getUniformLocation(program, 'u_sweeper0Size'),
      sweeper1PosH: gl.getUniformLocation(program, 'u_sweeper1PosH'),
      sweeper1Size: gl.getUniformLocation(program, 'u_sweeper1Size'),

      gemCount: gl.getUniformLocation(program, 'u_gemCount'),
      gemPos,
      gemCol,

      sparkCount: gl.getUniformLocation(program, 'u_sparkCount'),
      sparkPosR: gl.getUniformLocation(program, 'u_sparkPosR'),
      sparkCol: gl.getUniformLocation(program, 'u_sparkCol'),

      finishXZ: gl.getUniformLocation(program, 'u_finishXZ'),
    };
    return true;
  }

  private uploadLevelTexture(gl: WebGL2RenderingContext, level: LevelDef) {
    if (!this.levelTex) return;
    const pixels = encodeLevelTexture(level);
    gl.bindTexture(gl.TEXTURE_2D, this.levelTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      level.width,
      level.depth,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels
    );
    this.uploadedLevelId = level.id;
  }

  public startGame(levelIndex = 0) {
    this.audio.unlock();
    this.game.startNewGame(levelIndex);
    this.emitSnapshot();
  }

  public selectTitleLevel(levelIndex: number) {
    this.game.selectTitleLevel(levelIndex);
    this.emitSnapshot();
  }

  public restartLevel() {
    this.audio.unlock();
    this.game.restartLevel();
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

  public cycleQuality() {
    const order: RayQuality[] = ['fast', 'balanced', 'ultra'];
    const idx = (order.indexOf(this.quality) + 1) % order.length;
    this.setQuality(order[idx]);
  }

  public setQuality(q: RayQuality) {
    this.quality = q;
    if (q === 'fast') this.renderScale = this.isSafari ? 0.68 : 0.78;
    else if (q === 'balanced') this.renderScale = this.isSafari ? 0.85 : 1.0;
    else this.renderScale = this.isSafari ? 1.05 : 1.25;
    this.resize();
    this.callbacks.onQualityChange?.(q);
  }

  public setJoystick(nx: number, ny: number) {
    this.audio.unlock();
    this.touchVecX = clamp(nx, -1, 1);
    this.touchVecY = clamp(ny, -1, 1);
  }

  public triggerJump() {
    this.audio.unlock();
    this.game.inputJump = true;
  }

  public emitSnapshot() {
    this.callbacks.onSnapshot?.(this.game.getSnapshot());
  }

  private getDesiredCamera(): { pos: Vec3; target: Vec3; focal: number } {
    const g = this.game;
    const t = g.time;

    if (g.phase === 'title') {
      const orbitX = Math.sin(t * 0.28) * 5.2;
      const orbitZ = Math.cos(t * 0.28) * 3.8;
      return {
        pos: [
          g.level.start.x + orbitX,
          g.level.start.h + 6.2 + Math.sin(t * 0.45) * 0.6,
          g.level.start.z - 2.0 + orbitZ,
        ],
        target: [g.level.start.x, g.level.start.h + 0.2, g.level.start.z - 3.6],
        focal: 1.55,
      };
    }

    const baseY = Math.max(g.level.theme.waterLevel + 1.8, g.py);
    const spd = Math.hypot(g.vx, g.vz);
    const leadX = clamp(g.vx * 0.22, -2.0, 2.0);
    const leadZ = clamp(g.vz * 0.22, -2.5, 2.5);

    if (this.cameraMode === 'chase') {
      return {
        pos: [g.px + leadX * 0.15, baseY + 3.1, g.pz + 5.8],
        target: [g.px + leadX * 0.6, baseY - 0.1, g.pz - 2.8 + leadZ * 0.5],
        focal: clamp(1.62 - spd * 0.015, 1.38, 1.65),
      };
    }

    // Classic Marble Madness 3/4 diagonal isometric camera looking downhill (-Z)
    return {
      pos: [g.px + 4.8 + leadX * 0.3, baseY + 7.2, g.pz + 6.8],
      target: [g.px + leadX * 0.45, baseY - 0.5, g.pz - 2.2 + leadZ * 0.45],
      focal: clamp(1.70 - spd * 0.012, 1.48, 1.72),
    };
  }

  private snapCameraToMarble() {
    const d = this.getDesiredCamera();
    this.camPos = [...d.pos];
    this.camTarget = [...d.target];
    this.focalLength = d.focal;
  }

  private updateCamera(dt: number) {
    this.shakeAmp *= Math.exp(-9.0 * dt);
    const d = this.getDesiredCamera();
    const kP = 1 - Math.exp(-6.2 * dt);
    const kT = 1 - Math.exp(-8.5 * dt);

    this.camPos[0] = lerp(this.camPos[0], d.pos[0], kP);
    this.camPos[1] = lerp(this.camPos[1], d.pos[1], kP);
    this.camPos[2] = lerp(this.camPos[2], d.pos[2], kP);

    this.camTarget[0] = lerp(this.camTarget[0], d.target[0], kT);
    this.camTarget[1] = lerp(this.camTarget[1], d.target[1], kT);
    this.camTarget[2] = lerp(this.camTarget[2], d.target[2], kT);
    this.focalLength = lerp(this.focalLength, d.focal, 1 - Math.exp(-5.0 * dt));

    const sx =
      this.shakeAmp > 0.002 ? Math.sin(this.game.time * 72) * this.shakeAmp : 0;
    const sy =
      this.shakeAmp > 0.002
        ? Math.cos(this.game.time * 66) * this.shakeAmp * 0.7
        : 0;

    const effPos: Vec3 = [
      this.camPos[0] + sx,
      this.camPos[1] + sy,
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

  private updateSteeringInput(camForward: Vec3, camRight: Vec3) {
    let sx = this.touchVecX;
    let sy = this.touchVecY;

    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) sx += 1;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) sx -= 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) sy += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) sy -= 1;

    const mag = Math.hypot(sx, sy);
    if (mag > 1) {
      sx /= mag;
      sy /= mag;
    }

    // Align steering cleanly with the visible screen axes in BOTH isometric & chase views!
    const fXZ = normalize([camForward[0], 0, camForward[2]]);
    const rXZ = normalize([camRight[0], 0, camRight[2]]);

    this.game.inputX = rXZ[0] * sx + fXZ[0] * sy;
    this.game.inputZ = rXZ[2] * sx + fXZ[2] * sy;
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
    this.audio.unlock();
    this.keys.add(e.code);

    if (e.code === 'Space' && !e.repeat) {
      if (this.game.phase === 'title') {
        this.startGame(this.game.levelIndex);
      } else if (this.game.phase === 'playing') {
        this.triggerJump();
      } else if (this.game.phase === 'gameOver' || this.game.phase === 'victory') {
        this.startGame(0);
      }
    } else if (e.code === 'Enter' && !e.repeat) {
      if (this.game.phase === 'title') this.startGame(this.game.levelIndex);
      else if (this.game.phase === 'gameOver' || this.game.phase === 'victory') {
        this.startGame(0);
      }
    } else if (e.code === 'KeyP' && !e.repeat) {
      this.togglePause();
    } else if (e.code === 'KeyM' && !e.repeat) {
      this.toggleMute();
    } else if (e.code === 'KeyC' && !e.repeat) {
      this.setCameraMode(
        this.cameraMode === 'isometric' ? 'chase' : 'isometric'
      );
    } else if (e.code === 'KeyR' && !e.repeat && this.game.phase !== 'title') {
      this.restartLevel();
    } else if (e.code === 'KeyQ' && !e.repeat) {
      this.cycleQuality();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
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
      this.uploadLevelTexture(this.gl, this.game.level);
      this.resize();
      this.callbacks.onContextLost?.(false);
      this.lastFrameTime = performance.now();
      this.loop(this.lastFrameTime);
    }
  };

  private resize = () => {
    if (!this.gl) return;
    const baseDpr = Math.min(window.devicePixelRatio || 1, this.isSafari ? 1.15 : 1.35);
    const effScale = clamp(baseDpr * this.renderScale, 0.52, 1.35);
    const width = Math.max(1, Math.floor(window.innerWidth * effScale));
    const height = Math.max(1, Math.floor(window.innerHeight * effScale));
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

    const rawMs = now - this.lastFrameTime;
    const dt = clamp(rawMs * 0.001, 0, 0.05);
    this.lastFrameTime = now;

    // Gentle adaptive Safari frame-rate guard: scales resolution smoothly if frame > 23ms
    if (this.game.phase === 'playing' || this.game.phase === 'title') {
      this.frameAvgMs = this.frameAvgMs * 0.92 + Math.min(rawMs, 80) * 0.08;
      this.scaleCooldown -= dt;
      if (this.scaleCooldown <= 0) {
        if (this.frameAvgMs > 26 && this.renderScale > 0.62) {
          this.renderScale = Math.max(0.62, this.renderScale - 0.08);
          this.resize();
          this.scaleCooldown = 1.1;
        }
      }
    }

    const basis = this.updateCamera(dt);
    this.updateSteeringInput(basis.forward, basis.right);

    this.game.update(dt);

    // Update continuous rolling synth
    this.audio.updateRoll(
      Math.hypot(this.game.vx, this.game.vz),
      this.game.phase === 'playing' && this.game.grounded,
      this.game.onIce
    );

    const gl = this.gl;
    const u = this.uniforms;
    const g = this.game;
    const lvl = g.level;
    const th = lvl.theme;

    if (this.uploadedLevelId !== lvl.id) {
      this.uploadLevelTexture(gl, lvl);
    }

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.levelTex);
    gl.uniform1i(u.levelTex, 0);
    gl.uniform2f(u.gridSize, lvl.width, lvl.depth);

    gl.uniform2f(u.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.time, g.time);
    gl.uniform1i(
      u.quality,
      this.quality === 'fast' ? 0 : this.quality === 'balanced' ? 1 : 2
    );

    gl.uniform3fv(u.camPos, basis.pos);
    gl.uniform3fv(u.camForward, basis.forward);
    gl.uniform3fv(u.camRight, basis.right);
    gl.uniform3fv(u.camUp, basis.up);
    gl.uniform1f(u.focalLength, this.focalLength);

    gl.uniform3fv(u.skyTop, th.skyTop);
    gl.uniform3fv(u.skyHorizon, th.skyHorizon);
    gl.uniform3fv(u.sunDir, th.sunDir);
    gl.uniform3fv(u.sunColor, th.sunColor);
    gl.uniform3fv(u.fogColor, th.fogColor);
    gl.uniform1f(u.fogDensity, th.fogDensity);
    gl.uniform3fv(u.tileA, th.tileA);
    gl.uniform3fv(u.tileB, th.tileB);
    gl.uniform3fv(u.sideColor, th.sideColor);
    gl.uniform3fv(u.accentColor, th.accentColor);
    gl.uniform3fv(u.acidColor, th.acidColor);
    gl.uniform1f(u.floorReflect, th.floorReflect);
    gl.uniform1f(u.waterLevel, th.waterLevel);
    gl.uniform3fv(u.waterColor, th.waterColor);

    gl.uniform3f(u.marblePos, g.px, g.py, g.pz);
    gl.uniform1f(u.marbleRadius, MARBLE_RADIUS);
    gl.uniformMatrix3fv(u.marbleRot, false, g.marbleRot);
    gl.uniform1f(u.marbleFlash, g.flashTimer);
    gl.uniform1f(u.marbleShatter, g.shatterFade);

    // Enemies (max 3)
    const eCount = Math.min(3, g.enemies.length);
    gl.uniform1i(u.enemyCount, eCount);
    let k0 = 0;
    let k1 = 0;
    let k2 = 0;
    if (eCount > 0) {
      const e = g.enemies[0];
      gl.uniform4f(u.enemy0, e.x, e.y, e.z, e.radius);
      k0 = e.kind === 'blackie' ? 1 : 0;
    }
    if (eCount > 1) {
      const e = g.enemies[1];
      gl.uniform4f(u.enemy1, e.x, e.y, e.z, e.radius);
      k1 = e.kind === 'blackie' ? 1 : 0;
    }
    if (eCount > 2) {
      const e = g.enemies[2];
      gl.uniform4f(u.enemy2, e.x, e.y, e.z, e.radius);
      k2 = e.kind === 'blackie' ? 1 : 0;
    }
    gl.uniform3f(u.enemyKind, k0, k1, k2);

    // Sweepers (max 2)
    const swCount = Math.min(2, g.sweepers.length);
    gl.uniform1i(u.sweeperCount, swCount);
    if (swCount > 0) {
      const s = g.sweepers[0];
      gl.uniform4f(u.sweeper0PosH, s.x, s.y, s.z, s.height);
      gl.uniform4f(u.sweeper0Size, s.halfWidth, s.halfDepth, 0, 0);
    }
    if (swCount > 1) {
      const s = g.sweepers[1];
      gl.uniform4f(u.sweeper1PosH, s.x, s.y, s.z, s.height);
      gl.uniform4f(u.sweeper1Size, s.halfWidth, s.halfDepth, 0, 0);
    }

    // Floating crystal gems (max 7)
    const gmCount = Math.min(7, g.gems.length);
    gl.uniform1i(u.gemCount, gmCount);
    for (let i = 0; i < gmCount; i++) {
      const gm = g.gems[i];
      const bob = Math.sin(g.time * 3.4 + gm.phase) * 0.14;
      gl.uniform4f(
        u.gemPos[i],
        gm.x,
        gm.y + bob,
        gm.z,
        gm.collected ? 0.0 : 0.28
      );
      gl.uniform3fv(u.gemCol[i], gm.color);
    }

    // Glowing impact sparks (max 12)
    const spCount = Math.min(12, g.sparks.length);
    for (let i = 0; i < spCount; i++) {
      const s = g.sparks[i];
      const fade = Math.max(0, 1 - s.life / s.maxLife);
      this.sparkPosArr[i * 4] = s.x;
      this.sparkPosArr[i * 4 + 1] = s.y;
      this.sparkPosArr[i * 4 + 2] = s.z;
      this.sparkPosArr[i * 4 + 3] = s.size * (0.45 + fade * 0.85);
      this.sparkColArr[i * 3] = s.color[0] * fade;
      this.sparkColArr[i * 3 + 1] = s.color[1] * fade;
      this.sparkColArr[i * 3 + 2] = s.color[2] * fade;
    }
    gl.uniform1i(u.sparkCount, spCount);
    gl.uniform4fv(u.sparkPosR, this.sparkPosArr);
    gl.uniform3fv(u.sparkCol, this.sparkColArr);

    gl.uniform2f(u.finishXZ, lvl.finish.x, lvl.finish.z);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.08) {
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
      if (this.levelTex) this.gl.deleteTexture(this.levelTex);
      if (this.vbo) this.gl.deleteBuffer(this.vbo);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.program = null;
    this.vao = null;
    this.vbo = null;
    this.levelTex = null;
    this.uniforms = null;
  }
}

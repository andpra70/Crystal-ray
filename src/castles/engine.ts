import { CastleAudio } from './audio';
import {
  CastleEvent,
  CastleSnapshot,
  CrystalCastlesGame,
} from './game';
import {
  CastleStageDef,
  encodeCastleTexture,
  encodeGemTexture,
  GRID_SIZE,
} from './levels';
import { FRAGMENT_SHADER_SOURCE, VERTEX_SHADER_SOURCE } from './shaders';

export type CastleCameraMode = 'isometric' | 'chase' | 'orbit';
export type RayQuality = 'fast' | 'balanced' | 'ultra';

export interface CastleEngineCallbacks {
  onSnapshot?: (snap: CastleSnapshot) => void;
  onMutedChange?: (muted: boolean) => void;
  onCameraModeChange?: (mode: CastleCameraMode) => void;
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

function enemyKindToCode(kind: string): number {
  switch (kind) {
    case 'gemEater': return 0;
    case 'crystalBall': return 1;
    case 'nastyTree': return 2;
    case 'skeleton': return 3;
    case 'witch': return 4;
    case 'bees': return 5;
    default: return 1;
  }
}

export class CrystalCastlesEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private castleTex: WebGLTexture | null = null;
  private gemTex: WebGLTexture | null = null;

  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  public game: CrystalCastlesGame;
  public audio: CastleAudio;
  private callbacks: CastleEngineCallbacks;

  private isSafari: boolean;
  private cameraMode: CastleCameraMode = 'isometric';
  private quality: RayQuality;
  private renderScale: number;
  private frameAvgMs = 16.6;
  private scaleCooldown = 0;

  private camPos: Vec3 = [18.5, 13.5, 18.5];
  private camTarget: Vec3 = [8.0, 1.8, 8.0];
  private focalLength = 1.65;
  private orbitAngle = Math.PI * 0.25; // Classic isometric front-right corner angle!
  private shakeAmp = 0;

  private contextLost = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private snapshotTimer = 0;

  private keys = new Set<string>();
  private touchVecX = 0;
  private touchVecY = 0;

  // Pre-allocated uniform arrays (zero GC inside animation loop)
  private enemyPosArr = new Float32Array(8 * 4);
  private enemyMetaArr = new Float32Array(8 * 4);
  private sparkPosArr = new Float32Array(16 * 4);
  private sparkColArr = new Float32Array(16 * 3);
  private uploadedStageIdx = -1;

  // Drag-to-orbit support
  private dragging = false;
  private lastDragX = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: CastleEngineCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.isSafari = detectSafari();
    this.quality = this.isSafari ? 'balanced' : 'ultra';
    this.renderScale = this.isSafari ? 0.85 : 1.0;

    this.audio = new CastleAudio();
    this.game = new CrystalCastlesGame((ev) => this.handleEvent(ev));
  }

  private handleEvent(ev: CastleEvent) {
    switch (ev.type) {
      case 'gem':
        this.audio.playGem();
        this.emitSnapshot();
        break;
      case 'jump':
        this.audio.playJump();
        break;
      case 'stun':
        this.audio.playStun();
        this.shakeAmp = Math.max(this.shakeAmp, 0.12);
        this.emitSnapshot();
        break;
      case 'tunnel':
        this.audio.playTunnel();
        this.shakeAmp = Math.max(this.shakeAmp, 0.10);
        break;
      case 'honey':
        this.audio.playHoney();
        this.emitSnapshot();
        break;
      case 'hatPickup':
        this.audio.playHatPickup();
        this.emitSnapshot();
        break;
      case 'hatEnd':
        this.audio.stopHatMelody();
        this.emitSnapshot();
        break;
      case 'enemyDefeat':
        this.audio.playEnemyDefeat();
        this.shakeAmp = Math.max(this.shakeAmp, 0.16);
        this.emitSnapshot();
        break;
      case 'witchSpawn':
        this.audio.playWitchCackle();
        break;
      case 'beeBuzz':
        this.audio.playBeeBuzz();
        break;
      case 'warp':
        this.audio.playWarp();
        this.shakeAmp = 0.24;
        this.emitSnapshot();
        break;
      case 'loseLife':
        this.audio.playLoseLife();
        this.shakeAmp = 0.22;
        this.emitSnapshot();
        break;
      case 'stageStart':
        this.audio.playStageStart();
        this.snapCamera();
        this.emitSnapshot();
        break;
      case 'stageClear':
        this.audio.playStageClear();
        this.emitSnapshot();
        break;
      case 'victory':
        this.audio.playVictory();
        this.emitSnapshot();
        break;
      case 'gameOver':
        this.audio.playGameOver();
        this.emitSnapshot();
        break;
      case 'stageChanged':
        if (this.gl) this.uploadStageTextures(this.gl, this.game.stage);
        this.snapCamera();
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
      this.callbacks.onError?.('WebGL2 non è supportato su questo dispositivo.');
      return false;
    }
    this.gl = gl;
    if (!this.buildResources(gl)) return false;

    this.uploadStageTextures(gl, this.game.stage);
    this.snapCamera();
    this.attachEvents();
    this.resize();
    this.callbacks.onQualityChange?.(this.quality);
    this.callbacks.onCameraModeChange?.(this.cameraMode);
    this.emitSnapshot();

    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
    return true;
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s) || 'Errore shader';
      console.error('Shader compile error:', log);
      this.callbacks.onError?.(log);
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  private buildResources(gl: WebGL2RenderingContext): boolean {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vs || !fs) return false;

    const prog = gl.createProgram();
    if (!prog) return false;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || 'Errore link programma';
      console.error(log);
      this.callbacks.onError?.(log);
      gl.deleteProgram(prog);
      return false;
    }
    this.program = prog;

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
    const posLoc = gl.getAttribLocation(prog, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const makeTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, GRID_SIZE, GRID_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return tex;
    };

    this.castleTex = makeTex();
    this.gemTex = makeTex();
    this.uploadedStageIdx = -1;

    const names = [
      'u_resolution', 'u_time', 'u_quality',
      'u_camPos', 'u_camForward', 'u_camRight', 'u_camUp', 'u_focalLength',
      'u_castleTex', 'u_gemTex',
      'u_skyTop', 'u_skyHorizon', 'u_sunDir', 'u_sunColor', 'u_fogColor', 'u_fogDensity',
      'u_floorA', 'u_floorB', 'u_wallColor', 'u_trimColor', 'u_accentColor', 'u_moatColor', 'u_floorReflect',
      'u_bearPos', 'u_bearYaw', 'u_bearWalk', 'u_bearStretch', 'u_bearHasHat', 'u_bearFlash',
      'u_elevCount', 'u_elev0', 'u_elev1',
      'u_hatPos', 'u_honeyPos', 'u_cauldron',
      'u_enemyCount', 'u_enemyPos', 'u_enemyMeta',
      'u_sparkCount', 'u_sparkPos', 'u_sparkCol',
    ];
    this.uniforms = {};
    for (const n of names) {
      this.uniforms[n] = gl.getUniformLocation(prog, n);
    }
    return true;
  }

  private uploadStageTextures(gl: WebGL2RenderingContext, stage: CastleStageDef) {
    if (!this.castleTex || !this.gemTex) return;
    gl.bindTexture(gl.TEXTURE_2D, this.castleTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D, 0, 0, 0, GRID_SIZE, GRID_SIZE, gl.RGBA, gl.UNSIGNED_BYTE,
      encodeCastleTexture(stage)
    );
    this.uploadGemTexture(gl);
    this.uploadedStageIdx = stage.index;
  }

  private uploadGemTexture(gl: WebGL2RenderingContext) {
    if (!this.gemTex) return;
    gl.bindTexture(gl.TEXTURE_2D, this.gemTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D, 0, 0, 0, GRID_SIZE, GRID_SIZE, gl.RGBA, gl.UNSIGNED_BYTE,
      encodeGemTexture(this.game.stage, this.game.gemCollected)
    );
    this.game.gemsDirty = false;
  }

  public startGame(stageIndex = 0) {
    this.audio.unlock();
    this.game.startGame(stageIndex);
    this.emitSnapshot();
  }

  public selectTitleStage(stageIndex: number) {
    this.game.selectTitleStage(stageIndex);
    this.emitSnapshot();
  }

  public jumpToStage(stageIndex: number) {
    this.audio.unlock();
    this.game.jumpToStage(stageIndex);
    this.emitSnapshot();
  }

  public restartStage() {
    this.audio.unlock();
    this.game.restartStage();
    this.emitSnapshot();
  }

  public togglePause() {
    this.game.togglePause();
    this.emitSnapshot();
  }

  public toggleMute(): boolean {
    const m = this.audio.toggleMute();
    this.callbacks.onMutedChange?.(m);
    return m;
  }

  public cycleCameraMode() {
    const order: CastleCameraMode[] = ['isometric', 'chase', 'orbit'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx];
    this.callbacks.onCameraModeChange?.(this.cameraMode);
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

  public rotateCastle(deltaRad: number) {
    this.orbitAngle += deltaRad;
  }

  public toggleDifficulty() {
    this.game.setDifficulty(this.game.difficulty === 'easy' ? 'classic' : 'easy');
    this.emitSnapshot();
  }

  public setDifficulty(mode: 'easy' | 'classic') {
    this.game.setDifficulty(mode);
    this.emitSnapshot();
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
      const ang = Math.PI * 0.25 + Math.sin(t * 0.22) * 0.55;
      const dist = 16.4;
      return {
        pos: [8.0 + Math.sin(ang) * dist, 11.4 + Math.sin(t * 0.4) * 0.5, 8.0 + Math.cos(ang) * dist],
        target: [8.0, 2.0, 8.0],
        focal: 1.56,
      };
    }

    if (this.cameraMode === 'orbit') {
      const ang = this.orbitAngle + t * 0.22;
      const dist = 16.0;
      return {
        pos: [8.0 + Math.sin(ang) * dist, 11.0, 8.0 + Math.cos(ang) * dist],
        target: [8.0, 2.0, 8.0],
        focal: 1.60,
      };
    }

    if (this.cameraMode === 'chase') {
      const dist = 7.2;
      return {
        pos: [g.bx + Math.sin(this.orbitAngle) * dist, g.by + 5.2, g.bz + Math.cos(this.orbitAngle) * dist],
        target: [g.bx, g.by + 0.65, g.bz],
        focal: 1.64,
      };
    }

    // Kid-friendly closer isometric view so Bentley Bear & every gem shine big and clear!
    const dist = 14.2;
    return {
      pos: [
        lerp(8.0, g.bx, 0.42) + Math.sin(this.orbitAngle) * dist,
        11.6 + Math.max(0, g.by - 1.5) * 0.35,
        lerp(8.0, g.bz, 0.42) + Math.cos(this.orbitAngle) * dist,
      ],
      target: [lerp(8.0, g.bx, 0.5), 1.8 + Math.max(0, g.by - 1.5) * 0.25, lerp(8.0, g.bz, 0.5)],
      focal: 1.65,
    };
  }

  private snapCamera() {
    const d = this.getDesiredCamera();
    this.camPos = [...d.pos];
    this.camTarget = [...d.target];
    this.focalLength = d.focal;
  }

  private updateCamera(dt: number) {
    this.shakeAmp *= Math.exp(-9.0 * dt);
    const d = this.getDesiredCamera();
    const k = 1 - Math.exp(-6.5 * dt);
    this.camPos[0] = lerp(this.camPos[0], d.pos[0], k);
    this.camPos[1] = lerp(this.camPos[1], d.pos[1], k);
    this.camPos[2] = lerp(this.camPos[2], d.pos[2], k);
    this.camTarget[0] = lerp(this.camTarget[0], d.target[0], k);
    this.camTarget[1] = lerp(this.camTarget[1], d.target[1], k);
    this.camTarget[2] = lerp(this.camTarget[2], d.target[2], k);
    this.focalLength = lerp(this.focalLength, d.focal, 1 - Math.exp(-5.0 * dt));

    const sx = this.shakeAmp > 0.002 ? Math.sin(this.game.time * 70) * this.shakeAmp : 0;
    const sy = this.shakeAmp > 0.002 ? Math.cos(this.game.time * 62) * this.shakeAmp * 0.7 : 0;
    const effPos: Vec3 = [this.camPos[0] + sx, this.camPos[1] + sy, this.camPos[2]];
    const forward = normalize([
      this.camTarget[0] - effPos[0],
      this.camTarget[1] - effPos[1],
      this.camTarget[2] - effPos[2],
    ]);
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    return { pos: effPos, forward, right, up };
  }

  private updateInput(camForward: Vec3, camRight: Vec3, dt: number) {
    if (this.keys.has('KeyQ') === false) {
      // E / Z gently rotate the raytraced castle view
      if (this.keys.has('KeyE')) this.orbitAngle += dt * 1.3;
      if (this.keys.has('KeyZ')) this.orbitAngle -= dt * 1.3;
    }

    let sx = this.touchVecX;
    let sy = this.touchVecY;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) sx += 1;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) sx -= 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) sy += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) sy -= 1;

    const mag = Math.hypot(sx, sy);
    if (mag > 1) { sx /= mag; sy /= mag; }

    const fXZ = normalize([camForward[0], 0, camForward[2]]);
    const rXZ = normalize([camRight[0], 0, camRight[2]]);
    this.game.inputX = rXZ[0] * sx + fXZ[0] * sy;
    this.game.inputZ = rXZ[2] * sx + fXZ[2] * sy;
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (
      e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }
    this.audio.unlock();
    this.keys.add(e.code);

    if (e.code === 'Space' && !e.repeat) {
      if (this.game.phase === 'title') this.startGame(this.game.stageIndex);
      else if (this.game.phase === 'playing') this.triggerJump();
      else if (this.game.phase === 'gameOver' || this.game.phase === 'victory') this.startGame(0);
    } else if (e.code === 'Enter' && !e.repeat) {
      if (this.game.phase === 'title') this.startGame(this.game.stageIndex);
      else if (this.game.phase === 'gameOver' || this.game.phase === 'victory') this.startGame(0);
    } else if (e.code === 'KeyP' && !e.repeat) this.togglePause();
    else if (e.code === 'KeyM' && !e.repeat) this.toggleMute();
    else if (e.code === 'KeyC' && !e.repeat) this.cycleCameraMode();
    else if (e.code === 'KeyQ' && !e.repeat) this.cycleQuality();
    else if (e.code === 'KeyR' && !e.repeat && this.game.phase !== 'title') this.restartStage();
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent) => {
    if (e.target !== this.canvas) return;
    this.dragging = true;
    this.lastDragX = e.clientX;
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastDragX;
    this.lastDragX = e.clientX;
    this.orbitAngle -= dx * 0.0065;
  };

  private handlePointerUp = () => {
    this.dragging = false;
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    if (this.gl && this.buildResources(this.gl)) {
      this.uploadStageTextures(this.gl, this.game.stage);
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
    const w = Math.max(1, Math.floor(window.innerWidth * effScale));
    const h = Math.max(1, Math.floor(window.innerHeight * effScale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  };

  private attachEvents() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private loop = (now: number) => {
    if (this.contextLost || !this.gl || !this.program) return;

    const rawMs = now - this.lastFrameTime;
    const dt = clamp(rawMs * 0.001, 0, 0.05);
    this.lastFrameTime = now;

    if (this.game.phase === 'playing' || this.game.phase === 'title') {
      this.frameAvgMs = this.frameAvgMs * 0.92 + Math.min(rawMs, 80) * 0.08;
      this.scaleCooldown -= dt;
      if (this.scaleCooldown <= 0 && this.frameAvgMs > 28 && this.renderScale > 0.62) {
        this.renderScale = Math.max(0.62, this.renderScale - 0.08);
        this.resize();
        this.scaleCooldown = 1.1;
      }
    }

    const basis = this.updateCamera(dt);
    this.updateInput(basis.forward, basis.right, dt);
    this.game.update(dt);

    const gl = this.gl;
    const u = this.uniforms;
    const g = this.game;
    const st = g.stage;
    const th = st.theme;

    if (this.uploadedStageIdx !== st.index) {
      this.uploadStageTextures(gl, st);
    } else if (g.gemsDirty) {
      this.uploadGemTexture(gl);
    }

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.castleTex);
    gl.uniform1i(u.u_castleTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.gemTex);
    gl.uniform1i(u.u_gemTex, 1);

    gl.uniform2f(u.u_resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.u_time, g.time);
    gl.uniform1i(u.u_quality, this.quality === 'fast' ? 0 : this.quality === 'balanced' ? 1 : 2);

    gl.uniform3fv(u.u_camPos, basis.pos);
    gl.uniform3fv(u.u_camForward, basis.forward);
    gl.uniform3fv(u.u_camRight, basis.right);
    gl.uniform3fv(u.u_camUp, basis.up);
    gl.uniform1f(u.u_focalLength, this.focalLength);

    gl.uniform3fv(u.u_skyTop, th.skyTop);
    gl.uniform3fv(u.u_skyHorizon, th.skyHorizon);
    gl.uniform3fv(u.u_sunDir, th.sunDir);
    gl.uniform3fv(u.u_sunColor, th.sunColor);
    gl.uniform3fv(u.u_fogColor, th.fogColor);
    gl.uniform1f(u.u_fogDensity, th.fogDensity);
    gl.uniform3fv(u.u_floorA, th.floorA);
    gl.uniform3fv(u.u_floorB, th.floorB);
    gl.uniform3fv(u.u_wallColor, th.wallColor);
    gl.uniform3fv(u.u_trimColor, th.trimColor);
    gl.uniform3fv(u.u_accentColor, th.accentColor);
    gl.uniform3fv(u.u_moatColor, th.moatColor);
    gl.uniform1f(u.u_floorReflect, th.floorReflect);

    // Bentley Bear
    gl.uniform3f(u.u_bearPos, g.bx, g.by, g.bz);
    gl.uniform1f(u.u_bearYaw, g.bearYaw);
    gl.uniform1f(u.u_bearWalk, g.bearWalkPhase);
    gl.uniform1f(u.u_bearStretch, g.bearJumpStretch);
    gl.uniform1f(u.u_bearHasHat, g.hatTimer > 0 ? 1.0 : 0.0);
    gl.uniform1f(u.u_bearFlash, g.invulnRespawn > 0 ? Math.abs(Math.sin(g.time * 18.0)) : 0.0);

    // Elevators (max 2)
    gl.uniform1i(u.u_elevCount, Math.min(2, g.elevators.length));
    if (g.elevators.length > 0) {
      const e0 = g.elevators[0];
      gl.uniform4f(u.u_elev0, e0.gx + 0.5, e0.y, e0.gz + 0.5, 0);
    }
    if (g.elevators.length > 1) {
      const e1 = g.elevators[1];
      gl.uniform4f(u.u_elev1, e1.gx + 0.5, e1.y, e1.gz + 0.5, 0);
    }

    // Pickups & Cauldron
    if (g.hat && g.hat.active) {
      gl.uniform4f(u.u_hatPos, g.hat.x, g.hat.y, g.hat.z, 1.0);
    } else {
      gl.uniform4f(u.u_hatPos, 0, 0, 0, 0);
    }
    if (g.honey && g.honey.active) {
      gl.uniform4f(u.u_honeyPos, g.honey.x, g.honey.y, g.honey.z, 1.0);
    } else {
      gl.uniform4f(u.u_honeyPos, 0, 0, 0, 0);
    }
    if (st.cauldron) {
      gl.uniform4f(u.u_cauldron, st.cauldron.gx + 0.5, 1.0, st.cauldron.gz + 0.5, 1.0);
    } else {
      gl.uniform4f(u.u_cauldron, 0, 0, 0, 0);
    }

    // Enemies (max 8)
    const eCount = Math.min(8, g.enemies.length);
    for (let i = 0; i < eCount; i++) {
      const e = g.enemies[i];
      this.enemyPosArr[i * 4] = e.x;
      this.enemyPosArr[i * 4 + 1] = e.y;
      this.enemyPosArr[i * 4 + 2] = e.z;
      this.enemyPosArr[i * 4 + 3] = enemyKindToCode(e.kind);
      this.enemyMetaArr[i * 4] = e.yaw;
      this.enemyMetaArr[i * 4 + 1] = e.phase;
      this.enemyMetaArr[i * 4 + 2] = e.stunTimer;
      this.enemyMetaArr[i * 4 + 3] = e.alive ? 1.0 : 0.0;
    }
    gl.uniform1i(u.u_enemyCount, eCount);
    gl.uniform4fv(u.u_enemyPos, this.enemyPosArr);
    gl.uniform4fv(u.u_enemyMeta, this.enemyMetaArr);

    // Sparks (max 16)
    const spCount = Math.min(16, g.sparks.length);
    for (let i = 0; i < spCount; i++) {
      const s = g.sparks[i];
      const fade = Math.max(0, 1 - s.life / s.maxLife);
      this.sparkPosArr[i * 4] = s.x;
      this.sparkPosArr[i * 4 + 1] = s.y;
      this.sparkPosArr[i * 4 + 2] = s.z;
      this.sparkPosArr[i * 4 + 3] = s.size * (0.4 + fade * 0.85);
      this.sparkColArr[i * 3] = s.color[0] * fade;
      this.sparkColArr[i * 3 + 1] = s.color[1] * fade;
      this.sparkColArr[i * 3 + 2] = s.color[2] * fade;
    }
    gl.uniform1i(u.u_sparkCount, spCount);
    gl.uniform4fv(u.u_sparkPos, this.sparkPosArr);
    gl.uniform3fv(u.u_sparkCol, this.sparkColArr);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.08) {
      this.snapshotTimer = 0;
      this.emitSnapshot();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  public destroy() {
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.audio.destroy();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.gl) {
      if (this.castleTex) this.gl.deleteTexture(this.castleTex);
      if (this.gemTex) this.gl.deleteTexture(this.gemTex);
      if (this.vbo) this.gl.deleteBuffer(this.vbo);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.gl = null;
  }
}

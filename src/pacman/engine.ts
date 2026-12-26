import { ArcadeAudio } from './audio';
import { GameEvent, GameSnapshot, PacmanGame } from './game';
import {
  DIR_VECTORS,
  Direction,
  FRUIT_POS,
  MAZE_HEIGHT,
  MAZE_WIDTH,
  packMazeTexture,
  tileToWorld,
} from './maze';
import { FRAGMENT_SHADER_SOURCE, VERTEX_SHADER_SOURCE } from './shaders';

export type CameraMode = 'dynamic' | 'classic';

export interface JoystickState {
  active: boolean;
  originX: number;
  originY: number;
  dx: number;
  dy: number;
  direction: Direction;
}

export interface EngineCallbacks {
  onSnapshot?: (snapshot: GameSnapshot) => void;
  onJoystickChange?: (state: JoystickState) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  onError?: (message: string) => void;
  onContextLost?: (lost: boolean) => void;
  onMutedChange?: (muted: boolean) => void;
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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// Rotate vector v around unit axis k by angle (Rodrigues' formula)
function rotateAroundAxis(v: Vec3, k: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const kxv = cross(k, v);
  return [
    v[0] * c + kxv[0] * s + k[0] * kv * (1 - c),
    v[1] * c + kxv[1] * s + k[1] * kv * (1 - c),
    v[2] * c + kxv[2] * s + k[2] * kv * (1 - c),
  ];
}

interface Uniforms {
  resolution: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
  camPos: WebGLUniformLocation | null;
  camForward: WebGLUniformLocation | null;
  camRight: WebGLUniformLocation | null;
  camUp: WebGLUniformLocation | null;
  focalLength: WebGLUniformLocation | null;
  mazeTex: WebGLUniformLocation | null;
  pacPos: WebGLUniformLocation | null;
  pacDir: WebGLUniformLocation | null;
  pacMouth: WebGLUniformLocation | null;
  deathProgress: WebGLUniformLocation | null;
  ghostPos: WebGLUniformLocation | null;
  ghostDir: WebGLUniformLocation | null;
  ghostColor: WebGLUniformLocation | null;
  ghostState: WebGLUniformLocation | null;
  fruitActive: WebGLUniformLocation | null;
  fruitPos: WebGLUniformLocation | null;
  levelFlash: WebGLUniformLocation | null;
}

const JOY_DEADZONE = 10; // Ultra-responsive finger steering threshold (px)
const JOY_MAX_RADIUS = 44; // Visual floating joystick thumb radius (px)
const JOY_RECENTER_DIST = 66; // Allows effortless instant reversals without lifting finger

export class PacmanRaytraceEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private mazeTex: WebGLTexture | null = null;
  private mazeTexData = new Uint8Array(MAZE_WIDTH * MAZE_HEIGHT * 4);
  private mazeDirty = true;
  private uniforms: Uniforms | null = null;

  public game: PacmanGame;
  public audio: ArcadeAudio;
  private callbacks: EngineCallbacks;

  // Algorithmic camera state
  private cameraMode: CameraMode = 'dynamic';
  private camPos: Vec3 = [0, 26, 17];
  private camTarget: Vec3 = [0, 0, 0];
  private focalLength = 1.65;
  private camBankAngle = 0;
  private smoothedLookX = 0;
  private smoothedLookZ = 0;
  private prevCamX = 0;
  private zoomPunch = 0;
  private shakeAmp = 0;

  // Floating virtual joystick / finger steering
  private pointerDown = false;
  private activeTouchId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyDx = 0;
  private joyDy = 0;
  private lastDirSent: Direction = 'none';

  // Optional subtle phone tilt parallax
  private tiltOffsetX = 0;
  private contextLost = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private snapshotTimer = 0;

  // Preallocated uniform arrays (4 classic ghosts)
  private ghostPosArr = new Float32Array(12);
  private ghostDirArr = new Float32Array(8);
  private ghostColorArr = new Float32Array(12);
  private ghostStateArr = new Int32Array(4);

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.audio = new ArcadeAudio();
    this.game = new PacmanGame((ev) => this.handleGameEvent(ev));
  }

  private handleGameEvent(ev: GameEvent) {
    switch (ev.type) {
      case 'mazeDirty':
        this.mazeDirty = true;
        break;
      case 'start':
        this.audio.playStartJingle();
        this.zoomPunch = 0.35;
        this.emitSnapshot();
        break;
      case 'dot':
        this.audio.playWaka(ev.comboIndex);
        this.zoomPunch = Math.min(0.18, this.zoomPunch + 0.045);
        break;
      case 'power':
        this.audio.playPowerPellet();
        this.zoomPunch = 0.78;
        this.shakeAmp = Math.max(this.shakeAmp, 0.28);
        this.emitSnapshot();
        break;
      case 'eatGhost':
        this.audio.playEatGhost();
        this.zoomPunch = 1.05;
        this.shakeAmp = Math.max(this.shakeAmp, 0.45);
        this.emitSnapshot();
        break;
      case 'eatFruit':
        this.audio.playEatFruit();
        this.zoomPunch = 0.6;
        this.shakeAmp = Math.max(this.shakeAmp, 0.16);
        this.emitSnapshot();
        break;
      case 'death':
        this.audio.playDeath();
        this.shakeAmp = Math.max(this.shakeAmp, 0.55);
        this.emitSnapshot();
        break;
      case 'levelClear':
        this.audio.playLevelClear();
        this.zoomPunch = 0.5;
        this.emitSnapshot();
        break;
      case 'gameOver':
        this.audio.stopSiren();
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
    if (!this.buildResources(gl)) {
      return false;
    }

    this.attachEvents();
    this.resize();
    this.snapCameraImmediate();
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
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Errore compilazione shader';
      console.error(log);
      this.callbacks.onError?.(log);
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private buildResources(gl: WebGL2RenderingContext): boolean {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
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

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    packMazeTexture(this.game.maze, this.mazeTexData);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      MAZE_WIDTH,
      MAZE_HEIGHT,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.mazeTexData
    );
    this.mazeTex = tex;
    this.mazeDirty = false;

    this.uniforms = {
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      time: gl.getUniformLocation(program, 'u_time'),
      camPos: gl.getUniformLocation(program, 'u_camPos'),
      camForward: gl.getUniformLocation(program, 'u_camForward'),
      camRight: gl.getUniformLocation(program, 'u_camRight'),
      camUp: gl.getUniformLocation(program, 'u_camUp'),
      focalLength: gl.getUniformLocation(program, 'u_focalLength'),
      mazeTex: gl.getUniformLocation(program, 'u_mazeTex'),
      pacPos: gl.getUniformLocation(program, 'u_pacPos'),
      pacDir: gl.getUniformLocation(program, 'u_pacDir'),
      pacMouth: gl.getUniformLocation(program, 'u_pacMouth'),
      deathProgress: gl.getUniformLocation(program, 'u_deathProgress'),
      ghostPos: gl.getUniformLocation(program, 'u_ghostPos'),
      ghostDir: gl.getUniformLocation(program, 'u_ghostDir'),
      ghostColor: gl.getUniformLocation(program, 'u_ghostColor'),
      ghostState: gl.getUniformLocation(program, 'u_ghostState'),
      fruitActive: gl.getUniformLocation(program, 'u_fruitActive'),
      fruitPos: gl.getUniformLocation(program, 'u_fruitPos'),
      levelFlash: gl.getUniformLocation(program, 'u_levelFlash'),
    };

    return true;
  }

  private uploadMazeTextureIfDirty() {
    if (!this.mazeDirty || !this.gl || !this.mazeTex) return;
    packMazeTexture(this.game.maze, this.mazeTexData);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.mazeTex);
    this.gl.texSubImage2D(
      this.gl.TEXTURE_2D,
      0,
      0,
      0,
      MAZE_WIDTH,
      MAZE_HEIGHT,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      this.mazeTexData
    );
    this.mazeDirty = false;
  }

  public startGame() {
    this.audio.unlock();
    this.game.startNewGame();
    this.emitSnapshot();
  }

  public togglePause() {
    this.game.togglePause();
    if (this.game.phase === 'paused') {
      this.audio.stopSiren();
    }
    this.emitSnapshot();
  }

  public toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.callbacks.onMutedChange?.(muted);
    return muted;
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
  }

  public setDirection(dir: Exclude<Direction, 'none'>) {
    this.audio.unlock();
    this.game.setDesiredDirection(dir);
  }

  public emitSnapshot() {
    this.callbacks.onSnapshot?.(this.game.getSnapshot());
  }

  private emitJoystick(active: boolean) {
    this.callbacks.onJoystickChange?.({
      active,
      originX: this.joyOriginX,
      originY: this.joyOriginY,
      dx: this.joyDx,
      dy: this.joyDy,
      direction: active ? this.lastDirSent : 'none',
    });
  }

  /**
   * Algorithmic cinematic camera with predictive look-ahead pan,
   * ghost-proximity framing, dynamic zoom breathing, impact zoom punch,
   * sweeping title orbit, dying push-in, and level-clear crane pullback.
   */
  private getDesiredCamera(dt: number): {
    pos: Vec3;
    target: Vec3;
    focal: number;
    bankTarget: number;
  } {
    const aspect = Math.max(0.45, this.canvas.width / Math.max(1, this.canvas.height));
    const portraitScale = aspect < 1 ? clamp(1.18 - aspect * 0.28, 1.0, 1.25) : 1.0;

    // Static full-board overview mode
    if (this.cameraMode === 'classic') {
      const focal = 1.65;
      const distForH = 17.8 * focal;
      const distForW = (16.4 * focal) / aspect;
      const baseDist = Math.max(distForH, distForW);
      return {
        pos: [this.tiltOffsetX * 3.8, baseDist * 0.92, baseDist * 0.56],
        target: [0, 0, 0.65],
        focal,
        bankTarget: 0,
      };
    }

    const t = this.game.time;
    const [pacWX, pacWZ] = tileToWorld(this.game.pacman.x, this.game.pacman.y);
    const [pdx, pdy] = DIR_VECTORS[this.game.pacman.dir];

    // Title screen: lower dramatic grazing flyover showing razor-sharp Fresnel reflections
    if (this.game.phase === 'title') {
      const orbitAngle = t * 0.34;
      const breathe = Math.sin(t * 0.55) * 2.8;
      const height = (9.2 + breathe) * portraitScale;
      const radiusZ = 14.5 + Math.cos(t * 0.42) * 3.0;
      return {
        pos: [Math.sin(orbitAngle) * 10.5, height, Math.cos(orbitAngle * 0.65) * 7.5 + radiusZ * 0.65],
        target: [Math.sin(t * 0.45) * 3.6, 0.35, Math.cos(t * 0.37) * 3.0 + 0.4],
        focal: 1.56 + Math.sin(t * 0.5) * 0.14,
        bankTarget: Math.cos(orbitAngle) * 0.036,
      };
    }

    // Level Clear: heroic sweeping crane pullback revealing the flashing maze
    if (this.game.phase === 'levelClear') {
      const focal = 1.62;
      const dist = Math.max(17.5 * focal, (16.0 * focal) / aspect);
      return {
        pos: [Math.sin(t * 1.4) * 7.5, dist * 0.85, dist * 0.66],
        target: [0, 0, 0.4],
        focal,
        bankTarget: Math.cos(t * 1.4) * 0.025,
      };
    }

    // Dying: intense dramatic zoom push-in & low orbit around mirror-gold Pac-Man
    if (this.game.phase === 'dying') {
      const dp = this.game.deathProgress;
      const swirl = dp * 1.25;
      const zoomDist = lerp(10.5, 4.4, dp) * portraitScale;
      return {
        pos: [
          pacWX + Math.sin(swirl) * zoomDist * 0.72,
          lerp(6.8, 3.1, dp) * portraitScale,
          pacWZ + Math.cos(swirl) * zoomDist,
        ],
        target: [pacWX, 0.45, pacWZ],
        focal: lerp(1.65, 2.08, dp),
        bankTarget: 0.042 * (1 - dp),
      };
    }

    // Ready intro: low hero swoop down toward mirror-gold Pac-Man
    if (this.game.phase === 'ready') {
      return {
        pos: [
          pacWX * 0.55 + Math.sin(t * 1.1) * 2.2,
          8.8 * portraitScale,
          pacWZ + 11.4 * portraitScale,
        ],
        target: [pacWX * 0.72, 0.38, pacWZ - 1.4],
        focal: 1.6,
        bankTarget: 0,
      };
    }

    // --- Active Algorithmic Play Camera ---
    // Smooth predictive look-ahead along Pac-Man's velocity direction
    const lookMag = this.game.pacman.moving ? 2.95 : 1.0;
    const lookK = 1 - Math.exp(-4.2 * dt);
    this.smoothedLookX = lerp(this.smoothedLookX, pdx * lookMag, lookK);
    this.smoothedLookZ = lerp(this.smoothedLookZ, pdy * lookMag, lookK);

    let focusX = pacWX + this.smoothedLookX;
    let focusZ = pacWZ + this.smoothedLookZ;

    // Ghost-aware dynamic framing & zoom factor
    const { ghost: nearGhost, dist: ghostDist, threatening } =
      this.game.getNearestGhostInfo();

    let actionZoom = 0;
    if (nearGhost && ghostDist < 7.5) {
      const weight = clamp((7.5 - ghostDist) / 5.5, 0, 1);
      const [gx, gz] = tileToWorld(nearGhost.x, nearGhost.y);
      const pull = threatening ? 0.34 : 0.25;
      focusX = lerp(focusX, (pacWX + gx) * 0.5, weight * pull);
      focusZ = lerp(focusZ, (pacWZ + gz) * 0.5, weight * pull);
      actionZoom = Math.max(actionZoom, weight * (threatening ? 0.92 : 0.72));
    }

    if (this.game.frightenedTimer > 0) {
      actionZoom = Math.max(actionZoom, 0.44);
    }

    const punchBoost = this.zoomPunch * 0.48;
    const totalZoom = clamp(actionZoom + punchBoost, 0, 1.15);

    const targetX = clamp(focusX * 0.88, -10.5, 10.5);
    const targetZ = clamp(focusZ * 0.88, -11.5, 12.0);

    // Lower cinematic camera height maximizes Schlick Fresnel reflections on floor & glass walls!
    const baseHeight = lerp(11.4, 5.8, clamp(totalZoom, 0, 1)) * portraitScale;
    const baseBack = lerp(14.2, 8.8, clamp(totalZoom, 0, 1)) * portraitScale;

    const dynamicSidePan =
      clamp(pdx * 1.55, -1.65, 1.65) +
      Math.sin(t * 0.7) * 0.65 +
      this.tiltOffsetX * 3.8;

    const desiredPosX = clamp(targetX + dynamicSidePan, -15.5, 15.5);
    const desiredPosY = Math.max(4.8, baseHeight + Math.sin(t * 0.9) * 0.32);
    const desiredPosZ = targetZ + baseBack;

    const desiredFocal = lerp(1.54, 1.92, clamp(totalZoom, 0, 1)) + this.zoomPunch * 0.14;

    const camVelX = dt > 1e-4 ? (this.camPos[0] - this.prevCamX) / dt : 0;
    const bankTarget = clamp(-camVelX * 0.0055 - pdx * 0.015, -0.07, 0.07);

    return {
      pos: [desiredPosX, desiredPosY, desiredPosZ],
      target: [targetX, 0.35, targetZ - 0.35],
      focal: desiredFocal,
      bankTarget,
    };
  }

  private snapCameraImmediate() {
    const desired = this.getDesiredCamera(0.016);
    this.camPos = [...desired.pos];
    this.camTarget = [...desired.target];
    this.focalLength = desired.focal;
    this.prevCamX = this.camPos[0];
  }

  private updateCamera(dt: number) {
    // Smooth decay of zoom punch & micro screen shake
    this.zoomPunch *= Math.exp(-5.2 * dt);
    if (this.zoomPunch < 0.001) this.zoomPunch = 0;

    this.shakeAmp *= Math.exp(-9.5 * dt);
    if (this.shakeAmp < 0.002) this.shakeAmp = 0;

    this.prevCamX = this.camPos[0];

    const desired = this.getDesiredCamera(dt);
    // Responsive critically-damped feel for position, target, zoom, and bank
    const posK = 1 - Math.exp(-4.6 * dt);
    const targetK = 1 - Math.exp(-6.2 * dt);
    const focalK = 1 - Math.exp(-5.0 * dt);
    const bankK = 1 - Math.exp(-4.5 * dt);

    this.camPos[0] = lerp(this.camPos[0], desired.pos[0], posK);
    this.camPos[1] = lerp(this.camPos[1], desired.pos[1], posK);
    this.camPos[2] = lerp(this.camPos[2], desired.pos[2], posK);

    this.camTarget[0] = lerp(this.camTarget[0], desired.target[0], targetK);
    this.camTarget[1] = lerp(this.camTarget[1], desired.target[1], targetK);
    this.camTarget[2] = lerp(this.camTarget[2], desired.target[2], targetK);

    this.focalLength = lerp(this.focalLength, desired.focal, focalK);
    this.camBankAngle = lerp(this.camBankAngle, desired.bankTarget, bankK);

    // Subtle procedural impact shake on big moments (power pellet, eat ghost, death)
    const shakeX = this.shakeAmp > 0 ? Math.sin(this.game.time * 58) * this.shakeAmp : 0;
    const shakeY = this.shakeAmp > 0 ? Math.cos(this.game.time * 67) * this.shakeAmp * 0.7 : 0;

    const effectivePos: Vec3 = [
      this.camPos[0] + shakeX,
      this.camPos[1] + shakeY,
      this.camPos[2],
    ];

    const forward = normalize([
      this.camTarget[0] - effectivePos[0],
      this.camTarget[1] - effectivePos[1],
      this.camTarget[2] - effectivePos[2],
    ]);
    const baseRight = normalize(cross(forward, [0, 1, 0]));

    // Apply subtle cinematic roll/bank around forward axis
    const bankedRight =
      Math.abs(this.camBankAngle) > 1e-4
        ? normalize(rotateAroundAxis(baseRight, forward, this.camBankAngle))
        : baseRight;
    const bankedUp = cross(bankedRight, forward);

    return { pos: effectivePos, forward, right: bankedRight, up: bankedUp };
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

    if (e.code === 'ArrowUp' || e.code === 'KeyW') this.setDirection('up');
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.setDirection('down');
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.setDirection('left');
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.setDirection('right');
    else if (e.code === 'KeyP' && !e.repeat) this.togglePause();
    else if (e.code === 'KeyM' && !e.repeat) this.toggleMute();
    else if (e.code === 'KeyC' && !e.repeat) {
      this.cameraMode = this.cameraMode === 'dynamic' ? 'classic' : 'dynamic';
      this.callbacks.onCameraModeChange?.(this.cameraMode);
    } else if (
      (e.code === 'Enter' || e.code === 'Space') &&
      (this.game.phase === 'title' || this.game.phase === 'gameOver')
    ) {
      this.startGame();
    }
  };

  // --- Super-easy Floating Virtual Joystick & Continuous Finger Steering ---
  private startPointerControl(x: number, y: number) {
    this.audio.unlock();
    this.pointerDown = true;
    this.joyOriginX = x;
    this.joyOriginY = y;
    this.joyDx = 0;
    this.joyDy = 0;
    this.lastDirSent = 'none';
    this.emitJoystick(true);
  }

  private movePointerControl(x: number, y: number) {
    if (!this.pointerDown) return;
    let dx = x - this.joyOriginX;
    let dy = y - this.joyOriginY;
    let dist = Math.hypot(dx, dy);

    // Recenter origin gently when finger travels far so rapid opposite turns feel instant
    if (dist > JOY_RECENTER_DIST) {
      const pull = (dist - JOY_RECENTER_DIST) / dist;
      this.joyOriginX += dx * pull;
      this.joyOriginY += dy * pull;
      dx = x - this.joyOriginX;
      dy = y - this.joyOriginY;
      dist = Math.hypot(dx, dy);
    }

    const clampedDist = Math.min(dist, JOY_MAX_RADIUS);
    if (dist > 1e-4) {
      this.joyDx = (dx / dist) * clampedDist;
      this.joyDy = (dy / dist) * clampedDist;
    } else {
      this.joyDx = 0;
      this.joyDy = 0;
    }

    if (dist >= JOY_DEADZONE) {
      let next: Exclude<Direction, 'none'>;
      if (Math.abs(dx) > Math.abs(dy)) {
        next = dx > 0 ? 'right' : 'left';
      } else {
        next = dy > 0 ? 'down' : 'up';
      }

      if (next !== this.lastDirSent) {
        this.lastDirSent = next;
        this.setDirection(next);
      }
    }

    this.emitJoystick(true);
  }

  private endPointerControl() {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    this.activeTouchId = null;
    this.joyDx = 0;
    this.joyDy = 0;
    this.lastDirSent = 'none';
    this.emitJoystick(false);
  }

  private onTouchStart = (e: TouchEvent) => {
    if (this.activeTouchId !== null) return;
    if (e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.activeTouchId = t.identifier;
      this.startPointerControl(t.clientX, t.clientY);
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.activeTouchId) {
        this.movePointerControl(t.clientX, t.clientY);
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        this.endPointerControl();
        break;
      }
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (e.button === 0) {
      this.startPointerControl(e.clientX, e.clientY);
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    this.movePointerControl(e.clientX, e.clientY);
  };

  private onMouseUp = () => {
    this.endPointerControl();
  };

  private onDeviceOrientation = (e: DeviceOrientationEvent) => {
    if (typeof e.gamma === 'number') {
      this.tiltOffsetX = clamp(e.gamma / 32, -1, 1);
    }
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.audio.stopSiren();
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
    window.addEventListener('resize', this.resize);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('deviceorientation', this.onDeviceOrientation, true);

    this.canvas.addEventListener('mousedown', this.onMouseDown);
    this.canvas.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.canvas.addEventListener('touchmove', this.onTouchMove, { passive: true });
    this.canvas.addEventListener('touchend', this.onTouchEnd);
    this.canvas.addEventListener('touchcancel', this.onTouchEnd);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private updateAudioSiren(dt: number) {
    if (this.game.phase !== 'playing') {
      this.audio.updateSiren('off', dt);
      return;
    }

    if (this.game.hasEatenGhost()) {
      this.audio.updateSiren('eyes', dt);
    } else if (this.game.frightenedTimer > 0) {
      this.audio.updateSiren('fright', dt);
    } else {
      const progress =
        1 - this.game.maze.remainingPellets / Math.max(1, this.game.maze.totalPellets);
      this.audio.updateSiren('normal', dt, progress);
    }
  }

  private loop = (now: number) => {
    if (this.contextLost || !this.gl || !this.program || !this.uniforms) return;

    const rawDt = (now - this.lastFrameTime) * 0.001;
    const dt = clamp(rawDt, 0, 0.05);
    this.lastFrameTime = now;

    this.game.update(dt);
    this.updateAudioSiren(dt);
    this.uploadMazeTextureIfDirty();

    const basis = this.updateCamera(dt);

    const [pacWX, pacWZ] = tileToWorld(this.game.pacman.x, this.game.pacman.y);
    const [pdx, pdy] = DIR_VECTORS[this.game.pacman.dir];
    const mouthBase =
      this.game.phase === 'dying'
        ? 0.25 + this.game.deathProgress * 1.15
        : 0.14 + Math.abs(Math.sin(this.game.pacman.mouthPhase * 0.5)) * 0.68;

    const frightFlash =
      this.game.frightenedTimer > 0 &&
      this.game.frightenedTimer < 2.2 &&
      Math.floor(this.game.time * 7) % 2 === 0;

    for (let i = 0; i < 4; i++) {
      const g = this.game.ghosts[i];
      const [gx, gz] = tileToWorld(g.x, g.y);
      const [gdx, gdy] = DIR_VECTORS[g.dir];

      this.ghostPosArr[i * 3 + 0] = gx;
      this.ghostPosArr[i * 3 + 1] = 0.0;
      this.ghostPosArr[i * 3 + 2] = gz;

      this.ghostDirArr[i * 2 + 0] = gdx;
      this.ghostDirArr[i * 2 + 1] = gdy;

      this.ghostColorArr[i * 3 + 0] = g.colorRgb[0];
      this.ghostColorArr[i * 3 + 1] = g.colorRgb[1];
      this.ghostColorArr[i * 3 + 2] = g.colorRgb[2];

      let stateCode = 0;
      if (g.state === 'eaten') stateCode = 3;
      else if (g.state === 'frightened') stateCode = frightFlash ? 2 : 1;
      this.ghostStateArr[i] = stateCode;
    }

    const [fx, fz] = tileToWorld(FRUIT_POS.x, FRUIT_POS.y);

    const gl = this.gl;
    const u = this.uniforms;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.mazeTex);
    gl.uniform1i(u.mazeTex, 0);

    gl.uniform2f(u.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.time, this.game.time);
    gl.uniform3fv(u.camPos, basis.pos);
    gl.uniform3fv(u.camForward, basis.forward);
    gl.uniform3fv(u.camRight, basis.right);
    gl.uniform3fv(u.camUp, basis.up);
    gl.uniform1f(u.focalLength, this.focalLength);

    gl.uniform3f(u.pacPos, pacWX, 0.44, pacWZ);
    gl.uniform2f(u.pacDir, pdx, pdy);
    gl.uniform1f(u.pacMouth, mouthBase);
    gl.uniform1f(u.deathProgress, this.game.deathProgress);

    gl.uniform3fv(u.ghostPos, this.ghostPosArr);
    gl.uniform2fv(u.ghostDir, this.ghostDirArr);
    gl.uniform3fv(u.ghostColor, this.ghostColorArr);
    gl.uniform1iv(u.ghostState, this.ghostStateArr);

    gl.uniform1i(u.fruitActive, this.game.fruitActive ? 1 : 0);
    gl.uniform3f(u.fruitPos, fx, 0.0, fz);
    gl.uniform1f(u.levelFlash, this.game.levelClearFlash);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.075) {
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
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('deviceorientation', this.onDeviceOrientation, true);

    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('touchstart', this.onTouchStart);
    this.canvas.removeEventListener('touchmove', this.onTouchMove);
    this.canvas.removeEventListener('touchend', this.onTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.onTouchEnd);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.gl) {
      if (this.mazeTex) this.gl.deleteTexture(this.mazeTex);
      if (this.vbo) this.gl.deleteBuffer(this.vbo);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.program) this.gl.deleteProgram(this.program);
    }

    this.gl = null;
    this.program = null;
    this.vao = null;
    this.vbo = null;
    this.mazeTex = null;
    this.uniforms = null;
  }
}

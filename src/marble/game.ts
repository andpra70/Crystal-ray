import {
  isSolidTile,
  LevelDef,
  LEVELS,
  sampleTrackHeight,
  TileType,
} from './levels';

export type GamePhase =
  | 'title'
  | 'levelIntro'
  | 'playing'
  | 'paused'
  | 'stageClear'
  | 'gameOver'
  | 'victory';

export type GameEvent =
  | { type: 'clack'; intensity: number }
  | { type: 'bumper' }
  | { type: 'boost' }
  | { type: 'gem' }
  | { type: 'checkpoint' }
  | { type: 'jump' }
  | { type: 'fall' }
  | { type: 'acid' }
  | { type: 'tick' }
  | { type: 'levelStart' }
  | { type: 'stageClear' }
  | { type: 'gameOver' }
  | { type: 'victory' }
  | { type: 'levelChanged'; levelIndex: number };

export interface MarbleSnapshot {
  phase: GamePhase;
  levelIndex: number;
  levelId: number;
  totalLevels: number;
  levelName: string;
  levelSubtitle: string;
  timeLeft: number;
  score: number;
  highScore: number;
  gemsCollected: number;
  gemsTotal: number;
  speed: number;
  progress: number; // 0..100
  bestTimes: Record<number, number>;
  elapsedLevelTime: number;
  callout: { text: string; tone: 'amber' | 'cyan' | 'red' | 'emerald' } | null;
}

export interface EnemyState {
  kind: 'steelie' | 'blackie';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  patrolAx: number;
  patrolAz: number;
  patrolBx: number;
  patrolBz: number;
  dir: number;
  speed: number;
  hitCooldown: number;
}

export interface SweeperState {
  x: number;
  y: number;
  z: number;
  cx: number;
  cz: number;
  baseY: number;
  spanX: number;
  spanZ: number;
  speed: number;
  phase: number;
  halfWidth: number;
  halfDepth: number;
  height: number;
}

export interface GemState {
  x: number;
  y: number;
  z: number;
  color: [number, number, number];
  collected: boolean;
  phase: number;
}

export interface SparkState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: [number, number, number];
}

export const MARBLE_RADIUS = 0.42;
const HIGH_SCORE_KEY = 'marble_madness_rt_high_score_v1';
const BEST_TIMES_KEY = 'marble_madness_rt_best_times_v1';

// 3x3 rotation matrix helpers (column-major or row-major consistent with GLSL)
function mulMat3(a: Float32Array, b: Float32Array, out: Float32Array) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[c * 3 + r] =
        a[0 * 3 + r] * b[c * 3 + 0] +
        a[1 * 3 + r] * b[c * 3 + 1] +
        a[2 * 3 + r] * b[c * 3 + 2];
    }
  }
}

function setAxisAngleMat3(
  ax: number,
  ay: number,
  az: number,
  angle: number,
  out: Float32Array
) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  // column-major
  out[0] = t * ax * ax + c;
  out[1] = t * ax * ay + s * az;
  out[2] = t * ax * az - s * ay;

  out[3] = t * ax * ay - s * az;
  out[4] = t * ay * ay + c;
  out[5] = t * ay * az + s * ax;

  out[6] = t * ax * az + s * ay;
  out[7] = t * ay * az - s * ax;
  out[8] = t * az * az + c;
}

export class MarbleGame {
  public phase: GamePhase = 'title';
  public levelIndex = 0;
  public level: LevelDef = LEVELS[0];
  public time = 0;
  public timeLeft = LEVELS[0].timeLimit;
  public elapsedLevelTime = 0;
  public score = 0;
  public highScore = 0;
  public bestTimes: Record<number, number> = {};

  // Player marble state
  public px = 8.0;
  public py = 7.42;
  public pz = 29.5;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public grounded = true;
  public onIce = false;
  public jumpCooldown = 0;
  public boostCooldown = 0;
  public hazardCooldown = 0;
  public flashTimer = 0;
  public shatterFade = 0; // 0 normal, >0 respawn fade pulse
  public respawnX = 8.0;
  public respawnY = 7.42;
  public respawnZ = 29.5;
  public activeCheckpointKey = '';

  // Physical rolling orientation (3x3 column-major matrix passed to shader)
  public marbleRot = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  private tmpRot = new Float32Array(9);
  private tmpMat = new Float32Array(9);

  // Camera-basis steering input (right, forward in world XZ normalized from input)
  public inputX = 0;
  public inputZ = 0;
  public inputJump = false;

  public enemies: EnemyState[] = [];
  public sweepers: SweeperState[] = [];
  public gems: GemState[] = [];
  public sparks: SparkState[] = [];

  private phaseTimer = 0;
  private lastTickSecond = -1;
  private callout: {
    text: string;
    tone: 'amber' | 'cyan' | 'red' | 'emerald';
    timer: number;
  } | null = null;

  private onEvent: (ev: GameEvent) => void;

  constructor(onEvent: (ev: GameEvent) => void) {
    this.onEvent = onEvent;
    this.loadStorage();
    this.loadLevel(0, false);
  }

  private loadStorage() {
    try {
      const hs = localStorage.getItem(HIGH_SCORE_KEY);
      if (hs) this.highScore = Math.max(0, parseInt(hs, 10) || 0);
      const bt = localStorage.getItem(BEST_TIMES_KEY);
      if (bt) {
        const parsed = JSON.parse(bt);
        if (parsed && typeof parsed === 'object') {
          this.bestTimes = parsed;
        }
      }
    } catch {}
  }

  private saveStorage() {
    try {
      localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
      localStorage.setItem(BEST_TIMES_KEY, JSON.stringify(this.bestTimes));
    } catch {}
  }

  private setCallout(
    text: string,
    tone: 'amber' | 'cyan' | 'red' | 'emerald',
    duration = 1.4
  ) {
    this.callout = { text, tone, timer: duration };
  }

  public loadLevel(index: number, triggerEvent = true) {
    const safeIdx = Math.max(0, Math.min(LEVELS.length - 1, index));
    this.levelIndex = safeIdx;
    this.level = LEVELS[safeIdx];
    this.timeLeft = this.level.timeLimit;
    this.elapsedLevelTime = 0;
    this.lastTickSecond = -1;

    this.respawnX = this.level.start.x;
    this.respawnY = this.level.start.h + MARBLE_RADIUS;
    this.respawnZ = this.level.start.z;
    this.activeCheckpointKey = '';

    this.resetMarbleToRespawn(false);

    this.enemies = this.level.enemies.map((e) => {
      const s = sampleTrackHeight(this.level, e.x, e.z);
      const baseH = s.h > -50 ? s.h : this.level.finish.h;
      return {
        kind: e.kind,
        x: e.x,
        y: baseH + e.radius,
        z: e.z,
        vx: 0,
        vz: 0,
        radius: e.radius,
        patrolAx: e.patrolAx,
        patrolAz: e.patrolAz,
        patrolBx: e.patrolBx,
        patrolBz: e.patrolBz,
        dir: 1,
        speed: e.speed,
        hitCooldown: 0,
      };
    });

    this.sweepers = this.level.sweepers.map((s) => ({
      x: s.cx,
      y: s.baseY,
      z: s.cz,
      cx: s.cx,
      cz: s.cz,
      baseY: s.baseY,
      spanX: s.spanX,
      spanZ: s.spanZ,
      speed: s.speed,
      phase: s.phase,
      halfWidth: s.halfWidth,
      halfDepth: s.halfDepth,
      height: s.height,
    }));

    this.gems = this.level.gems.map((g, idx) => {
      const s = sampleTrackHeight(this.level, g.x, g.z);
      const baseH = s.h > -50 ? s.h : this.level.start.h;
      return {
        x: g.x,
        y: baseH + 0.62,
        z: g.z,
        color: g.color,
        collected: false,
        phase: idx * 1.1,
      };
    });

    this.sparks = [];

    if (triggerEvent) {
      this.onEvent({ type: 'levelChanged', levelIndex: safeIdx });
    }
  }

  private resetMarbleToRespawn(dropIn: boolean) {
    this.px = this.respawnX;
    this.py = this.respawnY + (dropIn ? 0.9 : 0.0);
    this.pz = this.respawnZ;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.grounded = !dropIn;
    this.onIce = false;
    this.hazardCooldown = 0.45;
    this.shatterFade = dropIn ? 0.9 : 0.0;
    this.marbleRot.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }

  public startNewGame(startLevelIndex = 0) {
    this.score = 0;
    this.loadLevel(startLevelIndex, true);
    this.phase = 'levelIntro';
    this.phaseTimer = 1.15;
    this.setCallout(`Livello ${this.level.id}`, 'amber', 1.15);
    this.onEvent({ type: 'levelStart' });
  }

  public restartLevel() {
    this.loadLevel(this.levelIndex, true);
    this.phase = 'levelIntro';
    this.phaseTimer = 1.0;
    this.setCallout(`Livello ${this.level.id}`, 'amber', 1.0);
    this.onEvent({ type: 'levelStart' });
  }

  public selectTitleLevel(index: number) {
    this.loadLevel(index, true);
  }

  public togglePause() {
    if (this.phase === 'playing') {
      this.phase = 'paused';
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
    }
  }

  public queueJump() {
    if (this.phase === 'playing' && this.grounded && this.jumpCooldown <= 0) {
      this.vy = 5.4;
      this.grounded = false;
      this.jumpCooldown = 0.55;
      this.spawnSparks(this.px, this.py - MARBLE_RADIUS, this.pz, 6, [0.85, 0.92, 1.0], 2.2);
      this.onEvent({ type: 'jump' });
    }
  }

  public spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    color: [number, number, number],
    speed = 4.0
  ) {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= 16) this.sparks.shift();
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.sparks.push({
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.5 + Math.random() * 3.0,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
        size: 0.08 + Math.random() * 0.06,
        color,
      });
    }
  }

  public update(dt: number) {
    this.time += dt;
    this.flashTimer = Math.max(0, this.flashTimer - dt * 2.8);
    this.shatterFade = Math.max(0, this.shatterFade - dt * 1.9);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    this.hazardCooldown = Math.max(0, this.hazardCooldown - dt);

    if (this.callout) {
      this.callout.timer -= dt;
      if (this.callout.timer <= 0) this.callout = null;
    }

    // Update sparks even during pause/intro? Skip when paused
    if (this.phase === 'paused') return;

    this.updateSparks(dt);
    this.updateSweepers();

    if (this.phase === 'title') {
      // Gentle living attract orbit around the start marble
      const bob = Math.sin(this.time * 2.2) * 0.04;
      this.py = this.level.start.h + MARBLE_RADIUS + Math.max(0, bob);
      // Slow showcase roll
      setAxisAngleMat3(0.4, 0.9, 0.2, dt * 0.75, this.tmpRot);
      mulMat3(this.tmpRot, this.marbleRot, this.tmpMat);
      this.marbleRot.set(this.tmpMat);
      this.updateEnemies(dt, false);
      return;
    }

    if (this.phase === 'levelIntro') {
      this.phaseTimer -= dt;
      this.updateEnemies(dt, false);
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.setCallout('Via!', 'emerald', 0.85);
      }
      return;
    }

    if (this.phase === 'stageClear') {
      this.phaseTimer -= dt;
      // Gently decelerate marble onto finish pedestal
      this.vx *= Math.exp(-3.5 * dt);
      this.vz *= Math.exp(-3.5 * dt);
      this.px += this.vx * dt;
      this.pz += this.vz * dt;
      this.applyRollRotation(dt);
      if (this.phaseTimer <= 0) {
        if (this.levelIndex + 1 < LEVELS.length) {
          this.loadLevel(this.levelIndex + 1, true);
          this.phase = 'levelIntro';
          this.phaseTimer = 1.15;
          this.setCallout(`Livello ${this.level.id}`, 'amber', 1.15);
          this.onEvent({ type: 'levelStart' });
        } else {
          this.phase = 'victory';
          if (this.score > this.highScore) {
            this.highScore = this.score;
            this.saveStorage();
          }
          this.onEvent({ type: 'victory' });
        }
      }
      return;
    }

    if (this.phase !== 'playing') return;

    // Timer countdown
    this.elapsedLevelTime += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    const sec = Math.ceil(this.timeLeft);
    if (sec <= 10 && sec > 0 && sec !== this.lastTickSecond) {
      this.lastTickSecond = sec;
      this.onEvent({ type: 'tick' });
    }
    if (this.timeLeft <= 0) {
      this.phase = 'gameOver';
      if (this.score > this.highScore) {
        this.highScore = this.score;
        this.saveStorage();
      }
      this.setCallout('Tempo scaduto', 'red', 2.0);
      this.onEvent({ type: 'gameOver' });
      return;
    }

    if (this.inputJump) {
      this.queueJump();
      this.inputJump = false;
    }

    this.updateMarblePhysics(dt);
    this.updateEnemies(dt, true);
    this.updateSweeperCollisions();
    this.updateGems();
  }

  private updateSparks(dt: number) {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy -= 11.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
    }
  }

  private updateSweepers() {
    for (let i = 0; i < this.sweepers.length; i++) {
      const sw = this.sweepers[i];
      const wave = Math.sin(this.time * sw.speed + sw.phase);
      sw.x = sw.cx + sw.spanX * wave;
      sw.z = sw.cz + sw.spanZ * wave;
    }
  }

  private updateSweeperCollisions() {
    for (let i = 0; i < this.sweepers.length; i++) {
      const sw = this.sweepers[i];
      if (this.py - MARBLE_RADIUS > sw.y + sw.height + 0.1) continue;
      if (this.py + MARBLE_RADIUS < sw.y) continue;

      const closestX = Math.max(sw.x - sw.halfWidth, Math.min(sw.x + sw.halfWidth, this.px));
      const closestZ = Math.max(sw.z - sw.halfDepth, Math.min(sw.z + sw.halfDepth, this.pz));
      const dx = this.px - closestX;
      const dz = this.pz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < MARBLE_RADIUS * MARBLE_RADIUS) {
        const dist = Math.max(0.001, Math.sqrt(distSq));
        let nx = dx / dist;
        let nz = dz / dist;
        if (distSq < 1e-5) {
          nx = Math.sign(this.px - sw.x) || 1;
          nz = 0;
        }
        const push = MARBLE_RADIUS - dist + 0.04;
        this.px += nx * push;
        this.pz += nz * push;
        const speedWave = Math.cos(this.time * sw.speed + sw.phase) * sw.speed;
        const impX = nx * 6.8 + sw.spanX * speedWave * 0.65;
        const impZ = nz * 6.8 + sw.spanZ * speedWave * 0.65;
        this.vx = impX;
        this.vz = impZ;
        this.flashTimer = 0.8;
        this.spawnSparks(closestX, this.py, closestZ, 8, [1.0, 0.72, 0.25], 4.8);
        this.onEvent({ type: 'bumper' });
      }
    }
  }

  private updateMarblePhysics(dt: number) {
    // Sub-step twice for rock-solid wall & slope collision at high speed
    const steps = 2;
    const hdt = dt / steps;
    const gravity = 17.5;

    for (let s = 0; s < steps; s++) {
      const sample = sampleTrackHeight(this.level, this.px, this.pz);
      const tile = sample.tile;
      const tileType: TileType = tile ? tile.type : 0;

      // Determine surface friction & steering authority
      const isIce = tileType === 7;
      const isSand = tileType === 14;
      this.onIce = isIce && this.grounded;

      const accel = this.grounded
        ? isIce
          ? 12.5
          : isSand
            ? 14.0
            : 19.5
        : 8.5;

      this.vx += this.inputX * accel * hdt;
      this.vz += this.inputZ * accel * hdt;

      // Gravity downward
      this.vy -= gravity * hdt;

      // Ground damping
      if (this.grounded) {
        const damp = isIce ? 0.55 : isSand ? 3.8 : 1.75;
        this.vx *= Math.exp(-damp * hdt);
        this.vz *= Math.exp(-damp * hdt);

        // Realistic slope downhill pull from surface normal
        const nx = sample.normal[0];
        const nz = sample.normal[2];
        this.vx += nx * gravity * 0.96 * hdt;
        this.vz += nz * gravity * 0.96 * hdt;
      } else {
        this.vx *= Math.exp(-0.22 * hdt);
        this.vz *= Math.exp(-0.22 * hdt);
      }

      // Clamp maximum speed for controllable thrill
      const maxSpd = 15.5;
      const spd = Math.hypot(this.vx, this.vz);
      if (spd > maxSpd) {
        const scale = maxSpd / spd;
        this.vx *= scale;
        this.vz *= scale;
      }

      // Integrate position
      const nextX = this.px + this.vx * hdt;
      const nextZ = this.pz + this.vz * hdt;
      this.px = nextX;
      this.pz = nextZ;
      this.py += this.vy * hdt;

      // Solid raised wall & bumper collision against neighboring cells
      this.resolveWallCollisions();

      // Re-sample ground after horizontal wall pushes
      const post = sampleTrackHeight(this.level, this.px, this.pz);
      const validGround = isSolidTile(post.tile);
      if (validGround && post.tile) {
        const surfY = post.h + MARBLE_RADIUS;
        if (this.py <= surfY + 0.08 && this.py >= surfY - 0.65 && this.vy <= 2.2) {
          if (!this.grounded && this.vy < -3.5) {
            this.onEvent({ type: 'clack', intensity: Math.min(1, -this.vy / 10) });
          }
          this.py = surfY;
          this.vy = 0;
          this.grounded = true;
          this.handleTileEffect(post.tile.type, post.tile.aux, hdt);
        } else if (this.py > surfY + 0.08) {
          this.grounded = false;
        }
      } else {
        this.grounded = false;
      }

      // Abyss fall detection
      if (this.py < this.level.theme.waterLevel - 0.5) {
        this.handleHazard('fall');
        return;
      }
    }

    this.applyRollRotation(dt);
  }

  private resolveWallCollisions() {
    const cgx = Math.floor(this.px);
    const cgz = Math.floor(this.pz);

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = cgx + dx;
        const gz = cgz + dz;
        if (gx < 0 || gx >= this.level.width || gz < 0 || gz >= this.level.depth) {
          continue;
        }
        const t = this.level.tiles[gz * this.level.width + gx];
        if (!t || (t.type !== 11 && t.type !== 12)) continue;
        const topY = t.h + t.rise;
        if (this.py - MARBLE_RADIUS >= topY - 0.04) continue;

        const minX = gx;
        const maxX = gx + 1;
        const minZ = gz;
        const maxZ = gz + 1;

        const cx = Math.max(minX, Math.min(maxX, this.px));
        const cz = Math.max(minZ, Math.min(maxZ, this.pz));
        const offX = this.px - cx;
        const offZ = this.pz - cz;
        const dSq = offX * offX + offZ * offZ;

        if (dSq < MARBLE_RADIUS * MARBLE_RADIUS) {
          const dist = Math.sqrt(dSq);
          let nx = 0;
          let nz = 0;
          if (dist > 1e-5) {
            nx = offX / dist;
            nz = offZ / dist;
          } else {
            // fallback push out along shallowest axis
            nx = this.px < gx + 0.5 ? -1 : 1;
          }
          const pen = MARBLE_RADIUS - dist;
          this.px += nx * pen;
          this.pz += nz * pen;

          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) {
            const isBumper = t.type === 12;
            const bounce = isBumper ? 1.35 : 0.62;
            this.vx -= (1 + bounce) * vn * nx;
            this.vz -= (1 + bounce) * vn * nz;
            if (isBumper) {
              this.vx += nx * 4.5;
              this.vz += nz * 4.5;
              this.flashTimer = 0.7;
              this.spawnSparks(cx, this.py, cz, 8, [1.0, 0.45, 0.92], 4.5);
              this.onEvent({ type: 'bumper' });
            } else {
              this.onEvent({ type: 'clack', intensity: Math.min(1, -vn / 8) });
            }
          }
        }
      }
    }
  }

  private handleTileEffect(type: TileType, aux: number, hdt: number) {
    if (type === 6) {
      // Boost pad! aux: 0=-Z, 1=+Z, 2=-X, 3=+X
      let bx = 0;
      let bz = -1;
      if (aux === 1) {
        bx = 0;
        bz = 1;
      } else if (aux === 2) {
        bx = -1;
        bz = 0;
      } else if (aux === 3) {
        bx = 1;
        bz = 0;
      }
      this.vx += bx * 36.0 * hdt;
      this.vz += bz * 36.0 * hdt;
      if (this.boostCooldown <= 0) {
        this.boostCooldown = 0.45;
        this.flashTimer = 0.55;
        this.spawnSparks(this.px, this.py - MARBLE_RADIUS, this.pz, 7, [0.25, 0.92, 1.0], 3.5);
        this.onEvent({ type: 'boost' });
      }
    } else if (type === 8) {
      // Acid pool hazard!
      if (this.hazardCooldown <= 0) {
        this.handleHazard('acid');
      }
    } else if (type === 13) {
      // Checkpoint
      const gx = Math.floor(this.px);
      const gz = Math.floor(this.pz);
      const key = `${gx}_${gz}`;
      if (this.activeCheckpointKey !== key) {
        this.activeCheckpointKey = key;
        const s = sampleTrackHeight(this.level, gx + 0.5, gz + 0.5);
        this.respawnX = gx + 0.5;
        this.respawnY = s.h + MARBLE_RADIUS;
        this.respawnZ = gz + 0.5;
        this.score += 150;
        this.flashTimer = 0.6;
        this.setCallout('Checkpoint', 'cyan', 1.0);
        this.spawnSparks(this.px, this.py, this.pz, 10, [0.25, 0.96, 1.0], 3.6);
        this.onEvent({ type: 'checkpoint' });
      }
    } else if (type === 10) {
      // FINISH GOAL!
      const bonus = Math.round(this.timeLeft * 50);
      this.score += 1000 + bonus;
      if (this.score > this.highScore) this.highScore = this.score;

      const prevBest = this.bestTimes[this.level.id];
      const runTime = Number(this.elapsedLevelTime.toFixed(1));
      if (prevBest === undefined || runTime < prevBest) {
        this.bestTimes[this.level.id] = runTime;
      }
      this.saveStorage();

      this.phase = 'stageClear';
      this.phaseTimer = 2.15;
      this.setCallout(
        this.levelIndex + 1 === LEVELS.length ? 'Traguardo finale!' : 'Livello completato',
        'amber',
        2.1
      );
      this.spawnSparks(this.px, this.py + 0.2, this.pz, 16, [1.0, 0.82, 0.24], 5.6);
      this.onEvent({ type: 'stageClear' });
    }
  }

  private handleHazard(kind: 'fall' | 'acid') {
    this.timeLeft = Math.max(0.5, this.timeLeft - (kind === 'acid' ? 2.5 : 2.0));
    this.flashTimer = 1.0;
    if (kind === 'acid') {
      this.spawnSparks(this.px, this.py, this.pz, 12, [0.18, 1.0, 0.36], 4.0);
      this.setCallout('Acido! -2.5s', 'emerald', 1.0);
      this.onEvent({ type: 'acid' });
    } else {
      this.setCallout('Caduta! -2s', 'red', 1.0);
      this.onEvent({ type: 'fall' });
    }
    this.resetMarbleToRespawn(true);
  }

  private updateEnemies(dt: number, collidePlayer: boolean) {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      e.hitCooldown = Math.max(0, e.hitCooldown - dt);

      if (e.kind === 'blackie' && collidePlayer && Math.hypot(this.px - e.x, this.pz - e.z) < 5.2) {
        // Aggressive obsidian marble chases the player near its deck!
        const dx = this.px - e.x;
        const dz = this.pz - e.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const tx = e.x + (dx / len) * e.speed * dt;
        const tz = e.z + (dz / len) * e.speed * dt;
        const s = sampleTrackHeight(this.level, tx, tz);
        if (isSolidTile(s.tile) && s.tile?.type !== 8 && Math.abs(s.h - (e.y - e.radius)) < 0.8) {
          e.vx = (dx / len) * e.speed;
          e.vz = (dz / len) * e.speed;
          e.x = tx;
          e.z = tz;
          e.y = s.h + e.radius;
        }
      } else {
        // Patrol between A and B
        const tx = e.dir > 0 ? e.patrolBx : e.patrolAx;
        const tz = e.dir > 0 ? e.patrolBz : e.patrolAz;
        const dx = tx - e.x;
        const dz = tz - e.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.12) {
          e.dir *= -1;
        } else {
          e.vx = (dx / dist) * e.speed;
          e.vz = (dz / dist) * e.speed;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          const s = sampleTrackHeight(this.level, e.x, e.z);
          if (s.h > -50) e.y = s.h + e.radius;
        }
      }

      if (collidePlayer) {
        const dx = this.px - e.x;
        const dy = this.py - e.y;
        const dz = this.pz - e.z;
        const minDist = MARBLE_RADIUS + e.radius;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < minDist * minDist) {
          const dist = Math.max(0.001, Math.sqrt(dSq));
          const nx = dx / dist;
          const nz = dz / dist;
          const push = minDist - dist;
          this.px += nx * push;
          this.pz += nz * push;
          const knock = e.kind === 'blackie' ? 7.8 : 6.0;
          this.vx += nx * knock;
          this.vz += nz * knock;
          if (e.hitCooldown <= 0) {
            e.hitCooldown = 0.28;
            this.flashTimer = 0.65;
            this.spawnSparks(
              (this.px + e.x) * 0.5,
              this.py,
              (this.pz + e.z) * 0.5,
              8,
              e.kind === 'blackie' ? [1.0, 0.32, 0.25] : [0.85, 0.92, 1.0],
              4.2
            );
            this.onEvent({ type: 'clack', intensity: 1.0 });
          }
        }
      }
    }
  }

  private updateGems() {
    for (let i = 0; i < this.gems.length; i++) {
      const g = this.gems[i];
      if (g.collected) continue;
      const d = Math.hypot(this.px - g.x, this.py - g.y, this.pz - g.z);
      if (d < MARBLE_RADIUS + 0.42) {
        g.collected = true;
        this.score += 250;
        this.timeLeft = Math.min(99, this.timeLeft + 2.0);
        this.spawnSparks(g.x, g.y, g.z, 10, g.color, 4.4);
        this.setCallout('+250 · +2s', 'amber', 0.8);
        this.onEvent({ type: 'gem' });
      }
    }
  }

  private applyRollRotation(dt: number) {
    const spd = Math.hypot(this.vx, this.vz);
    if (spd < 0.005) return;
    // Axis perpendicular to velocity on XZ plane: (vz, 0, -vx) normalized
    const ax = this.vz / spd;
    const az = -this.vx / spd;
    const angle = (spd * dt) / MARBLE_RADIUS;
    setAxisAngleMat3(ax, 0, az, angle, this.tmpRot);
    mulMat3(this.tmpRot, this.marbleRot, this.tmpMat);
    this.marbleRot.set(this.tmpMat);
  }

  public getSnapshot(): MarbleSnapshot {
    const gemsCollected = this.gems.filter((g) => g.collected).length;
    const startZ = this.level.start.z;
    const finZ = this.level.finish.z;
    const progress = Math.max(
      0,
      Math.min(100, Math.round(((startZ - this.pz) / Math.max(1, startZ - finZ)) * 100))
    );

    return {
      phase: this.phase,
      levelIndex: this.levelIndex,
      levelId: this.level.id,
      totalLevels: LEVELS.length,
      levelName: this.level.name,
      levelSubtitle: this.level.subtitle,
      timeLeft: Math.ceil(this.timeLeft),
      score: this.score,
      highScore: this.highScore,
      gemsCollected,
      gemsTotal: this.gems.length,
      speed: Math.round(Math.hypot(this.vx, this.vz) * 10) / 10,
      progress,
      bestTimes: { ...this.bestTimes },
      elapsedLevelTime: Math.round(this.elapsedLevelTime * 10) / 10,
      callout: this.callout
        ? { text: this.callout.text, tone: this.callout.tone }
        : null,
    };
  }
}

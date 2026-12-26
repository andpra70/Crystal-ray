import {
  CASTLE_STAGES,
  CastleStageDef,
  EnemyKind,
  GRID_SIZE,
  isWalkableTile,
  isWallTile,
  sampleCastleSurface,
  TOTAL_STAGES,
} from './levels';

export type CastlePhase =
  | 'title'
  | 'stageIntro'
  | 'playing'
  | 'paused'
  | 'stageClear'
  | 'warping'
  | 'gameOver'
  | 'victory';

export type CastleEvent =
  | { type: 'gem'; bonus: boolean }
  | { type: 'jump' }
  | { type: 'stun' }
  | { type: 'tunnel' }
  | { type: 'honey' }
  | { type: 'hatPickup' }
  | { type: 'hatEnd' }
  | { type: 'enemyDefeat' }
  | { type: 'witchSpawn' }
  | { type: 'beeBuzz' }
  | { type: 'warp'; label: string }
  | { type: 'loseLife' }
  | { type: 'stageStart' }
  | { type: 'stageClear' }
  | { type: 'victory' }
  | { type: 'gameOver' }
  | { type: 'stageChanged'; index: number };

export type DifficultyMode = 'easy' | 'classic';

export interface CastleSnapshot {
  phase: CastlePhase;
  difficulty: DifficultyMode;
  stageIndex: number;
  totalStages: number;
  world: number;
  wave: number;
  code: string;
  name: string;
  subtitle: string;
  worldName: string;
  score: number;
  highScore: number;
  lives: number;
  gemsCollected: number;
  gemsTotal: number;
  hasHat: boolean;
  hatTimeLeft: number;
  honeyTaken: boolean;
  beesActive: boolean;
  beeTimeLeft: number;
  isWitchCastle: boolean;
  victoryRank: string | null;
  callout: { text: string; tone: 'amber' | 'cyan' | 'emerald' | 'rose' } | null;
  maxUnlockedStage: number;
}

export interface ActiveEnemy {
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  alive: boolean;
  stunTimer: number;
  eatCooldown: number;
  phase: number;
  targetGx: number;
  targetGz: number;
}

export interface ActiveElevator {
  gx: number;
  gz: number;
  lowY: number;
  highY: number;
  speed: number;
  phase: number;
  y: number;
}

export interface ActivePickup {
  kind: 'hat' | 'honey';
  x: number;
  y: number;
  z: number;
  active: boolean;
  timer: number;
  bouncePhase: number;
  vx: number;
  vz: number;
}

export interface CastleSpark {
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

const HIGH_SCORE_KEY = 'crystal_castles_rt_high_score_v1';
const UNLOCKED_STAGE_KEY = 'crystal_castles_rt_unlocked_v1';

export const BEAR_RADIUS = 0.34;
export const BEAR_MAX_STEP = 0.85;

export class CrystalCastlesGame {
  public phase: CastlePhase = 'title';
  public difficulty: DifficultyMode = 'easy';
  public stageIndex = 0;
  public stage: CastleStageDef = CASTLE_STAGES[0];
  public time = 0;
  public stageTime = 0;

  public score = 0;
  public highScore = 0;
  public lives = 5;
  public extraLifeThreshold = 10000;
  public maxUnlockedStage = 0;

  // Bentley Bear state
  public bx = 8.5;
  public by = 1.0;
  public bz = 13.5;
  public bvx = 0;
  public bvy = 0;
  public bvz = 0;
  public bearYaw = -Math.PI * 0.75; // facing back-left into the castle
  public bearWalkPhase = 0;
  public bearJumpStretch = 0;
  public grounded = true;
  public ridingElevatorIndex = -1;
  public tunnelCooldown = 0;
  public invulnRespawn = 0;
  public hatTimer = 0;
  public lastGemComboBonus = 0;
  public gemsDirty = true;

  // Gems bitmask aligned with stage.gems array
  public gemCollected = new Uint8Array(256);
  public gemsRemaining = 0;

  // Dynamic entities
  public enemies: ActiveEnemy[] = [];
  public elevators: ActiveElevator[] = [];
  public hat: ActivePickup | null = null;
  public honey: ActivePickup | null = null;
  public honeyTaken = false;
  public beesSpawned = false;
  public beeCountdown = 45;
  public sparks: CastleSpark[] = [];

  // Camera-basis input (right, forward projected onto XZ)
  public inputX = 0;
  public inputZ = 0;
  public inputJump = false;

  private phaseTimer = 0;
  private warpTargetIndex = 0;
  private callout: {
    text: string;
    tone: 'amber' | 'cyan' | 'emerald' | 'rose';
    timer: number;
  } | null = null;

  private onEvent: (ev: CastleEvent) => void;

  constructor(onEvent: (ev: CastleEvent) => void) {
    this.onEvent = onEvent;
    this.loadStorage();
    this.loadStage(0, false);
  }

  private loadStorage() {
    try {
      const hs = localStorage.getItem(HIGH_SCORE_KEY);
      if (hs) this.highScore = Math.max(0, parseInt(hs, 10) || 0);
      const un = localStorage.getItem(UNLOCKED_STAGE_KEY);
      if (un) this.maxUnlockedStage = Math.max(0, Math.min(TOTAL_STAGES - 1, parseInt(un, 10) || 0));
    } catch {}
  }

  private saveStorage() {
    try {
      localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
      localStorage.setItem(UNLOCKED_STAGE_KEY, String(this.maxUnlockedStage));
    } catch {}
  }

  public setDifficulty(mode: DifficultyMode) {
    this.difficulty = mode;
    if (this.phase === 'title') {
      this.lives = mode === 'easy' ? 5 : 3;
    }
  }

  private addScore(points: number) {
    this.score += points;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.saveStorage();
    }
    const step = this.difficulty === 'easy' ? 10000 : 20000;
    const maxLives = this.difficulty === 'easy' ? 6 : 5;
    if (this.score >= this.extraLifeThreshold && this.lives < maxLives) {
      this.lives++;
      this.extraLifeThreshold += step;
      this.setCallout('Vita extra!', 'emerald', 1.4);
    }
  }

  private setCallout(
    text: string,
    tone: 'amber' | 'cyan' | 'emerald' | 'rose',
    duration = 1.4
  ) {
    this.callout = { text, tone, timer: duration };
  }

  public loadStage(index: number, triggerEvent = true) {
    const safe = Math.max(0, Math.min(TOTAL_STAGES - 1, index));
    const easy = this.difficulty === 'easy';
    this.stageIndex = safe;
    this.stage = CASTLE_STAGES[safe];
    this.stageTime = 0;
    this.beeCountdown = easy ? Math.round(this.stage.beeTime * 2.2) : this.stage.beeTime;
    this.beesSpawned = false;
    this.honeyTaken = false;
    this.hatTimer = 0;
    this.tunnelCooldown = 0;
    this.invulnRespawn = easy ? 2.6 : 1.2;

    if (safe > this.maxUnlockedStage) {
      this.maxUnlockedStage = safe;
      this.saveStorage();
    }

    // Reset gems
    this.gemCollected = new Uint8Array(this.stage.gems.length);
    this.gemsRemaining = this.stage.gems.length;
    this.gemsDirty = true;

    // Elevators
    this.elevators = this.stage.elevators.map((el) => ({
      ...el,
      speed: easy ? el.speed * 0.72 : el.speed,
      y: el.lowY + (el.highY - el.lowY) * 0.5,
    }));

    // Spawn Bentley
    this.resetBentley();

    // Enemies (much slower & friendlier in Easy mode!)
    const enemySpeedMul = easy ? 0.48 : 1.0;
    this.enemies = this.stage.enemies.map((sp, i) => {
      const s = sampleCastleSurface(this.stage, sp.x, sp.z);
      const baseY = isWalkableTile(s.tile) ? s.y : 1.0;
      return {
        kind: sp.kind,
        x: sp.x,
        y: baseY,
        z: sp.z,
        vx: 0,
        vz: 0,
        yaw: 0,
        speed: sp.speed * enemySpeedMul,
        alive: true,
        stunTimer: 0,
        eatCooldown: 2.0,
        phase: i * 1.7,
        targetGx: Math.floor(sp.x),
        targetGz: Math.floor(sp.z),
      };
    });

    // Magic Hat pickup
    if (this.stage.hatSpawn) {
      const hx = this.stage.hatSpawn.gx + 0.5;
      const hz = this.stage.hatSpawn.gz + 0.5;
      const s = sampleCastleSurface(this.stage, hx, hz);
      this.hat = {
        kind: 'hat',
        x: hx,
        y: isWalkableTile(s.tile) ? s.y : 1.0,
        z: hz,
        active: true,
        timer: 0,
        bouncePhase: 0,
        vx: 0.7,
        vz: 0.55,
      };
    } else {
      this.hat = null;
    }

    // Honey Pot pickup
    if (this.stage.honeySpawn) {
      const hx = this.stage.honeySpawn.gx + 0.5;
      const hz = this.stage.honeySpawn.gz + 0.5;
      const s = sampleCastleSurface(this.stage, hx, hz);
      this.honey = {
        kind: 'honey',
        x: hx,
        y: isWalkableTile(s.tile) ? s.y : 1.0,
        z: hz,
        active: true,
        timer: 0,
        bouncePhase: 1.2,
        vx: 0,
        vz: 0,
      };
    } else {
      this.honey = null;
    }

    this.sparks = [];

    if (triggerEvent) {
      this.onEvent({ type: 'stageChanged', index: safe });
    }
  }

  private resetBentley() {
    this.bx = this.stage.spawn.gx + 0.5;
    this.bz = this.stage.spawn.gz + 0.5;
    const s = sampleCastleSurface(this.stage, this.bx, this.bz);
    this.by = isWalkableTile(s.tile) ? s.y : 1.0;
    this.bvx = 0;
    this.bvy = 0;
    this.bvz = 0;
    this.grounded = true;
    this.ridingElevatorIndex = -1;
    this.bearJumpStretch = 0;
    this.invulnRespawn = this.difficulty === 'easy' ? 2.6 : 1.4;
  }

  public startGame(startStageIndex = 0) {
    const easy = this.difficulty === 'easy';
    this.score = 0;
    this.lives = easy ? 5 : 3;
    this.extraLifeThreshold = easy ? 10000 : 20000;
    this.loadStage(startStageIndex, true);
    this.phase = 'stageIntro';
    this.phaseTimer = 0.95;
    this.setCallout(`Castello ${this.stage.code}`, 'amber', 0.95);
    this.onEvent({ type: 'stageStart' });
    if (this.stage.isWitchCastle) {
      this.onEvent({ type: 'witchSpawn' });
    }
  }

  public selectTitleStage(stageIndex: number) {
    this.loadStage(stageIndex, true);
  }

  public jumpToStage(stageIndex: number) {
    this.loadStage(stageIndex, true);
    this.phase = 'stageIntro';
    this.phaseTimer = 1.05;
    this.setCallout(`Castello ${this.stage.code}`, 'amber', 1.05);
    this.onEvent({ type: 'stageStart' });
  }

  public restartStage() {
    this.loadStage(this.stageIndex, true);
    this.phase = 'stageIntro';
    this.phaseTimer = 1.0;
    this.setCallout(`Castello ${this.stage.code}`, 'amber', 1.0);
    this.onEvent({ type: 'stageStart' });
  }

  public togglePause() {
    if (this.phase === 'playing') this.phase = 'paused';
    else if (this.phase === 'paused') this.phase = 'playing';
  }

  public triggerJump() {
    if (this.phase !== 'playing') return;
    if (this.grounded) {
      this.bvy = this.difficulty === 'easy' ? 7.1 : 6.4;
      this.grounded = false;
      this.ridingElevatorIndex = -1;
      this.bearJumpStretch = 1.0;
      this.spawnSparks(this.bx, this.by + 0.1, this.bz, 6, [1.0, 0.9, 0.55], 2.0);
      this.onEvent({ type: 'jump' });

      // Check authentic Secret Warp trigger when jumping in the exact warp corner!
      if (this.stage.warp) {
        const w = this.stage.warp;
        const dist = Math.hypot(this.bx - (w.gx + 0.5), this.bz - (w.gz + 0.5));
        const hatOk = !w.requiresHat || this.hatTimer > 0 || this.difficulty === 'easy';
        if (dist < 1.25 && hatOk) {
          this.phase = 'warping';
          this.phaseTimer = 1.45;
          this.warpTargetIndex = w.targetStageIndex;
          this.addScore(70000);
          this.setCallout(`${w.label} +70.000`, 'cyan', 1.8);
          this.spawnSparks(this.bx, this.by + 0.4, this.bz, 16, [0.35, 0.95, 1.0], 5.0);
          this.onEvent({ type: 'warp', label: w.label });
        }
      }
    }
  }

  public spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    color: [number, number, number],
    speed = 3.5
  ) {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= 16) this.sparks.shift();
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const spd = speed * (0.45 + Math.random() * 0.7);
      this.sparks.push({
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + Math.random() * 3.0,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
        size: 0.08 + Math.random() * 0.05,
        color,
      });
    }
  }

  public update(dt: number) {
    this.time += dt;
    if (this.callout) {
      this.callout.timer -= dt;
      if (this.callout.timer <= 0) this.callout = null;
    }

    if (this.phase === 'paused') return;

    this.updateSparks(dt);
    this.updateElevators();

    if (this.phase === 'title') {
      // Gentle living castle preview: Bentley walks around turning happily on the terrace!
      const t = this.time;
      this.bearWalkPhase += dt * 4.5;
      this.bearYaw = Math.sin(t * 0.55) * 0.9 - Math.PI * 0.72;
      const cx = this.stage.spawn.gx + 0.5 + Math.sin(t * 0.55) * 0.65;
      const cz = this.stage.spawn.gz + 0.5 + Math.cos(t * 0.55) * 0.35;
      const s = sampleCastleSurface(this.stage, cx, cz);
      if (isWalkableTile(s.tile)) {
        this.bx = cx;
        this.bz = cz;
        this.by = s.y;
      }
      this.updateEnemies(dt, false);
      return;
    }

    if (this.phase === 'stageIntro') {
      this.phaseTimer -= dt;
      this.invulnRespawn = Math.max(0, this.invulnRespawn - dt);
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.setCallout('Via!', 'emerald', 0.8);
      }
      return;
    }

    if (this.phase === 'warping') {
      this.phaseTimer -= dt;
      this.by += dt * 3.8;
      this.bearYaw += dt * 11.0;
      if (this.phaseTimer <= 0) {
        this.loadStage(this.warpTargetIndex, true);
        this.phase = 'stageIntro';
        this.phaseTimer = 1.15;
        this.setCallout(`Castello ${this.stage.code}`, 'cyan', 1.15);
        this.onEvent({ type: 'stageStart' });
      }
      return;
    }

    if (this.phase === 'stageClear') {
      this.phaseTimer -= dt;
      this.bearYaw += dt * 5.0;
      if (this.phaseTimer <= 0) {
        if (this.stageIndex + 1 < TOTAL_STAGES) {
          this.loadStage(this.stageIndex + 1, true);
          this.phase = 'stageIntro';
          this.phaseTimer = 1.1;
          this.setCallout(`Castello ${this.stage.code}`, 'amber', 1.1);
          this.onEvent({ type: 'stageStart' });
          if (this.stage.isWitchCastle) this.onEvent({ type: 'witchSpawn' });
        } else {
          this.phase = 'victory';
          this.onEvent({ type: 'victory' });
        }
      }
      return;
    }

    if (this.phase !== 'playing') return;

    this.stageTime += dt;
    this.tunnelCooldown = Math.max(0, this.tunnelCooldown - dt);
    this.invulnRespawn = Math.max(0, this.invulnRespawn - dt);
    this.bearJumpStretch = Math.max(0, this.bearJumpStretch - dt * 3.2);

    if (this.hatTimer > 0) {
      this.hatTimer -= dt;
      if (this.hatTimer <= 0) {
        this.hatTimer = 0;
        this.onEvent({ type: 'hatEnd' });
      }
    }

    // Authentic Killer Bee Swarm timer!
    if (!this.beesSpawned) {
      this.beeCountdown -= dt;
      if (this.beeCountdown <= 0) {
        this.spawnBees();
      }
    }

    if (this.inputJump) {
      this.triggerJump();
      this.inputJump = false;
    }

    this.updateBentley(dt);
    this.updatePickups(dt);
    this.updateEnemies(dt, true);
    this.checkGemCollection();
    this.checkTunnels();
  }

  private spawnBees() {
    if (this.beesSpawned) return;
    this.beesSpawned = true;
    this.setCallout('Sciame d’Api!', 'amber', 1.5);
    this.onEvent({ type: 'beeBuzz' });
    this.enemies.push({
      kind: 'bees',
      x: 1.8,
      y: 3.4,
      z: 1.8,
      vx: 0,
      vz: 0,
      yaw: 0,
      speed: 2.35 + this.stage.world * 0.14,
      alive: true,
      stunTimer: 0,
      eatCooldown: 99,
      phase: 0,
      targetGx: this.stage.spawn.gx,
      targetGz: this.stage.spawn.gz,
    });
  }

  private updateSparks(dt: number) {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy -= 10.0 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
    }
  }

  private updateElevators() {
    for (let i = 0; i < this.elevators.length; i++) {
      const el = this.elevators[i];
      const wave = 0.5 + 0.5 * Math.sin(this.time * el.speed + el.phase);
      el.y = el.lowY + (el.highY - el.lowY) * wave;
    }
  }

  private getFloorHeightAt(wx: number, wz: number, curY: number): { y: number; walkable: boolean; elevIdx: number } {
    const gx = Math.floor(wx);
    const gz = Math.floor(wz);

    // Check elevators first
    for (let i = 0; i < this.elevators.length; i++) {
      const el = this.elevators[i];
      if (gx === el.gx && gz === el.gz) {
        return { y: el.y, walkable: true, elevIdx: i };
      }
    }

    const s = sampleCastleSurface(this.stage, wx, wz);
    if (!isWalkableTile(s.tile)) {
      return { y: curY, walkable: false, elevIdx: -1 };
    }
    return { y: s.y, walkable: true, elevIdx: -1 };
  }

  private updateBentley(dt: number) {
    const easy = this.difficulty === 'easy';
    // Fluid trackball-inspired steering velocity (snappy & joyful!)
    const maxSpd = this.hatTimer > 0 ? 6.6 : easy ? 5.6 : 5.0;
    const accel = this.grounded ? 34.0 : 20.0;
    const friction = this.grounded ? 11.0 : 2.8;

    const inputMag = Math.hypot(this.inputX, this.inputZ);
    if (inputMag > 0.04) {
      this.bvx += this.inputX * accel * dt;
      this.bvz += this.inputZ * accel * dt;
      // Smoothly turn Bentley Bear to face his exact movement direction!
      const targetYaw = Math.atan2(this.inputX, this.inputZ);
      let diff = targetYaw - this.bearYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.bearYaw += diff * Math.min(1, dt * 15.0);
    }

    this.bvx *= Math.exp(-friction * dt);
    this.bvz *= Math.exp(-friction * dt);

    const spd = Math.hypot(this.bvx, this.bvz);
    if (spd > maxSpd) {
      this.bvx = (this.bvx / spd) * maxSpd;
      this.bvz = (this.bvz / spd) * maxSpd;
    }

    if (this.grounded) {
      this.bearWalkPhase += spd * dt * 2.9;
    }

    // Attempt X then Z movement with smooth corner sliding
    const nextX = this.bx + this.bvx * dt;
    if (this.canStepTo(nextX, this.bz, this.by)) {
      this.bx = nextX;
    } else {
      this.bvx *= 0.15;
    }

    const nextZ = this.bz + this.bvz * dt;
    if (this.canStepTo(this.bx, nextZ, this.by)) {
      this.bz = nextZ;
    } else {
      this.bvz *= 0.15;
    }

    // Vertical gravity & landing
    this.bvy -= 17.5 * dt;
    this.by += this.bvy * dt;

    const floor = this.getFloorHeightAt(this.bx, this.bz, this.by);
    if (floor.walkable) {
      if (this.by <= floor.y + 0.06 && this.bvy <= 1.2) {
        this.by = floor.y;
        this.bvy = 0;
        this.grounded = true;
        this.ridingElevatorIndex = floor.elevIdx;
      } else if (this.by > floor.y + 0.08) {
        this.grounded = false;
        this.ridingElevatorIndex = -1;
      }
    } else if (this.by < -0.8) {
      // Rescue back onto spawn without cheap death on edge gaps
      this.resetBentley();
    }
  }

  private canStepTo(wx: number, wz: number, curY: number): boolean {
    if (wx < 1.15 || wx > GRID_SIZE - 1.15 || wz < 1.15 || wz > GRID_SIZE - 1.15) {
      return false;
    }
    const f = this.getFloorHeightAt(wx, wz, curY);
    if (!f.walkable) {
      // Can jump over moat gaps when airborne!
      return !this.grounded && this.bvy > -3.5;
    }
    // Check walls slightly around bear radius
    const offsets = [
      [BEAR_RADIUS * 0.72, 0],
      [-BEAR_RADIUS * 0.72, 0],
      [0, BEAR_RADIUS * 0.72],
      [0, -BEAR_RADIUS * 0.72],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const ox = wx + offsets[i][0];
      const oz = wz + offsets[i][1];
      const t = sampleCastleSurface(this.stage, ox, oz).tile;
      if (isWallTile(t)) {
        return false;
      }
    }
    // Step up tolerance (allow smooth ramp climbing & hopping up edges when jumping!)
    const allowedStep = this.grounded ? BEAR_MAX_STEP : 0.95;
    if (f.y - curY > allowedStep) {
      return false;
    }
    return true;
  }

  private checkTunnels() {
    if (this.tunnelCooldown > 0) return;
    for (let i = 0; i < this.stage.tunnels.length; i++) {
      const tn = this.stage.tunnels[i];
      const dA = Math.hypot(this.bx - (tn.ax + 0.5), this.bz - (tn.az + 0.5));
      const dB = Math.hypot(this.bx - (tn.bx + 0.5), this.bz - (tn.bz + 0.5));
      if (dA < 0.52) {
        this.bx = tn.bx + 0.5;
        this.bz = tn.bz + 0.5;
        const s = sampleCastleSurface(this.stage, this.bx, this.bz);
        this.by = isWalkableTile(s.tile) ? s.y : 1.0;
        this.tunnelCooldown = 1.4;
        this.spawnSparks(this.bx, this.by + 0.35, this.bz, 10, [0.35, 0.92, 1.0], 3.2);
        this.onEvent({ type: 'tunnel' });
        return;
      }
      if (dB < 0.52) {
        this.bx = tn.ax + 0.5;
        this.bz = tn.az + 0.5;
        const s = sampleCastleSurface(this.stage, this.bx, this.bz);
        this.by = isWalkableTile(s.tile) ? s.y : 1.0;
        this.tunnelCooldown = 1.4;
        this.spawnSparks(this.bx, this.by + 0.35, this.bz, 10, [0.35, 0.92, 1.0], 3.2);
        this.onEvent({ type: 'tunnel' });
        return;
      }
    }
  }

  private checkGemCollection() {
    const easy = this.difficulty === 'easy';
    const pickupRad = easy ? 0.92 : 0.62;
    const pickupVert = easy ? 1.45 : 1.0;
    const gems = this.stage.gems;
    let pickedAny = false;
    for (let i = 0; i < gems.length; i++) {
      if (this.gemCollected[i]) continue;
      const g = gems[i];
      const gx = g.gx + 0.5;
      const gz = g.gz + 0.5;
      const dXZ = Math.hypot(this.bx - gx, this.bz - gz);
      if (dXZ < pickupRad) {
        const s = sampleCastleSurface(this.stage, gx, gz);
        if (Math.abs(this.by - s.y) < pickupVert) {
          this.gemCollected[i] = 1;
          this.gemsRemaining--;
          this.gemsDirty = true;
          pickedAny = true;
          const pts = g.bonus ? 250 : 100;
          this.addScore(pts);
          this.spawnSparks(gx, s.y + 0.42, gz, 6, this.gemColor(g.colorIndex), 3.0);
          this.onEvent({ type: 'gem', bonus: Boolean(g.bonus) });
        }
      }
    }

    if (pickedAny && this.gemsRemaining <= 0) {
      // Stage Cleared!
      const clearBonus = 1000 + this.stage.world * 500;
      this.addScore(clearBonus);
      this.phase = 'stageClear';
      this.phaseTimer = easy ? 1.5 : 2.0;
      this.setCallout(
        this.stageIndex + 1 === TOTAL_STAGES
          ? 'Castelli Completati!'
          : `Evviva! ${this.stage.code} completato`,
        'amber',
        1.8
      );
      this.spawnSparks(this.bx, this.by + 0.7, this.bz, 16, [1.0, 0.86, 0.25], 5.2);
      this.onEvent({ type: 'stageClear' });
    }
  }

  private gemColor(idx: number): [number, number, number] {
    switch (idx & 7) {
      case 0: return [1.0, 0.26, 0.42]; // Ruby
      case 1: return [0.22, 0.90, 1.0]; // Cyan Diamond
      case 2: return [0.22, 1.0, 0.54]; // Emerald
      case 3: return [1.0, 0.82, 0.20]; // Amber Gold
      case 4: return [0.84, 0.34, 1.0]; // Amethyst
      case 5: return [1.0, 0.52, 0.16]; // Topaz
      default: return [0.95, 0.96, 1.0]; // Pearl
    }
  }

  private updatePickups(dt: number) {
    const easy = this.difficulty === 'easy';
    // Magic Hat bounces gently around the castle!
    if (this.hat && this.hat.active) {
      this.hat.timer += dt;
      this.hat.bouncePhase += dt * 4.4;

      // Authentic Level 9 quirk (disabled in Easy mode so kids always get the hat!)
      if (!easy && this.stage.hatBecomesBall && this.hat.timer > 12.0) {
        this.hat.active = false;
        this.enemies.push({
          kind: 'crystalBall',
          x: this.hat.x,
          y: this.hat.y,
          z: this.hat.z,
          vx: 0,
          vz: 0,
          yaw: 0,
          speed: 3.1,
          alive: true,
          stunTimer: 0,
          eatCooldown: 2,
          phase: 0,
          targetGx: 8,
          targetGz: 8,
        });
        this.setCallout('Il cappello è diventato Sfera!', 'rose', 1.4);
      } else {
        const moveMul = easy ? 0.55 : 1.0;
        const nx = this.hat.x + this.hat.vx * moveMul * dt;
        const nz = this.hat.z + this.hat.vz * moveMul * dt;
        const s = sampleCastleSurface(this.stage, nx, nz);
        if (isWalkableTile(s.tile) && nx > 1.6 && nx < GRID_SIZE - 1.6 && nz > 1.6 && nz < GRID_SIZE - 1.6) {
          this.hat.x = nx;
          this.hat.z = nz;
          this.hat.y = s.y;
        } else {
          this.hat.vx = -this.hat.vx;
          this.hat.vz = -this.hat.vz;
        }

        const d = Math.hypot(this.bx - this.hat.x, this.bz - this.hat.z);
        if (d < (easy ? 1.05 : 0.72) && Math.abs(this.by - this.hat.y) < 1.35) {
          this.hat.active = false;
          this.hatTimer = easy ? 14.0 : 9.0;
          this.addScore(1500);
          this.setCallout('Cappello Magico!', 'cyan', 1.4);
          this.spawnSparks(this.hat.x, this.hat.y + 0.5, this.hat.z, 12, [0.55, 0.72, 1.0], 4.2);
          this.onEvent({ type: 'hatPickup' });
        }
      }
    }

    // Honey Pot (1,000 pts bonus + delays bees!)
    if (this.honey && this.honey.active) {
      this.honey.bouncePhase += dt * 3.0;
      const d = Math.hypot(this.bx - this.honey.x, this.bz - this.honey.z);
      if (d < (easy ? 1.05 : 0.70) && Math.abs(this.by - this.honey.y) < 1.25) {
        this.honey.active = false;
        this.honeyTaken = true;
        this.beeCountdown = Math.max(this.beeCountdown, easy ? 45 : 22);
        this.addScore(1000);
        this.setCallout('Miele! +1.000', 'amber', 1.2);
        this.spawnSparks(this.honey.x, this.honey.y + 0.45, this.honey.z, 10, [1.0, 0.78, 0.18], 3.8);
        this.onEvent({ type: 'honey' });
      }
    }
  }

  private updateEnemies(dt: number, collidePlayer: boolean) {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      e.phase += dt * 4.0;
      e.eatCooldown = Math.max(0, e.eatCooldown - dt);

      if (e.stunTimer > 0) {
        e.stunTimer -= dt;
        continue;
      }

      // Compute steering vector based on authentic arcade AI
      let tx = this.bx;
      let tz = this.bz;

      if (e.kind === 'gemEater') {
        // Actively seeks the nearest uncollected gem!
        let bestD = 999;
        for (let gi = 0; gi < this.stage.gems.length; gi++) {
          if (this.gemCollected[gi]) continue;
          const gm = this.stage.gems[gi];
          const d = Math.hypot(gm.gx + 0.5 - e.x, gm.gz + 0.5 - e.z);
          if (d < bestD) {
            bestD = d;
            tx = gm.gx + 0.5;
            tz = gm.gz + 0.5;
          }
        }
      } else if (e.kind === 'crystalBall') {
        // Smooth predictive chase!
        tx = this.bx + this.bvx * 0.25;
        tz = this.bz + this.bvz * 0.25;
      } else if (e.kind === 'nastyTree') {
        // Relentless tree stalker
        tx = this.bx;
        tz = this.bz;
      } else if (e.kind === 'skeleton') {
        // Patrol/weave ambush
        tx = this.bx + Math.sin(this.time * 1.4 + i) * 1.6;
        tz = this.bz + Math.cos(this.time * 1.1 + i) * 1.6;
      } else if (e.kind === 'witch') {
        // Berthilda glides freely over walls/gaps chasing Bentley!
        tx = this.bx + Math.sin(this.time * 0.9) * 1.2;
        tz = this.bz + Math.cos(this.time * 0.9) * 1.2;
      } else if (e.kind === 'bees') {
        // Relentless buzzing swarm flying directly toward Bentley!
        tx = this.bx;
        tz = this.bz;
        if (collidePlayer) this.onEvent({ type: 'beeBuzz' });
      }

      const dx = tx - e.x;
      const dz = tz - e.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      const nx = e.x + (dx / len) * e.speed * dt;
      const nz = e.z + (dz / len) * e.speed * dt;

      if (e.kind === 'witch' || e.kind === 'bees') {
        // Flying enemies ignore floor gaps
        e.x = Math.max(1.5, Math.min(GRID_SIZE - 1.5, nx));
        e.z = Math.max(1.5, Math.min(GRID_SIZE - 1.5, nz));
        const s = sampleCastleSurface(this.stage, e.x, e.z);
        const ground = isWalkableTile(s.tile) ? s.y : 1.5;
        e.y = ground + (e.kind === 'witch' ? 0.55 + Math.sin(this.time * 3.0) * 0.2 : 0.8 + Math.sin(this.time * 7.0) * 0.2);
        e.yaw = Math.atan2(dx, dz);
      } else {
        const s = sampleCastleSurface(this.stage, nx, nz);
        if (isWalkableTile(s.tile) && nx > 1.3 && nx < GRID_SIZE - 1.3 && nz > 1.3 && nz < GRID_SIZE - 1.3) {
          e.x = nx;
          e.z = nz;
          e.y = s.y;
          e.yaw = Math.atan2(dx, dz);
        } else {
          // Gentle slide along wall axis
          const sx = sampleCastleSurface(this.stage, nx, e.z);
          if (isWalkableTile(sx.tile)) {
            e.x = nx;
            e.y = sx.y;
          } else {
            const sz = sampleCastleSurface(this.stage, e.x, nz);
            if (isWalkableTile(sz.tile)) {
              e.z = nz;
              e.y = sz.y;
            }
          }
        }
      }

      if (!collidePlayer) continue;

      const easy = this.difficulty === 'easy';
      const dPlayer = Math.hypot(this.bx - e.x, this.bz - e.z);
      const dyPlayer = this.by - e.y;

      // Fun kid-friendly JUMP-STOMP attack!
      // In Easy mode, jumping over ANY enemy bounces Bentley up & stuns them!
      // In Classic mode, only Nasty Trees can be stunned by jumping over them.
      if (
        !this.grounded &&
        dyPlayer > 0.25 &&
        dyPlayer < 1.85 &&
        dPlayer < (easy ? 0.88 : 0.72) &&
        (easy || e.kind === 'nastyTree')
      ) {
        e.stunTimer = easy ? 6.0 : 4.2;
        if (easy) {
          this.bvy = 5.4; // cheerful Mario-style bounce!
        }
        this.addScore(500);
        this.spawnSparks(e.x, e.y + 0.7, e.z, 10, [0.45, 1.0, 0.55], 3.6);
        this.setCallout(
          e.kind === 'nastyTree' ? 'Albero stordito! +500' : 'Boing! +500',
          'emerald',
          0.95
        );
        this.onEvent({ type: 'stun' });
        continue;
      }

      // Collision check with Bentley (forgiving smaller hitbox in Easy mode!)
      const hitRad = easy ? 0.46 : 0.56;
      if (dPlayer < hitRad && Math.abs(dyPlayer) < 0.65) {
        if (this.hatTimer > 0) {
          // Invincible with Magic Hat: defeat enemy for huge arcade bonus!
          e.alive = false;
          const pts = e.kind === 'witch' ? 5000 : 1000;
          this.addScore(pts);
          this.spawnSparks(e.x, e.y + 0.5, e.z, 14, [1.0, 0.85, 0.3], 4.8);
          this.setCallout(`+${pts.toLocaleString('it-IT')}`, 'amber', 1.0);
          this.onEvent({ type: 'enemyDefeat' });
        } else if (this.invulnRespawn <= 0) {
          this.loseLife(e.x, e.z);
          return;
        }
      }
    }
  }

  private loseLife(fromX?: number, fromZ?: number) {
    const easy = this.difficulty === 'easy';
    this.lives--;
    this.hatTimer = 0;
    this.spawnSparks(this.bx, this.by + 0.4, this.bz, 14, [1.0, 0.38, 0.38], 4.5);
    this.onEvent({ type: 'loseLife' });

    if (this.lives <= 0) {
      this.phase = 'gameOver';
      if (this.score > this.highScore) {
        this.highScore = this.score;
        this.saveStorage();
      }
      this.setCallout('Game Over', 'rose', 2.4);
      this.onEvent({ type: 'gameOver' });
      return;
    }

    this.setCallout(`Cuori rimasti: ${this.lives}`, 'rose', 1.2);
    if (easy) {
      // Friendly bonk shield: keep Bentley right where he is, bounce slightly away & freeze nearby enemies!
      if (fromX !== undefined && fromZ !== undefined) {
        const dx = this.bx - fromX;
        const dz = this.bz - fromZ;
        const len = Math.max(0.05, Math.hypot(dx, dz));
        this.bvx = (dx / len) * 4.5;
        this.bvz = (dz / len) * 4.5;
      }
      this.bvy = 3.2;
      this.invulnRespawn = 3.2;
      for (const e of this.enemies) {
        if (e.alive && Math.hypot(e.x - this.bx, e.z - this.bz) < 4.5) {
          e.stunTimer = 4.2;
        }
      }
    } else {
      this.resetBentley();
      for (const e of this.enemies) {
        if (e.alive && Math.hypot(e.x - this.bx, e.z - this.bz) < 3.0) {
          e.stunTimer = 2.0;
        }
      }
    }
  }

  public getSnapshot(): CastleSnapshot {
    let victoryRank: string | null = null;
    if (this.phase === 'victory') {
      if (this.lives >= 4) victoryRank = 'Mago dei Cristalli';
      else if (this.lives >= 2) victoryRank = 'Esperto di Atari';
      else victoryRank = 'Ottimo risultato';
    }
    return {
      phase: this.phase,
      difficulty: this.difficulty,
      stageIndex: this.stageIndex,
      totalStages: TOTAL_STAGES,
      world: this.stage.world,
      wave: this.stage.wave,
      code: this.stage.code,
      name: this.stage.name,
      subtitle: this.stage.subtitle,
      worldName: this.stage.theme.name,
      score: this.score,
      highScore: this.highScore,
      lives: this.lives,
      gemsCollected: this.stage.gems.length - this.gemsRemaining,
      gemsTotal: this.stage.gems.length,
      hasHat: this.hatTimer > 0,
      hatTimeLeft: Math.ceil(this.hatTimer),
      honeyTaken: this.honeyTaken,
      beesActive: this.beesSpawned,
      beeTimeLeft: Math.max(0, Math.ceil(this.beeCountdown)),
      isWitchCastle: this.stage.isWitchCastle,
      victoryRank,
      callout: this.callout
        ? { text: this.callout.text, tone: this.callout.tone }
        : null,
      maxUnlockedStage: this.maxUnlockedStage,
    };
  }
}

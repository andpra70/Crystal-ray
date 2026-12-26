import {
  buildFighterPose,
  FighterAction,
  FighterPose,
  Vec3,
  WeaponKind,
} from './poses';

export type GamePhase =
  | 'title'
  | 'roundIntro'
  | 'playing'
  | 'ko'
  | 'stageClear'
  | 'victory'
  | 'gameOver'
  | 'paused';

export interface OpponentDef {
  id: string;
  name: string;
  title: string;
  weapon: WeaponKind;
  giColor: Vec3;
  beltColor: Vec3;
  accentColor: Vec3;
  skinColor: Vec3;
  skyTop: Vec3;
  skyHorizon: Vec3;
  moonColor: Vec3;
  speed: number;
  aggression: number;
  preferredRange: number;
  damageScale: number;
  hp: number;
}

export const OPPONENTS: OpponentDef[] = [
  {
    id: 'buchu',
    name: 'Buchu',
    title: 'Lottatore',
    weapon: 'none',
    giColor: [0.68, 0.14, 0.12],
    beltColor: [0.12, 0.08, 0.06],
    accentColor: [0.96, 0.72, 0.18],
    skinColor: [0.80, 0.60, 0.44],
    skyTop: [0.03, 0.05, 0.14],
    skyHorizon: [0.62, 0.24, 0.14],
    moonColor: [1.0, 0.86, 0.64],
    speed: 3.1,
    aggression: 0.56,
    preferredRange: 1.65,
    damageScale: 0.88,
    hp: 100,
  },
  {
    id: 'star',
    name: 'Star',
    title: 'Shuriken',
    weapon: 'shuriken',
    giColor: [0.09, 0.36, 0.30],
    beltColor: [0.86, 0.68, 0.18],
    accentColor: [0.96, 0.28, 0.32],
    skinColor: [0.86, 0.68, 0.52],
    skyTop: [0.02, 0.06, 0.12],
    skyHorizon: [0.14, 0.38, 0.44],
    moonColor: [0.88, 0.96, 1.0],
    speed: 4.1,
    aggression: 0.66,
    preferredRange: 4.1,
    damageScale: 0.95,
    hp: 100,
  },
  {
    id: 'nuncha',
    name: 'Nuncha',
    title: 'Nunchaku',
    weapon: 'nunchaku',
    giColor: [0.12, 0.22, 0.58],
    beltColor: [0.90, 0.90, 0.95],
    accentColor: [0.98, 0.68, 0.16],
    skinColor: [0.82, 0.62, 0.46],
    skyTop: [0.02, 0.04, 0.16],
    skyHorizon: [0.22, 0.26, 0.56],
    moonColor: [0.94, 0.90, 1.0],
    speed: 4.2,
    aggression: 0.72,
    preferredRange: 2.35,
    damageScale: 1.04,
    hp: 100,
  },
  {
    id: 'pole',
    name: 'Pole',
    title: 'Bastone Bo',
    weapon: 'staff',
    giColor: [0.74, 0.44, 0.12],
    beltColor: [0.14, 0.10, 0.08],
    accentColor: [0.96, 0.24, 0.18],
    skinColor: [0.78, 0.58, 0.42],
    skyTop: [0.08, 0.04, 0.09],
    skyHorizon: [0.74, 0.32, 0.12],
    moonColor: [1.0, 0.78, 0.46],
    speed: 3.7,
    aggression: 0.76,
    preferredRange: 2.85,
    damageScale: 1.12,
    hp: 110,
  },
  {
    id: 'chain',
    name: 'Chain',
    title: 'Catena d’Acciaio',
    weapon: 'chain',
    giColor: [0.14, 0.13, 0.18],
    beltColor: [0.72, 0.12, 0.16],
    accentColor: [0.98, 0.22, 0.22],
    skinColor: [0.80, 0.60, 0.45],
    skyTop: [0.05, 0.02, 0.06],
    skyHorizon: [0.58, 0.12, 0.18],
    moonColor: [1.0, 0.68, 0.56],
    speed: 4.0,
    aggression: 0.84,
    preferredRange: 3.15,
    damageScale: 1.22,
    hp: 120,
  },
];

export const PLAYER_COLORS = {
  giColor: [0.92, 0.90, 0.85] as Vec3,
  beltColor: [0.09, 0.09, 0.11] as Vec3,
  accentColor: [0.92, 0.16, 0.14] as Vec3,
  skinColor: [0.85, 0.64, 0.47] as Vec3,
};

export interface FighterState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  displayHp: number; // smooth trailing damage bar
  action: FighterAction;
  actionTime: number;
  actionDuration: number;
  attackConnected: boolean;
  hitFlash: number;
  isCrouching: boolean;
  idlePhase: number;
  weapon: WeaponKind;
  pose: FighterPose;
}

export interface Projectile {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  owner: 'player' | 'enemy';
  damage: number;
}

export interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: Vec3;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  guard: boolean;
  punchQueued: boolean;
  kickQueued: boolean;
}

export type CombatEvent =
  | { type: 'whoosh'; heavy: boolean }
  | { type: 'jump' }
  | { type: 'hit'; heavy: boolean; x: number; y: number }
  | { type: 'block'; x: number; y: number }
  | { type: 'shuriken' }
  | { type: 'gong' }
  | { type: 'ko'; winner: 'player' | 'enemy' }
  | { type: 'stageClear' }
  | { type: 'gameOver' };

export interface CombatSnapshot {
  phase: GamePhase;
  stage: number;
  totalStages: number;
  opponentName: string;
  opponentTitle: string;
  score: number;
  highScore: number;
  timer: number;
  combo: number;
  playerHp: number;
  playerMaxHp: number;
  playerDisplayHp: number;
  enemyHp: number;
  enemyMaxHp: number;
  enemyDisplayHp: number;
  winner: 'player' | 'enemy' | null;
  callout: { text: string; tone: 'gold' | 'red' | 'cyan' } | null;
}

const ARENA_HALF_W = 5.4;
const GRAVITY = -26.0;
const JUMP_VY = 10.6;
const HIGH_SCORE_KEY = 'yie_ar_kungfu_raytracing_high_score';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function loadHighScore(): number {
  try {
    const raw = window.localStorage.getItem(HIGH_SCORE_KEY);
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(score: number) {
  try {
    window.localStorage.setItem(HIGH_SCORE_KEY, String(score));
  } catch {
    // Ignore storage errors
  }
}

function createFighter(
  x: number,
  facing: 1 | -1,
  maxHp: number,
  weapon: WeaponKind
): FighterState {
  const f: FighterState = {
    x,
    y: 0,
    vx: 0,
    vy: 0,
    facing,
    hp: maxHp,
    maxHp,
    displayHp: maxHp,
    action: 'idle',
    actionTime: 0,
    actionDuration: 0,
    attackConnected: false,
    hitFlash: 0,
    isCrouching: false,
    idlePhase: facing === 1 ? 0 : 1.7,
    weapon,
    pose: buildFighterPose({
      x,
      y: 0,
      facing,
      action: 'idle',
      actionTime: 0,
      actionDuration: 0,
      idlePhase: 0,
      weapon,
    }),
  };
  return f;
}

export class KungFuGame {
  public phase: GamePhase = 'title';
  private phaseBeforePause: GamePhase = 'playing';
  public time = 0;
  public stage = 0; // 0..4
  public score = 0;
  public highScore = 0;
  public roundTimer = 99;
  public combo = 0;
  public comboDecay = 0;
  public winner: 'player' | 'enemy' | null = null;
  public callout: { text: string; tone: 'gold' | 'red' | 'cyan'; timer: number } | null = null;

  public hitstopTimer = 0;
  public phaseTimer = 0;
  public slowMoScale = 1.0;

  public player: FighterState;
  public enemy: FighterState;
  public projectiles: Projectile[] = [];
  public sparks: SparkParticle[] = [];

  public input: InputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    guard: false,
    punchQueued: false,
    kickQueued: false,
  };

  private aiDecisionTimer = 0.4;
  private aiMoveDir = 0;
  private aiWantGuard = false;
  private demoTimer = 0.6;
  private onEvent: (ev: CombatEvent) => void;

  constructor(onEvent: (ev: CombatEvent) => void) {
    this.onEvent = onEvent;
    this.highScore = loadHighScore();
    this.player = createFighter(-2.2, 1, 100, 'none');
    this.enemy = createFighter(2.2, -1, OPPONENTS[0].hp, OPPONENTS[0].weapon);
    this.syncPoses();
  }

  public get currentOpponent(): OpponentDef {
    return OPPONENTS[clamp(this.stage, 0, OPPONENTS.length - 1)];
  }

  public startNewGame() {
    this.stage = 0;
    this.score = 0;
    this.startStage(0);
  }

  public startStage(stageIndex: number) {
    this.stage = clamp(stageIndex, 0, OPPONENTS.length - 1);
    const opp = this.currentOpponent;
    this.player = createFighter(-2.35, 1, 100, 'none');
    this.enemy = createFighter(2.35, -1, opp.hp, opp.weapon);
    this.projectiles = [];
    this.sparks = [];
    this.roundTimer = 99;
    this.combo = 0;
    this.comboDecay = 0;
    this.winner = null;
    this.hitstopTimer = 0;
    this.slowMoScale = 1.0;
    this.phase = 'roundIntro';
    this.phaseTimer = 1.35;
    this.aiDecisionTimer = 0.45;
    this.callout = {
      text: `Round ${this.stage + 1} · ${opp.name}`,
      tone: 'gold',
      timer: 1.35,
    };
    this.input.punchQueued = false;
    this.input.kickQueued = false;
    this.syncPoses();
    this.onEvent({ type: 'gong' });
  }

  public togglePause() {
    if (this.phase === 'paused') {
      this.phase = this.phaseBeforePause;
    } else if (
      this.phase === 'playing' ||
      this.phase === 'roundIntro'
    ) {
      this.phaseBeforePause = this.phase;
      this.phase = 'paused';
    }
  }

  public queuePunch() {
    this.input.punchQueued = true;
  }

  public queueKick() {
    this.input.kickQueued = true;
  }

  private setCallout(text: string, tone: 'gold' | 'red' | 'cyan', duration = 0.9) {
    this.callout = { text, tone, timer: duration };
  }

  private addScore(points: number) {
    this.score += points;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      saveHighScore(this.highScore);
    }
  }

  private spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    color: Vec3,
    speed = 5.2
  ) {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= 24) this.sparks.shift();
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.sparks.push({
        x,
        y,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.8 + 1.8,
        vz: (Math.random() - 0.5) * 3.0,
        life: 0,
        maxLife: 0.24 + Math.random() * 0.22,
        size: 0.048 + Math.random() * 0.045,
        color,
      });
    }
  }

  private startAction(
    f: FighterState,
    action: FighterAction,
    duration: number
  ) {
    f.action = action;
    f.actionTime = 0;
    f.actionDuration = duration;
    f.attackConnected = false;
  }

  private isAttacking(f: FighterState): boolean {
    return f.action === 'punch' || f.action === 'kick' || f.action === 'special';
  }

  private isLocked(f: FighterState): boolean {
    return (
      f.action === 'punch' ||
      f.action === 'kick' ||
      f.action === 'special' ||
      f.action === 'hit' ||
      f.action === 'ko' ||
      f.action === 'victory'
    );
  }

  private syncPoses() {
    this.player.pose = buildFighterPose({
      x: this.player.x,
      y: this.player.y,
      facing: this.player.facing,
      action: this.player.action,
      actionTime: this.player.actionTime,
      actionDuration: this.player.actionDuration,
      idlePhase: this.player.idlePhase,
      isCrouching: this.player.isCrouching,
      isAirborne: this.player.y > 0.06,
      weapon: this.player.weapon,
    });

    this.enemy.pose = buildFighterPose({
      x: this.enemy.x,
      y: this.enemy.y,
      facing: this.enemy.facing,
      action: this.enemy.action,
      actionTime: this.enemy.actionTime,
      actionDuration: this.enemy.actionDuration,
      idlePhase: this.enemy.idlePhase,
      isCrouching: this.enemy.isCrouching,
      isAirborne: this.enemy.y > 0.06,
      weapon: this.enemy.weapon,
    });
  }

  private updatePlayerControl(dt: number) {
    const p = this.player;
    const e = this.enemy;

    // Auto-face opponent when grounded and not locked in an attack
    if (p.y <= 0.01 && !this.isLocked(p)) {
      p.facing = e.x >= p.x ? 1 : -1;
    }

    const canAct = !this.isLocked(p);

    if (canAct && this.input.punchQueued) {
      this.input.punchQueued = false;
      p.isCrouching = this.input.down && p.y <= 0.01;
      this.startAction(p, 'punch', p.y > 0.05 ? 0.34 : 0.28);
      if (p.y <= 0.01) p.vx = p.facing * 1.4;
      this.onEvent({ type: 'whoosh', heavy: false });
      return;
    }

    if (canAct && this.input.kickQueued) {
      this.input.kickQueued = false;
      p.isCrouching = this.input.down && p.y <= 0.01;
      this.startAction(p, 'kick', p.y > 0.05 ? 0.42 : 0.38);
      if (p.y <= 0.01) p.vx = p.facing * (p.isCrouching ? 2.4 : 2.0);
      this.onEvent({ type: 'whoosh', heavy: true });
      return;
    }

    // Consume stale queued inputs during recoil
    if (!canAct && p.action === 'hit') {
      this.input.punchQueued = false;
      this.input.kickQueued = false;
    }

    if (!canAct) {
      p.vx *= Math.exp(-9.0 * dt);
      return;
    }

    // Guard stance
    if (this.input.guard && p.y <= 0.01) {
      p.isCrouching = false;
      p.vx *= Math.exp(-12.0 * dt);
      p.action = 'guard';
      return;
    }

    // Jump
    if (this.input.up && p.y <= 0.01) {
      p.vy = JUMP_VY;
      p.y = 0.02;
      p.isCrouching = false;
      p.action = 'jump';
      const moveX = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      p.vx = moveX * 5.0;
      this.onEvent({ type: 'jump' });
      return;
    }

    // Crouch
    if (this.input.down && p.y <= 0.01) {
      p.isCrouching = true;
      p.vx *= Math.exp(-12.0 * dt);
      p.action = 'crouch';
      return;
    }

    p.isCrouching = false;

    if (p.y > 0.01) {
      p.action = 'jump';
      return;
    }

    const move = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    if (move !== 0) {
      p.vx = move * 4.55;
      p.action = 'walk';
    } else {
      p.vx *= Math.exp(-14.0 * dt);
      p.action = 'idle';
    }
  }

  private updateEnemyAI(dt: number) {
    const e = this.enemy;
    const p = this.player;
    const opp = this.currentOpponent;

    if (e.y <= 0.01 && !this.isLocked(e)) {
      e.facing = p.x >= e.x ? 1 : -1;
    }

    if (this.isLocked(e)) {
      e.vx *= Math.exp(-7.5 * dt);
      // Launch shuriken at mid-throw animation
      if (
        e.action === 'special' &&
        e.weapon === 'shuriken' &&
        !e.attackConnected &&
        e.actionTime >= 0.16
      ) {
        e.attackConnected = true;
        this.projectiles.push({
          active: true,
          x: e.x + e.facing * 1.15,
          y: Math.random() < 0.35 ? 0.92 : 1.46,
          vx: e.facing * (7.2 + this.stage * 0.55),
          vy: 0,
          spin: 0,
          owner: 'enemy',
          damage: Math.round(11 * opp.damageScale),
        });
        this.onEvent({ type: 'shuriken' });
      }
      return;
    }

    const dist = Math.abs(p.x - e.x);
    this.aiDecisionTimer -= dt;

    if (this.aiDecisionTimer <= 0) {
      this.aiDecisionTimer = 0.28 + Math.random() * 0.34;
      this.aiWantGuard = false;
      this.aiMoveDir = 0;

      // Defensive reaction if player attacks nearby
      if (this.isAttacking(p) && dist < 2.6 && Math.random() < 0.26 + this.stage * 0.07) {
        this.aiWantGuard = true;
        e.action = 'guard';
        return;
      }

      const roll = Math.random();

      if (opp.weapon === 'shuriken' && dist > 2.6 && roll < 0.58) {
        this.startAction(e, 'special', 0.44);
        this.onEvent({ type: 'whoosh', heavy: false });
        return;
      }

      if (
        (opp.weapon === 'staff' || opp.weapon === 'chain' || opp.weapon === 'nunchaku') &&
        dist < opp.preferredRange + 0.95 &&
        dist > 1.2 &&
        roll < 0.56 * opp.aggression + 0.15
      ) {
        this.startAction(e, 'special', opp.weapon === 'chain' ? 0.62 : 0.54);
        e.vx = e.facing * 1.5;
        this.onEvent({ type: 'whoosh', heavy: true });
        return;
      }

      if (opp.weapon === 'none' && dist < 3.2 && dist > 1.6 && roll < 0.34) {
        // Buchu's signature lunging shoulder charge!
        this.startAction(e, 'special', 0.52);
        e.vx = e.facing * 6.4;
        this.onEvent({ type: 'whoosh', heavy: true });
        return;
      }

      if (dist < 2.05 && roll < opp.aggression) {
        if (Math.random() < 0.48) {
          this.startAction(e, 'punch', 0.34);
          e.vx = e.facing * 1.1;
          this.onEvent({ type: 'whoosh', heavy: false });
        } else {
          this.startAction(e, 'kick', 0.46);
          e.vx = e.facing * 1.8;
          this.onEvent({ type: 'whoosh', heavy: true });
        }
        return;
      }

      // Acrobatic leap kick occasionally
      if (dist > 2.2 && dist < 4.5 && e.y <= 0.01 && Math.random() < 0.16) {
        e.vy = JUMP_VY * 0.95;
        e.y = 0.02;
        e.vx = e.facing * 4.4;
        this.startAction(e, 'kick', 0.56);
        this.onEvent({ type: 'jump' });
        return;
      }

      // Spacing movement toward preferred range
      if (dist > opp.preferredRange + 0.4) {
        this.aiMoveDir = e.facing;
      } else if (dist < opp.preferredRange - 0.6) {
        this.aiMoveDir = -e.facing;
      } else {
        this.aiMoveDir = Math.random() < 0.5 ? e.facing : -e.facing;
      }
    }

    if (this.aiWantGuard && e.y <= 0.01) {
      e.action = 'guard';
      e.vx *= Math.exp(-12.0 * dt);
      return;
    }

    if (e.y > 0.01) {
      e.action = 'jump';
      return;
    }

    if (this.aiMoveDir !== 0) {
      e.vx = this.aiMoveDir * opp.speed;
      e.action = 'walk';
    } else {
      e.vx *= Math.exp(-12.0 * dt);
      e.action = 'idle';
    }
  }

  private updateTitleDemo(dt: number) {
    const p = this.player;
    const e = this.enemy;
    p.facing = e.x >= p.x ? 1 : -1;
    e.facing = p.x >= e.x ? 1 : -1;

    this.demoTimer -= dt;
    const dist = Math.abs(p.x - e.x);

    if (this.demoTimer <= 0) {
      this.demoTimer = 0.55 + Math.random() * 0.45;
      if (dist > 2.1) {
        p.vx = p.facing * 2.8;
        p.action = 'walk';
        e.vx = e.facing * 2.4;
        e.action = 'walk';
      } else if (Math.random() < 0.5) {
        this.startAction(p, Math.random() < 0.55 ? 'kick' : 'punch', 0.42);
        p.vx = p.facing * 1.4;
        e.action = 'guard';
        this.spawnSparks((p.x + e.x) * 0.5, 1.38, 0.05, 5, [1.0, 0.85, 0.38], 3.8);
      } else {
        this.startAction(e, Math.random() < 0.5 ? 'kick' : 'punch', 0.44);
        e.vx = e.facing * 1.4;
        p.action = 'guard';
        this.spawnSparks((p.x + e.x) * 0.5, 1.36, 0.05, 5, [0.45, 0.88, 1.0], 3.8);
      }
    }

    if (this.isLocked(p)) p.vx *= Math.exp(-7.0 * dt);
    if (this.isLocked(e)) e.vx *= Math.exp(-7.0 * dt);

    // Keep demo fighters gracefully centered near the lotus medallion
    if (Math.abs(p.x) > 3.2) p.vx = -Math.sign(p.x) * 2.5;
    if (Math.abs(e.x) > 3.2) e.vx = -Math.sign(e.x) * 2.5;
  }

  private stepFighterPhysics(f: FighterState, dt: number) {
    f.idlePhase += dt;
    f.hitFlash = Math.max(0, f.hitFlash - dt * 5.2);
    f.displayHp += (f.hp - f.displayHp) * (1 - Math.exp(-5.0 * dt));

    f.x += f.vx * dt;
    f.x = clamp(f.x, -ARENA_HALF_W, ARENA_HALF_W);

    if (f.y > 0 || f.vy !== 0) {
      f.vy += GRAVITY * dt;
      f.y += f.vy * dt;
      if (f.y <= 0) {
        f.y = 0;
        f.vy = 0;
        if (f.action === 'jump') {
          f.action = 'idle';
        }
      }
    }

    if (this.isLocked(f) && f.action !== 'ko' && f.action !== 'victory') {
      f.actionTime += dt;
      if (f.actionTime >= f.actionDuration) {
        f.action = f.y > 0.01 ? 'jump' : f.isCrouching ? 'crouch' : 'idle';
        f.actionTime = 0;
        f.actionDuration = 0;
        f.attackConnected = false;
      }
    } else if (f.action === 'ko' || f.action === 'victory') {
      f.actionTime += dt;
    }
  }

  private preventOverlap() {
    const minSep = 0.92;
    const dx = this.enemy.x - this.player.x;
    const dist = Math.abs(dx);
    if (dist < minSep && Math.abs(this.player.y - this.enemy.y) < 1.1) {
      const dir = dx >= 0 ? 1 : -1;
      const push = (minSep - dist) * 0.5;
      this.player.x = clamp(this.player.x - dir * push, -ARENA_HALF_W, ARENA_HALF_W);
      this.enemy.x = clamp(this.enemy.x + dir * push, -ARENA_HALF_W, ARENA_HALF_W);
    }
  }

  private checkMeleeHit(
    attacker: FighterState,
    defender: FighterState,
    attackerIsPlayer: boolean
  ) {
    if (!this.isAttacking(attacker) || attacker.attackConnected) return;
    if (attacker.weapon === 'shuriken' && attacker.action === 'special') return;
    if (defender.action === 'ko') return;

    const p = attacker.actionTime / Math.max(0.01, attacker.actionDuration);
    if (p < 0.18 || p > 0.62) return;

    const sp = attacker.pose.strikePoint;
    const sr = attacker.pose.strikeRadius;

    // Defender body center scales accurately when crouching
    const defCenterY = defender.y + (defender.isCrouching ? 0.66 : 1.08);
    const defHalfH = defender.isCrouching ? 0.54 : 0.86;
    const dx = sp[0] - defender.x;
    const dy = clamp(sp[1] - defCenterY, -defHalfH, defHalfH);
    const hitDist = Math.hypot(dx, dy);

    if (hitDist < sr + 0.42) {
      attacker.attackConnected = true;
      const heavy =
        attacker.action === 'kick' || attacker.action === 'special';
      const opp = this.currentOpponent;
      const baseDmg = heavy ? 14 : 9;
      const rawDmg = attackerIsPlayer
        ? baseDmg + (attacker.y > 0.2 ? 4 : 0)
        : Math.round(baseDmg * opp.damageScale);

      const blocked = defender.action === 'guard' && defender.y <= 0.05;

      if (blocked) {
        const chipDmg = Math.max(2, Math.round(rawDmg * 0.2));
        defender.hp = Math.max(1, defender.hp - chipDmg);
        defender.vx = attacker.facing * 2.8;
        this.spawnSparks(sp[0], sp[1], sp[2], 10, [0.45, 0.88, 1.0], 5.6);
        this.hitstopTimer = 0.045;
        this.onEvent({ type: 'block', x: sp[0], y: sp[1] });
        if (attackerIsPlayer) {
          this.addScore(50);
          this.setCallout('Parato!', 'cyan', 0.55);
        }
      } else {
        defender.hp = Math.max(0, defender.hp - rawDmg);
        defender.hitFlash = 1.0;
        defender.vx = attacker.facing * (heavy ? 6.2 : 3.8);
        this.startAction(defender, 'hit', heavy ? 0.34 : 0.24);
        this.spawnSparks(
          sp[0],
          sp[1],
          sp[2],
          heavy ? 16 : 10,
          heavy ? [1.0, 0.72, 0.22] : [1.0, 0.94, 0.65],
          heavy ? 7.2 : 5.0
        );
        this.hitstopTimer = heavy ? 0.085 : 0.048;
        this.onEvent({ type: 'hit', heavy, x: sp[0], y: sp[1] });

        if (attackerIsPlayer) {
          this.combo += 1;
          this.comboDecay = 2.0;
          const pts = (heavy ? 200 : 100) * Math.min(4, this.combo);
          this.addScore(pts);
          if (this.combo >= 2) {
            this.setCallout(`Combo x${this.combo}!`, 'gold', 0.75);
          }
        } else {
          this.combo = 0;
        }

        if (defender.hp <= 0) {
          this.triggerKO(attackerIsPlayer ? 'player' : 'enemy');
        }
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.spin += dt * 22.0;

      if (Math.abs(pr.x) > ARENA_HALF_W + 2.2) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const target = pr.owner === 'enemy' ? this.player : this.enemy;
      if (target.action === 'ko') continue;

      const tTop = target.y + (target.isCrouching ? 1.15 : 1.92);
      const tBot = target.y + 0.1;

      if (
        Math.abs(pr.x - target.x) < 0.42 &&
        pr.y >= tBot &&
        pr.y <= tTop
      ) {
        const blocked = target.action === 'guard';
        if (blocked) {
          this.spawnSparks(pr.x, pr.y, 0.05, 10, [0.55, 0.92, 1.0], 6.0);
          this.onEvent({ type: 'block', x: pr.x, y: pr.y });
          if (pr.owner === 'enemy') {
            this.addScore(150);
            this.setCallout('Deviato!', 'cyan', 0.65);
          }
        } else {
          target.hp = Math.max(0, target.hp - pr.damage);
          target.hitFlash = 1.0;
          target.vx = Math.sign(pr.vx) * 4.2;
          this.startAction(target, 'hit', 0.28);
          this.spawnSparks(pr.x, pr.y, 0.05, 12, [1.0, 0.45, 0.25], 6.4);
          this.hitstopTimer = 0.055;
          this.onEvent({ type: 'hit', heavy: true, x: pr.x, y: pr.y });
          if (pr.owner === 'enemy') this.combo = 0;
          if (target.hp <= 0) {
            this.triggerKO(pr.owner === 'enemy' ? 'enemy' : 'player');
          }
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private triggerKO(winner: 'player' | 'enemy') {
    this.winner = winner;
    this.phase = 'ko';
    this.phaseTimer = 2.35;
    this.slowMoScale = 0.34;
    this.projectiles = [];

    const loser = winner === 'player' ? this.enemy : this.player;
    const victor = winner === 'player' ? this.player : this.enemy;

    this.startAction(loser, 'ko', 1.2);
    loser.vx = victor.facing * 4.2;
    this.startAction(victor, 'victory', 2.0);
    victor.vx = 0;

    if (winner === 'player') {
      const timeBonus = Math.round(this.roundTimer) * 20;
      const perfectBonus = this.player.hp >= this.player.maxHp ? 1000 : 0;
      this.addScore(1000 + timeBonus + perfectBonus);
      this.setCallout(perfectBonus > 0 ? 'Perfetto!' : 'K.O.!', 'gold', 2.2);
    } else {
      this.setCallout('Sconfitta', 'red', 2.2);
    }

    this.onEvent({ type: 'ko', winner });
  }

  private updateSparks(dt: number) {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy -= 14.0 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.y < 0.03) {
        s.y = 0.03;
        s.vy = Math.abs(s.vy) * 0.45;
      }
    }
  }

  public update(rawDt: number) {
    if (this.phase === 'paused') return;

    this.time += rawDt;

    if (this.callout) {
      this.callout.timer -= rawDt;
      if (this.callout.timer <= 0) this.callout = null;
    }

    // Impact hitstop freeze frames give punches and kicks awesome tactile punch
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      this.updateSparks(rawDt * 0.35);
      return;
    }

    const dt = rawDt * (this.phase === 'ko' ? this.slowMoScale : 1.0);
    if (this.phase === 'ko') {
      this.slowMoScale = Math.min(1.0, this.slowMoScale + rawDt * 0.35);
    }

    if (this.comboDecay > 0) {
      this.comboDecay -= rawDt;
      if (this.comboDecay <= 0) this.combo = 0;
    }

    if (this.phase === 'title') {
      this.updateTitleDemo(dt);
      this.stepFighterPhysics(this.player, dt);
      this.stepFighterPhysics(this.enemy, dt);
      this.preventOverlap();
      this.updateSparks(rawDt);
      this.syncPoses();
      return;
    }

    if (this.phase === 'roundIntro') {
      this.phaseTimer -= rawDt;
      this.stepFighterPhysics(this.player, dt);
      this.stepFighterPhysics(this.enemy, dt);
      this.updateSparks(rawDt);
      this.syncPoses();
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.setCallout('Combatti!', 'gold', 0.75);
      }
      return;
    }

    if (this.phase === 'playing') {
      this.roundTimer = Math.max(0, this.roundTimer - rawDt);
      if (this.roundTimer <= 0) {
        this.triggerKO(this.player.hp >= this.enemy.hp ? 'player' : 'enemy');
      } else {
        this.updatePlayerControl(dt);
        this.updateEnemyAI(dt);
        this.stepFighterPhysics(this.player, dt);
        this.stepFighterPhysics(this.enemy, dt);
        this.preventOverlap();
        this.syncPoses(); // Sync BEFORE hit checks so strikePoint matches rendered limb 1:1!
        this.checkMeleeHit(this.player, this.enemy, true);
        this.checkMeleeHit(this.enemy, this.player, false);
        this.updateProjectiles(dt);
      }
      this.updateSparks(rawDt);
      return;
    }

    if (this.phase === 'ko') {
      this.phaseTimer -= rawDt;
      this.stepFighterPhysics(this.player, dt);
      this.stepFighterPhysics(this.enemy, dt);
      this.updateSparks(rawDt);
      this.syncPoses();
      if (this.phaseTimer <= 0) {
        if (this.winner === 'player') {
          if (this.stage + 1 >= OPPONENTS.length) {
            this.phase = 'victory';
            this.onEvent({ type: 'stageClear' });
          } else {
            this.phase = 'stageClear';
            this.phaseTimer = 1.9;
            this.onEvent({ type: 'stageClear' });
          }
        } else {
          this.phase = 'gameOver';
          this.onEvent({ type: 'gameOver' });
        }
      }
      return;
    }

    if (this.phase === 'stageClear') {
      this.phaseTimer -= rawDt;
      this.stepFighterPhysics(this.player, dt);
      this.stepFighterPhysics(this.enemy, dt);
      this.updateSparks(rawDt);
      this.syncPoses();
      if (this.phaseTimer <= 0) {
        this.startStage(this.stage + 1);
      }
      return;
    }

    // Victory / GameOver idle loop
    this.stepFighterPhysics(this.player, rawDt);
    this.stepFighterPhysics(this.enemy, rawDt);
    this.updateSparks(rawDt);
    this.syncPoses();
  }

  public getSnapshot(): CombatSnapshot {
    const opp = this.currentOpponent;
    return {
      phase: this.phase,
      stage: this.stage + 1,
      totalStages: OPPONENTS.length,
      opponentName: opp.name,
      opponentTitle: opp.title,
      score: this.score,
      highScore: this.highScore,
      timer: Math.ceil(this.roundTimer),
      combo: this.combo,
      playerHp: Math.round(this.player.hp),
      playerMaxHp: this.player.maxHp,
      playerDisplayHp: this.player.displayHp,
      enemyHp: Math.round(this.enemy.hp),
      enemyMaxHp: this.enemy.maxHp,
      enemyDisplayHp: this.enemy.displayHp,
      winner: this.winner,
      callout: this.callout
        ? { text: this.callout.text, tone: this.callout.tone }
        : null,
    };
  }
}

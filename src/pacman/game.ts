import {
  createMaze,
  DIR_PRIORITY,
  DIR_VECTORS,
  Direction,
  FRUIT_POS,
  HOUSE_CENTER_TILE,
  HOUSE_EXIT_TILE,
  isInGhostHouse,
  isWalkableForGhost,
  isWalkableForPacman,
  MAZE_WIDTH,
  MazeData,
  OPPOSITE_DIR,
  PACMAN_START,
  PELLET_DOT,
  PELLET_NONE,
  PELLET_POWER,
  TUNNEL_ROW,
} from './maze';

export type GamePhase =
  | 'title'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'dying'
  | 'levelClear'
  | 'gameOver';

export type GhostName = 'Dinky' | 'Pinky' | 'Inky' | 'Clyde';
export type GhostState = 'house' | 'exiting' | 'chase' | 'scatter' | 'frightened' | 'eaten';

export interface GhostEntity {
  id: number;
  name: GhostName;
  colorHex: string;
  colorRgb: [number, number, number];
  x: number;
  y: number;
  dir: Exclude<Direction, 'none'>;
  state: GhostState;
  scatterTarget: [number, number];
  lastDecisionTile: string;
  releaseTimer: number;
  releasePellets: number;
}

export interface PacmanEntity {
  x: number;
  y: number;
  dir: Exclude<Direction, 'none'>;
  nextDir: Exclude<Direction, 'none'>;
  moving: boolean;
  mouthPhase: number;
}

export interface ScorePopup {
  id: number;
  text: string;
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  score: number;
  highScore: number;
  lives: number;
  level: number;
  remainingPellets: number;
  totalPellets: number;
  frightenedTimer: number;
  fruitActive: boolean;
  dangerLevel: number;
  popup: ScorePopup | null;
}

export type GameEvent =
  | { type: 'start' }
  | { type: 'dot'; comboIndex: number }
  | { type: 'power' }
  | { type: 'eatGhost'; points: number }
  | { type: 'eatFruit'; points: number }
  | { type: 'death' }
  | { type: 'levelClear' }
  | { type: 'gameOver' }
  | { type: 'mazeDirty' };

const HIGH_SCORE_KEY = 'pacman_rt_highscore_v1';

// Classic Scatter / Chase cycle durations in seconds
const MODE_SCHEDULE: Array<{ mode: 'scatter' | 'chase'; duration: number }> = [
  { mode: 'scatter', duration: 7 },
  { mode: 'chase', duration: 20 },
  { mode: 'scatter', duration: 7 },
  { mode: 'chase', duration: 20 },
  { mode: 'scatter', duration: 5 },
  { mode: 'chase', duration: 20 },
  { mode: 'scatter', duration: 5 },
  { mode: 'chase', duration: Infinity },
];

function loadHighScore(): number {
  try {
    const raw = window.localStorage.getItem(HIGH_SCORE_KEY);
    const val = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(score: number) {
  try {
    window.localStorage.setItem(HIGH_SCORE_KEY, String(score));
  } catch {
    // Ignore storage errors inside restricted environments
  }
}

function createInitialGhosts(): GhostEntity[] {
  return [
    {
      id: 0,
      name: 'Dinky',
      colorHex: '#ef4444',
      colorRgb: [0.94, 0.25, 0.27], // Vivid classic red chaser
      x: 13.5,
      y: 11,
      dir: 'left',
      state: 'scatter',
      scatterTarget: [25, 0],
      lastDecisionTile: '',
      releaseTimer: 0,
      releasePellets: 0,
    },
    {
      id: 1,
      name: 'Pinky',
      colorHex: '#f472b6',
      colorRgb: [0.96, 0.45, 0.72], // Classic pink ambusher
      x: 13.5,
      y: 14,
      dir: 'up',
      state: 'house',
      scatterTarget: [2, 0],
      lastDecisionTile: '',
      releaseTimer: 1.4,
      releasePellets: 0,
    },
    {
      id: 2,
      name: 'Inky',
      colorHex: '#22d3ee',
      colorRgb: [0.14, 0.84, 0.94], // Classic cyan flanker
      x: 11.5,
      y: 14,
      dir: 'down',
      state: 'house',
      scatterTarget: [27, 30],
      lastDecisionTile: '',
      releaseTimer: 4.5,
      releasePellets: 8,
    },
    {
      id: 3,
      name: 'Clyde',
      colorHex: '#f97316',
      colorRgb: [0.98, 0.48, 0.10], // Classic orange shy chaser
      x: 15.5,
      y: 14,
      dir: 'down',
      state: 'house',
      scatterTarget: [0, 30],
      lastDecisionTile: '',
      releaseTimer: 7.5,
      releasePellets: 28,
    },
  ];
}

export class PacmanGame {
  public maze: MazeData = createMaze();
  public pacman: PacmanEntity = {
    x: PACMAN_START.x,
    y: PACMAN_START.y,
    dir: 'left',
    nextDir: 'left',
    moving: false,
    mouthPhase: 0.25,
  };
  public ghosts: GhostEntity[] = createInitialGhosts();

  public phase: GamePhase = 'title';
  public score = 0;
  public highScore = loadHighScore();
  public lives = 3;
  public level = 1;
  public time = 0;

  public frightenedTimer = 0;
  public frightenedDuration = 8.0;
  public ghostCombo = 0;
  public pelletsEaten = 0;

  public fruitActive = false;
  public fruitTimer = 0;
  private fruitSpawned70 = false;
  private fruitSpawned170 = false;

  public deathProgress = 0; // 0..1 during dying animation
  public levelClearFlash = 0;

  private phaseTimer = 0;
  private hitStopTimer = 0;
  private scheduleIndex = 0;
  private scheduleTimer = MODE_SCHEDULE[0].duration;
  private globalMode: 'scatter' | 'chase' = 'scatter';
  private wakaToggle = 0;
  private popupCounter = 0;
  public popup: ScorePopup | null = null;
  private phaseBeforePause: GamePhase = 'playing';

  private onEvent: (ev: GameEvent) => void;

  constructor(onEvent: (ev: GameEvent) => void) {
    this.onEvent = onEvent;
  }

  public startNewGame() {
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.maze = createMaze();
    this.pelletsEaten = 0;
    this.fruitSpawned70 = false;
    this.fruitSpawned170 = false;
    this.fruitActive = false;
    this.popup = null;
    this.resetPositions();
    this.phase = 'ready';
    this.phaseTimer = 2.0;
    this.onEvent({ type: 'mazeDirty' });
    this.onEvent({ type: 'start' });
  }

  public togglePause() {
    if (this.phase === 'paused') {
      this.phase = this.phaseBeforePause;
    } else if (this.phase === 'playing' || this.phase === 'ready') {
      this.phaseBeforePause = this.phase;
      this.phase = 'paused';
    }
  }

  public setDesiredDirection(dir: Exclude<Direction, 'none'>) {
    this.pacman.nextDir = dir;
    // Allow immediate reversal anytime for crisp classic feel
    if (this.phase === 'playing' && dir === OPPOSITE_DIR[this.pacman.dir]) {
      this.pacman.dir = dir;
    }
  }

  public getNearestGhostInfo(): {
    ghost: GhostEntity | null;
    dist: number;
    threatening: boolean;
  } {
    let closest: GhostEntity | null = null;
    let closestDist = Infinity;
    let threatening = false;

    for (const g of this.ghosts) {
      if (g.state === 'house' || g.state === 'eaten') continue;
      const d = Math.hypot(this.pacman.x - g.x, this.pacman.y - g.y);
      if (d < closestDist) {
        closestDist = d;
        closest = g;
        threatening = g.state === 'chase' || g.state === 'scatter' || g.state === 'exiting';
      }
    }

    return { ghost: closest, dist: closestDist, threatening };
  }

  public getDangerLevel(): number {
    if (this.phase !== 'playing' || this.frightenedTimer > 0) return 0;
    const { dist, threatening } = this.getNearestGhostInfo();
    if (!threatening || dist >= 5.5) return 0;
    return Math.max(0, Math.min(1, (5.5 - dist) / 4.2));
  }

  public getSnapshot(): GameSnapshot {
    return {
      phase: this.phase,
      score: this.score,
      highScore: this.highScore,
      lives: this.lives,
      level: this.level,
      remainingPellets: this.maze.remainingPellets,
      totalPellets: this.maze.totalPellets,
      frightenedTimer: this.frightenedTimer,
      fruitActive: this.fruitActive,
      dangerLevel: this.getDangerLevel(),
      popup: this.popup ? { ...this.popup } : null,
    };
  }

  public getGlobalMode(): 'scatter' | 'chase' {
    return this.globalMode;
  }

  public getSpeedFactor(): number {
    return Math.min(1.38, 1 + (this.level - 1) * 0.08);
  }

  public getFrightenedDuration(): number {
    return Math.max(2.5, 8.0 - (this.level - 1) * 0.8);
  }

  public hasEatenGhost(): boolean {
    return this.ghosts.some((g) => g.state === 'eaten');
  }

  private resetPositions() {
    this.pacman = {
      x: PACMAN_START.x,
      y: PACMAN_START.y,
      dir: 'left',
      nextDir: 'left',
      moving: false,
      mouthPhase: 0.2,
    };
    this.ghosts = createInitialGhosts();
    this.frightenedTimer = 0;
    this.ghostCombo = 0;
    this.hitStopTimer = 0;
    this.scheduleIndex = 0;
    this.globalMode = MODE_SCHEDULE[0].mode;
    this.scheduleTimer = MODE_SCHEDULE[0].duration;
    this.deathProgress = 0;
    this.levelClearFlash = 0;
  }

  private addScore(points: number) {
    this.score += points;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      saveHighScore(this.highScore);
    }
  }

  private spawnPopup(text: string, x: number, y: number) {
    this.popup = {
      id: ++this.popupCounter,
      text,
      x,
      y,
      age: 0,
      maxAge: 1.0,
    };
  }

  public update(dt: number) {
    this.time += dt;

    if (this.popup) {
      this.popup.age += dt;
      if (this.popup.age >= this.popup.maxAge) {
        this.popup = null;
      }
    }

    if (this.phase === 'title') {
      // Gentle living animation on title screen
      this.pacman.mouthPhase = (this.time * 4.5) % (Math.PI * 2);
      for (const g of this.ghosts) {
        if (g.state === 'house') {
          g.y = 14 + Math.sin(this.time * 3.5 + g.id * 1.7) * 0.22;
        }
      }
      return;
    }

    if (this.phase === 'paused' || this.phase === 'gameOver') {
      return;
    }

    if (this.phase === 'ready') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
      }
      return;
    }

    if (this.phase === 'dying') {
      this.deathProgress = Math.min(1, this.deathProgress + dt / 1.45);
      if (this.deathProgress >= 1) {
        this.lives -= 1;
        if (this.lives <= 0) {
          this.phase = 'gameOver';
          this.onEvent({ type: 'gameOver' });
        } else {
          this.resetPositions();
          this.phase = 'ready';
          this.phaseTimer = 1.6;
        }
      }
      return;
    }

    if (this.phase === 'levelClear') {
      this.phaseTimer -= dt;
      this.levelClearFlash = Math.sin(this.time * 14) > 0 ? 1 : 0;
      if (this.phaseTimer <= 0) {
        this.level += 1;
        this.maze = createMaze();
        this.pelletsEaten = 0;
        this.fruitSpawned70 = false;
        this.fruitSpawned170 = false;
        this.fruitActive = false;
        this.resetPositions();
        this.phase = 'ready';
        this.phaseTimer = 1.8;
        this.onEvent({ type: 'mazeDirty' });
      }
      return;
    }

    // Playing phase
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      return;
    }

    this.updateModeTimers(dt);
    this.updateFruit(dt);
    this.updatePacman(dt);
    this.updateGhosts(dt);
    this.checkCollisions();
  }

  private updateModeTimers(dt: number) {
    if (this.frightenedTimer > 0) {
      this.frightenedTimer -= dt;
      if (this.frightenedTimer <= 0) {
        this.frightenedTimer = 0;
        this.ghostCombo = 0;
        for (const g of this.ghosts) {
          if (g.state === 'frightened') {
            g.state = this.globalMode;
          }
        }
      }
      return;
    }

    if (this.scheduleTimer !== Infinity) {
      this.scheduleTimer -= dt;
      if (this.scheduleTimer <= 0) {
        this.scheduleIndex = Math.min(
          this.scheduleIndex + 1,
          MODE_SCHEDULE.length - 1
        );
        const nextEntry = MODE_SCHEDULE[this.scheduleIndex];
        this.globalMode = nextEntry.mode;
        this.scheduleTimer = nextEntry.duration;

        // Classic reversal on scatter/chase transition
        for (const g of this.ghosts) {
          if (g.state === 'chase' || g.state === 'scatter') {
            g.state = this.globalMode;
            g.dir = OPPOSITE_DIR[g.dir];
            g.lastDecisionTile = '';
          }
        }
      }
    }
  }

  private updateFruit(dt: number) {
    if (!this.fruitSpawned70 && this.pelletsEaten >= 70) {
      this.fruitSpawned70 = true;
      this.fruitActive = true;
      this.fruitTimer = 10.0;
    } else if (!this.fruitSpawned170 && this.pelletsEaten >= 170) {
      this.fruitSpawned170 = true;
      this.fruitActive = true;
      this.fruitTimer = 10.0;
    }

    if (this.fruitActive) {
      this.fruitTimer -= dt;
      if (this.fruitTimer <= 0) {
        this.fruitActive = false;
      }
    }
  }

  private canMovePacmanFromTile(
    tx: number,
    ty: number,
    dir: Exclude<Direction, 'none'>
  ): boolean {
    const [dx, dy] = DIR_VECTORS[dir];
    return isWalkableForPacman(this.maze, tx + dx, ty + dy);
  }

  private updatePacman(dt: number) {
    const p = this.pacman;
    const baseSpeed = 6.2 * Math.min(1.22, 1 + (this.level - 1) * 0.04);
    const speed = this.frightenedTimer > 0 ? baseSpeed * 1.07 : baseSpeed;
    const step = speed * dt;

    // Horizontal/vertical centering tolerance for buttery classic cornering
    const snapEps = Math.max(step * 1.15, 0.2);
    const cx = Math.round(p.x);
    const cy = Math.round(p.y);

    // Try buffered turn when aligned close to center of tile
    if (p.nextDir !== p.dir) {
      if (p.nextDir === OPPOSITE_DIR[p.dir]) {
        p.dir = p.nextDir;
      } else if (p.nextDir === 'up' || p.nextDir === 'down') {
        if (Math.abs(p.x - cx) <= snapEps && this.canMovePacmanFromTile(cx, cy, p.nextDir)) {
          p.x = cx;
          p.dir = p.nextDir;
        }
      } else {
        if (Math.abs(p.y - cy) <= snapEps && this.canMovePacmanFromTile(cx, cy, p.nextDir)) {
          p.y = cy;
          p.dir = p.nextDir;
        }
      }
    }

    // Move along current direction
    const [vx, vy] = DIR_VECTORS[p.dir];
    const nextX = p.x + vx * step;
    const nextY = p.y + vy * step;

    const roundX = Math.round(p.x);
    const roundY = Math.round(p.y);

    // Check if hitting a wall ahead
    if (vx !== 0) {
      const aheadTile = roundX + vx;
      const passingCenter = (vx > 0 && p.x <= roundX && nextX >= roundX) ||
                            (vx < 0 && p.x >= roundX && nextX <= roundX);
      if (passingCenter && !isWalkableForPacman(this.maze, aheadTile, roundY)) {
        p.x = roundX;
        p.y = roundY;
        p.moving = false;
      } else {
        p.x = nextX;
        p.y = roundY;
        p.moving = true;
      }
    } else {
      const aheadTile = roundY + vy;
      const passingCenter = (vy > 0 && p.y <= roundY && nextY >= roundY) ||
                            (vy < 0 && p.y >= roundY && nextY <= roundY);
      if (passingCenter && !isWalkableForPacman(this.maze, roundX, aheadTile)) {
        p.x = roundX;
        p.y = roundY;
        p.moving = false;
      } else {
        p.x = roundX;
        p.y = nextY;
        p.moving = true;
      }
    }

    // Tunnel wrap
    if (Math.round(p.y) === TUNNEL_ROW) {
      if (p.x < -0.5) p.x += MAZE_WIDTH;
      if (p.x >= MAZE_WIDTH - 0.5) p.x -= MAZE_WIDTH;
    }

    // Animate mouth chomping when moving
    if (p.moving) {
      p.mouthPhase = (p.mouthPhase + dt * 15.0) % (Math.PI * 2);
    }

    // Check pellet consumption
    const px = Math.round(p.x);
    const py = Math.round(p.y);
    if (px >= 0 && px < MAZE_WIDTH && py >= 0 && py < 31) {
      const idx = py * MAZE_WIDTH + px;
      const pellet = this.maze.pellets[idx];
      if (pellet !== PELLET_NONE) {
        this.maze.pellets[idx] = PELLET_NONE;
        this.maze.remainingPellets -= 1;
        this.pelletsEaten += 1;

        if (pellet === PELLET_DOT) {
          this.addScore(10);
          this.wakaToggle = 1 - this.wakaToggle;
          this.onEvent({ type: 'dot', comboIndex: this.wakaToggle });
        } else if (pellet === PELLET_POWER) {
          this.addScore(50);
          this.frightenedDuration = this.getFrightenedDuration();
          this.frightenedTimer = this.frightenedDuration;
          this.ghostCombo = 0;

          for (const g of this.ghosts) {
            if (g.state === 'chase' || g.state === 'scatter' || g.state === 'frightened') {
              g.state = 'frightened';
              g.dir = OPPOSITE_DIR[g.dir];
              g.lastDecisionTile = '';
            }
          }
          this.onEvent({ type: 'power' });
        }

        this.onEvent({ type: 'mazeDirty' });

        if (this.maze.remainingPellets <= 0) {
          this.phase = 'levelClear';
          this.phaseTimer = 2.2;
          this.onEvent({ type: 'levelClear' });
        }
      }
    }

    // Check fruit pickup
    if (
      this.fruitActive &&
      Math.hypot(p.x - FRUIT_POS.x, p.y - FRUIT_POS.y) < 0.72
    ) {
      this.fruitActive = false;
      const pts = this.level === 1 ? 100 : this.level === 2 ? 300 : 500;
      this.addScore(pts);
      this.spawnPopup(`+${pts}`, FRUIT_POS.x, FRUIT_POS.y);
      this.onEvent({ type: 'eatFruit', points: pts });
    }
  }

  private getGhostTarget(g: GhostEntity): [number, number] {
    if (g.state === 'scatter') {
      return g.scatterTarget;
    }

    const px = Math.round(this.pacman.x);
    const py = Math.round(this.pacman.y);
    const [pdx, pdy] = DIR_VECTORS[this.pacman.dir];

    // Dinky (Red) - direct chaser (classic Blinky personality)
    if (g.name === 'Dinky') {
      return [px, py];
    }

    // Pinky (Pink) - ambusher targeting 4 tiles ahead of Pac-Man
    if (g.name === 'Pinky') {
      return [px + pdx * 4, py + pdy * 4];
    }

    // Inky (Cyan) - classic flanker using Dinky's position doubled through 2 tiles ahead of Pac-Man
    if (g.name === 'Inky') {
      const dinky = this.ghosts[0];
      const pivotX = px + pdx * 2;
      const pivotY = py + pdy * 2;
      return [
        pivotX + (pivotX - Math.round(dinky.x)),
        pivotY + (pivotY - Math.round(dinky.y)),
      ];
    }

    // Clyde (Orange) - chases Pac-Man when > 8 tiles away, otherwise retreats to bottom-left corner
    const distToPacman = Math.hypot(g.x - this.pacman.x, g.y - this.pacman.y);
    return distToPacman > 8 ? [px, py] : g.scatterTarget;
  }

  private updateGhosts(dt: number) {
    const speedBase = 5.55 * this.getSpeedFactor();

    for (const g of this.ghosts) {
      // Bobbing inside ghost house until released
      if (g.state === 'house') {
        g.releaseTimer -= dt;
        g.y = 14 + Math.sin(this.time * 4.2 + g.id * 1.9) * 0.28;
        if (g.releaseTimer <= 0 || this.pelletsEaten >= g.releasePellets) {
          g.state = 'exiting';
          g.lastDecisionTile = '';
        }
        continue;
      }

      // Smoothly exit ghost house through gate
      if (g.state === 'exiting') {
        const exitSpeed = 3.2 * dt;
        const dxCenter = HOUSE_EXIT_TILE.x - g.x;
        if (Math.abs(dxCenter) > 0.08) {
          g.x += Math.sign(dxCenter) * Math.min(Math.abs(dxCenter), exitSpeed);
          g.dir = dxCenter > 0 ? 'right' : 'left';
        } else {
          g.x = HOUSE_EXIT_TILE.x;
          const dyExit = HOUSE_EXIT_TILE.y - g.y;
          g.dir = 'up';
          if (Math.abs(dyExit) <= exitSpeed) {
            g.y = HOUSE_EXIT_TILE.y;
            g.state = this.frightenedTimer > 0 ? 'frightened' : this.globalMode;
            g.dir = Math.random() < 0.5 ? 'left' : 'right';
            g.lastDecisionTile = '';
          } else {
            g.y += Math.sign(dyExit) * exitSpeed;
          }
        }
        continue;
      }

      // Speed by state & tunnel slowdown
      const inTunnel = Math.round(g.y) === TUNNEL_ROW && (g.x < 5 || g.x > 22);
      let speed = speedBase;
      if (g.state === 'eaten') {
        speed = 11.0;
      } else if (g.state === 'frightened') {
        speed = speedBase * 0.6;
      } else if (inTunnel) {
        speed = speedBase * 0.55;
      }

      // Eaten eyes dive straight back inside ghost house
      if (g.state === 'eaten') {
        const distToHouse = Math.hypot(g.x - HOUSE_CENTER_TILE.x, g.y - HOUSE_CENTER_TILE.y);
        if (distToHouse < 0.35) {
          g.x = HOUSE_CENTER_TILE.x;
          g.y = HOUSE_CENTER_TILE.y;
          g.state = 'exiting';
          g.lastDecisionTile = '';
          continue;
        }
      }

      const [vx, vy] = DIR_VECTORS[g.dir];
      const nextX = g.x + vx * speed * dt;
      const nextY = g.y + vy * speed * dt;

      const tileX = Math.round(g.x);
      const tileY = Math.round(g.y);

      const crossedCenter =
        (vx > 0 && g.x <= tileX && nextX >= tileX) ||
        (vx < 0 && g.x >= tileX && nextX <= tileX) ||
        (vy > 0 && g.y <= tileY && nextY >= tileY) ||
        (vy < 0 && g.y >= tileY && nextY <= tileY);

      const key = `${tileX},${tileY}`;
      const allowGate = g.state === 'eaten' || isInGhostHouse(g.x, g.y);

      if (crossedCenter && g.lastDecisionTile !== key) {
        g.x = tileX;
        g.y = tileY;
        g.lastDecisionTile = key;

        const opposite = OPPOSITE_DIR[g.dir];
        const validDirs: Exclude<Direction, 'none'>[] = [];
        for (const d of DIR_PRIORITY) {
          if (d === opposite) continue;
          const [ddx, ddy] = DIR_VECTORS[d];
          if (isWalkableForGhost(this.maze, tileX + ddx, tileY + ddy, allowGate)) {
            validDirs.push(d);
          }
        }

        if (validDirs.length === 0) {
          g.dir = opposite;
        } else if (validDirs.length === 1) {
          g.dir = validDirs[0];
        } else if (g.state === 'frightened') {
          g.dir = validDirs[Math.floor(Math.random() * validDirs.length)];
        } else {
          const target: [number, number] =
            g.state === 'eaten'
              ? [HOUSE_CENTER_TILE.x, HOUSE_CENTER_TILE.y]
              : this.getGhostTarget(g);

          let bestDir = validDirs[0];
          let bestDistSq = Infinity;
          for (const d of validDirs) {
            const [ddx, ddy] = DIR_VECTORS[d];
            const nx = tileX + ddx;
            const ny = tileY + ddy;
            const dSq = (nx - target[0]) ** 2 + (ny - target[1]) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestDir = d;
            }
          }
          g.dir = bestDir;
        }
      } else {
        g.x = nextX;
        g.y = nextY;
      }

      // Tunnel wrap
      if (Math.round(g.y) === TUNNEL_ROW) {
        if (g.x < -0.5) g.x += MAZE_WIDTH;
        if (g.x >= MAZE_WIDTH - 0.5) g.x -= MAZE_WIDTH;
      }
    }
  }

  private checkCollisions() {
    for (const g of this.ghosts) {
      if (g.state === 'house' || g.state === 'exiting' || g.state === 'eaten') {
        continue;
      }
      const dist = Math.hypot(this.pacman.x - g.x, this.pacman.y - g.y);
      if (dist < 0.68) {
        if (g.state === 'frightened') {
          g.state = 'eaten';
          g.lastDecisionTile = '';
          this.ghostCombo += 1;
          const pts = 200 * Math.pow(2, this.ghostCombo - 1);
          this.addScore(pts);
          this.spawnPopup(`+${pts}`, g.x, g.y);
          this.hitStopTimer = 0.42;
          this.onEvent({ type: 'eatGhost', points: pts });
          return;
        } else {
          this.phase = 'dying';
          this.deathProgress = 0;
          this.onEvent({ type: 'death' });
          return;
        }
      }
    }
  }
}

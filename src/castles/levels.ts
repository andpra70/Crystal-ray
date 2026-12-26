export const GRID_SIZE = 16;

export type CastleTileType =
  | 0 // VOID / MOAT
  | 1 // STONE_FLOOR (ornate castle terrace)
  | 2 // RAMP_N (low at -Z, high at +Z)
  | 3 // RAMP_S (low at +Z, high at -Z)
  | 4 // RAMP_W (low at -X, high at +X)
  | 5 // RAMP_E (low at +X, high at -X)
  | 6 // WALL (raised crenellated battlement)
  | 7 // TURRET (tall corner castle tower)
  | 8 // BRIDGE (suspended stone arch bridge)
  | 9 // TUNNEL_A (glowing portal doorway A)
  | 10 // TUNNEL_B (glowing portal doorway B)
  | 11 // WARP_PAD (secret warp trigger corner)
  | 12 // CAULDRON (Berthilda's steaming emerald cauldron)
  | 13 // ELEVATOR_SHAFT (brass shaft beneath moving platform)
  | 14; // HIDDEN_RAMP (faintly shimmering crystal ramp)

export interface CastleTile {
  type: CastleTileType;
  /** Base height for flat/ramps (LOW edge for ramps, floor base for walls/turrets) */
  h: number;
  /** Rise for ramps (high = h + rise), extra height above h for walls/turrets */
  rise: number;
  /** Aux metadata (checker variant, step count, hidden ramp dir, etc.) */
  aux: number;
}

export type EnemyKind =
  | 'gemEater'
  | 'crystalBall'
  | 'nastyTree'
  | 'skeleton'
  | 'witch'
  | 'bees';

export interface EnemySpawn {
  kind: EnemyKind;
  x: number;
  z: number;
  speed: number;
  /** Optional home/patrol point */
  tx?: number;
  tz?: number;
}

export interface ElevatorDef {
  gx: number;
  gz: number;
  lowY: number;
  highY: number;
  speed: number;
  phase: number;
}

export interface TunnelPair {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface WarpDef {
  gx: number;
  gz: number;
  targetStageIndex: number; // 0..36
  requiresHat?: boolean;
  label: string;
}

export interface WorldTheme {
  id: number;
  name: string;
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  fogColor: [number, number, number];
  fogDensity: number;
  floorA: [number, number, number];
  floorB: [number, number, number];
  wallColor: [number, number, number];
  trimColor: [number, number, number];
  accentColor: [number, number, number];
  moatColor: [number, number, number];
  floorReflect: number;
}

export interface CastleGemDef {
  gx: number;
  gz: number;
  colorIndex: number; // 0..6
  bonus?: boolean;
}

export interface CastleStageDef {
  index: number; // 0..36
  world: number; // 1..10
  wave: number; // 1..4 (10 has only wave 1)
  code: string; // e.g. "1-1", "5-3", "10-1"
  name: string;
  subtitle: string;
  isWitchCastle: boolean;
  tiles: CastleTile[]; // 16 x 16 = 256
  gems: CastleGemDef[];
  spawn: { gx: number; gz: number };
  enemies: EnemySpawn[];
  elevators: ElevatorDef[];
  tunnels: TunnelPair[];
  cauldron?: { gx: number; gz: number };
  hatSpawn?: { gx: number; gz: number };
  hatBecomesBall?: boolean; // Level 9 rule
  honeySpawn?: { gx: number; gz: number };
  beeTime: number; // seconds before killer bee swarm arrives
  warp?: WarpDef;
  theme: WorldTheme;
}

// =========================================================================
// 10 DISTINCT WORLD THEMES (Faithful to Atari 1983 Crystal Castles!)
// =========================================================================
export const WORLD_THEMES: WorldTheme[] = [
  // World 1 — Classic fixed arcade Turquoise / Periwinkle / Magenta / Gold
  {
    id: 1,
    name: 'Castelli Reali',
    skyTop: [0.06, 0.11, 0.28],
    skyHorizon: [0.22, 0.36, 0.62],
    sunDir: [-0.42, 0.72, -0.55],
    sunColor: [1.26, 1.18, 1.02],
    fogColor: [0.14, 0.22, 0.42],
    fogDensity: 0.011,
    floorA: [0.20, 0.68, 0.78],
    floorB: [0.14, 0.48, 0.66],
    wallColor: [0.68, 0.26, 0.64],
    trimColor: [0.98, 0.78, 0.28],
    accentColor: [0.22, 0.96, 0.88],
    moatColor: [0.05, 0.16, 0.34],
    floorReflect: 0.38,
  },
  // World 2 — Sapphire & Pearl Glacier Keep
  {
    id: 2,
    name: 'Torri di Zaffiro',
    skyTop: [0.05, 0.12, 0.30],
    skyHorizon: [0.46, 0.68, 0.92],
    sunDir: [0.46, 0.66, -0.58],
    sunColor: [1.16, 1.24, 1.38],
    fogColor: [0.30, 0.48, 0.72],
    fogDensity: 0.010,
    floorA: [0.68, 0.80, 0.94],
    floorB: [0.36, 0.56, 0.82],
    wallColor: [0.22, 0.34, 0.62],
    trimColor: [0.90, 0.95, 1.0],
    accentColor: [0.28, 0.88, 1.0],
    moatColor: [0.04, 0.16, 0.36],
    floorReflect: 0.48,
  },
  // World 3 — Crimson Ruby & Amber Bastion
  {
    id: 3,
    name: 'Bastione di Rubino',
    skyTop: [0.16, 0.06, 0.14],
    skyHorizon: [0.62, 0.26, 0.24],
    sunDir: [-0.55, 0.58, -0.60],
    sunColor: [1.34, 0.96, 0.68],
    fogColor: [0.36, 0.16, 0.20],
    fogDensity: 0.011,
    floorA: [0.82, 0.34, 0.36],
    floorB: [0.58, 0.18, 0.24],
    wallColor: [0.92, 0.66, 0.26],
    trimColor: [1.0, 0.86, 0.48],
    accentColor: [1.0, 0.42, 0.28],
    moatColor: [0.18, 0.05, 0.10],
    floorReflect: 0.36,
  },
  // World 4 — Amethyst & Ivory Sanctuary
  {
    id: 4,
    name: 'Santuario Ametista',
    skyTop: [0.09, 0.05, 0.22],
    skyHorizon: [0.44, 0.26, 0.64],
    sunDir: [0.36, 0.72, -0.58],
    sunColor: [1.22, 1.08, 1.32],
    fogColor: [0.24, 0.14, 0.40],
    fogDensity: 0.010,
    floorA: [0.62, 0.44, 0.86],
    floorB: [0.40, 0.26, 0.66],
    wallColor: [0.88, 0.84, 0.94],
    trimColor: [0.96, 0.64, 0.98],
    accentColor: [0.78, 0.38, 1.0],
    moatColor: [0.10, 0.06, 0.22],
    floorReflect: 0.42,
  },
  // World 5 — Jade Emerald & Copper Citadel
  {
    id: 5,
    name: 'Cittadella di Giada',
    skyTop: [0.04, 0.14, 0.16],
    skyHorizon: [0.22, 0.48, 0.44],
    sunDir: [-0.48, 0.68, -0.54],
    sunColor: [1.22, 1.18, 0.92],
    fogColor: [0.12, 0.30, 0.28],
    fogDensity: 0.011,
    floorA: [0.22, 0.76, 0.56],
    floorB: [0.12, 0.52, 0.40],
    wallColor: [0.72, 0.42, 0.24],
    trimColor: [0.96, 0.76, 0.36],
    accentColor: [0.24, 1.0, 0.62],
    moatColor: [0.03, 0.18, 0.16],
    floorReflect: 0.38,
  },
  // World 6 — Cobalt & Rose-Gold Keep
  {
    id: 6,
    name: 'Fortezza Cobalto',
    skyTop: [0.06, 0.08, 0.26],
    skyHorizon: [0.58, 0.38, 0.56],
    sunDir: [0.52, 0.58, -0.62],
    sunColor: [1.30, 1.02, 0.96],
    fogColor: [0.30, 0.22, 0.38],
    fogDensity: 0.010,
    floorA: [0.28, 0.42, 0.86],
    floorB: [0.18, 0.28, 0.66],
    wallColor: [0.88, 0.56, 0.58],
    trimColor: [1.0, 0.82, 0.72],
    accentColor: [1.0, 0.48, 0.78],
    moatColor: [0.06, 0.08, 0.22],
    floorReflect: 0.44,
  },
  // World 7 — Obsidian & Cyan Crystal Cavern
  {
    id: 7,
    name: 'Abisso di Cristallo',
    skyTop: [0.02, 0.06, 0.12],
    skyHorizon: [0.10, 0.30, 0.44],
    sunDir: [-0.36, 0.76, -0.54],
    sunColor: [1.04, 1.28, 1.38],
    fogColor: [0.07, 0.18, 0.26],
    fogDensity: 0.012,
    floorA: [0.18, 0.26, 0.34],
    floorB: [0.10, 0.15, 0.22],
    wallColor: [0.16, 0.64, 0.78],
    trimColor: [0.56, 0.96, 1.0],
    accentColor: [0.18, 0.95, 1.0],
    moatColor: [0.02, 0.08, 0.14],
    floorReflect: 0.54,
  },
  // World 8 — Sunset Terracotta & Bronze Palace
  {
    id: 8,
    name: 'Palazzo d’Ambra',
    skyTop: [0.18, 0.08, 0.18],
    skyHorizon: [0.90, 0.48, 0.24],
    sunDir: [-0.62, 0.42, -0.66],
    sunColor: [1.38, 0.88, 0.48],
    fogColor: [0.50, 0.28, 0.20],
    fogDensity: 0.010,
    floorA: [0.88, 0.64, 0.36],
    floorB: [0.68, 0.42, 0.22],
    wallColor: [0.46, 0.24, 0.22],
    trimColor: [1.0, 0.82, 0.40],
    accentColor: [1.0, 0.62, 0.20],
    moatColor: [0.18, 0.08, 0.06],
    floorReflect: 0.35,
  },
  // World 9 — Electric Indigo & Silver Spire
  {
    id: 9,
    name: 'Guglia d’Argento',
    skyTop: [0.04, 0.04, 0.18],
    skyHorizon: [0.24, 0.28, 0.58],
    sunDir: [0.40, 0.68, -0.60],
    sunColor: [1.20, 1.24, 1.38],
    fogColor: [0.14, 0.16, 0.36],
    fogDensity: 0.011,
    floorA: [0.76, 0.80, 0.88],
    floorB: [0.42, 0.46, 0.62],
    wallColor: [0.24, 0.20, 0.56],
    trimColor: [0.92, 0.94, 1.0],
    accentColor: [0.52, 0.68, 1.0],
    moatColor: [0.04, 0.05, 0.18],
    floorReflect: 0.52,
  },
  // World 10 — Imperial Gold & Midnight Finale
  {
    id: 10,
    name: 'Castello Imperiale',
    skyTop: [0.03, 0.03, 0.10],
    skyHorizon: [0.28, 0.20, 0.36],
    sunDir: [-0.28, 0.62, -0.73],
    sunColor: [1.42, 1.18, 0.66],
    fogColor: [0.16, 0.12, 0.24],
    fogDensity: 0.010,
    floorA: [0.24, 0.22, 0.30],
    floorB: [0.12, 0.11, 0.18],
    wallColor: [0.84, 0.64, 0.22],
    trimColor: [1.0, 0.90, 0.46],
    accentColor: [1.0, 0.80, 0.22],
    moatColor: [0.05, 0.04, 0.12],
    floorReflect: 0.56,
  },
];

// =========================================================================
// Texture Encoding (Zero quantization drift for 1/16 height & 1/32 rise)
// =========================================================================
export function encodeCastleTexture(stage: CastleStageDef): Uint8Array {
  const data = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);
  for (let i = 0; i < stage.tiles.length; i++) {
    const t = stage.tiles[i];
    const hByte = Math.max(0, Math.min(255, Math.round(t.h * 16)));
    const rByte = Math.max(0, Math.min(255, Math.round(t.rise * 32)));
    const o = i * 4;
    data[o] = hByte;
    data[o + 1] = t.type;
    data[o + 2] = rByte;
    data[o + 3] = t.aux & 255;
  }
  return data;
}

export function encodeGemTexture(
  stage: CastleStageDef,
  collected: Uint8Array,
  timeFlash?: Uint8Array
): Uint8Array {
  const data = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);
  for (let i = 0; i < stage.gems.length; i++) {
    const g = stage.gems[i];
    if (collected[i]) continue;
    const idx = g.gz * GRID_SIZE + g.gx;
    const o = idx * 4;
    const t = stage.tiles[idx];
    const baseH = t ? getTileSurfaceY(t, 0.5, 0.5) : 1.0;
    data[o] = g.bonus ? 210 : 255; // active marker
    data[o + 1] = (g.colorIndex & 7) | (timeFlash && timeFlash[i] > 0 ? 128 : 0);
    data[o + 2] = Math.max(0, Math.min(255, Math.round(baseH * 16)));
    data[o + 3] = ((i * 37) & 255);
  }
  return data;
}

// =========================================================================
// Grid & Height Sampling Helpers
// =========================================================================
export function getTile(
  stage: CastleStageDef,
  gx: number,
  gz: number
): CastleTile | null {
  if (gx < 0 || gx >= GRID_SIZE || gz < 0 || gz >= GRID_SIZE) return null;
  return stage.tiles[gz * GRID_SIZE + gx];
}

export function isWallTile(t: CastleTile | null): boolean {
  if (!t) return true;
  return t.type === 6 || t.type === 7;
}

export function isWalkableTile(t: CastleTile | null): boolean {
  if (!t) return false;
  return t.type !== 0 && t.type !== 6 && t.type !== 7;
}

export function getTileSurfaceY(t: CastleTile, lx: number, lz: number): number {
  const u = Math.max(0, Math.min(1, lx));
  const v = Math.max(0, Math.min(1, lz));
  switch (t.type) {
    case 0:
      return -10;
    case 2: // RAMP_N: low at -Z (v=0), high at +Z (v=1)
      return t.h + t.rise * v;
    case 3: // RAMP_S: low at +Z (v=1), high at -Z (v=0)
      return t.h + t.rise * (1 - v);
    case 4: // RAMP_W: low at -X (u=0), high at +X (u=1)
      return t.h + t.rise * u;
    case 5: // RAMP_E: low at +X (u=1), high at -X (u=0)
      return t.h + t.rise * (1 - u);
    case 6: // WALL
    case 7: // TURRET
      return t.h + t.rise;
    case 14: { // HIDDEN_RAMP: aux encodes dir (0:N, 1:S, 2:W, 3:E)
      const dir = t.aux & 3;
      if (dir === 0) return t.h + t.rise * v;
      if (dir === 1) return t.h + t.rise * (1 - v);
      if (dir === 2) return t.h + t.rise * u;
      return t.h + t.rise * (1 - u);
    }
    default:
      return t.h;
  }
}

export function sampleCastleSurface(
  stage: CastleStageDef,
  wx: number,
  wz: number
): { y: number; tile: CastleTile | null; gx: number; gz: number } {
  const gx = Math.floor(wx);
  const gz = Math.floor(wz);
  const tile = getTile(stage, gx, gz);
  if (!tile || tile.type === 0) {
    return { y: -10, tile: null, gx, gz };
  }
  return {
    y: getTileSurfaceY(tile, wx - gx, wz - gz),
    tile,
    gx,
    gz,
  };
}

// =========================================================================
// Procedural Architectural Castle Builder (12 Authentic Arcade Archetypes!)
// Ensures 100% geometric connectivity, rich stepped heightfields, turrets,
// battlements, tunnels, elevators, hidden ramps & dense crystal gem layouts!
// =========================================================================
function emptyGrid(): CastleTile[] {
  const a: CastleTile[] = new Array(GRID_SIZE * GRID_SIZE);
  for (let i = 0; i < a.length; i++) {
    a[i] = { type: 0, h: 0, rise: 0, aux: 0 };
  }
  return a;
}

function setT(
  tiles: CastleTile[],
  x: number,
  z: number,
  type: CastleTileType,
  h: number,
  rise = 0,
  aux = 0
) {
  if (x < 0 || x >= GRID_SIZE || z < 0 || z >= GRID_SIZE) return;
  tiles[z * GRID_SIZE + x] = { type, h, rise, aux };
}

function rectT(
  tiles: CastleTile[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  type: CastleTileType,
  h: number,
  rise = 0,
  aux = 0
) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      setT(tiles, x, z, type, h, rise, aux);
    }
  }
}

function rimWalls(
  tiles: CastleTile[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  h: number,
  wallRise = 1.0,
  turretRise = 2.0
) {
  // Iconic Crystal Castles back walls along -Z (z=z0) and -X (x=x0) so front faces remain open!
  for (let x = x0; x <= x1; x++) {
    setT(tiles, x, z0, 6, h, wallRise, 1);
  }
  for (let z = z0; z <= z1; z++) {
    setT(tiles, x0, z, 6, h, wallRise, 1);
  }
  setT(tiles, x0, z0, 7, h, turretRise, 2);
  setT(tiles, x1, z0, 7, h, turretRise, 2);
  setT(tiles, x0, z1, 7, h, turretRise * 0.85, 2);
}

function populateGems(
  tiles: CastleTile[],
  world: number,
  wave: number,
  spawn: { gx: number; gz: number },
  excludeKeys: Set<string>,
  pattern: 'dense' | 'checker' | 'ring' | 'cross' | 'pyramid' | 'spiral' | 'all'
): CastleGemDef[] {
  const gems: CastleGemDef[] = [];
  const used = new Set<string>();

  for (let gz = 0; gz < GRID_SIZE; gz++) {
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const k = `${gx}_${gz}`;
      if (excludeKeys.has(k)) continue;
      if (gx === spawn.gx && gz === spawn.gz) continue;
      const t = tiles[gz * GRID_SIZE + gx];
      if (!t || !isWalkableTile(t)) continue;
      if (t.type === 9 || t.type === 10 || t.type === 12 || t.type === 13) continue;

      let place = false;
      const dx = gx - 8;
      const dz = gz - 8;
      const cheb = Math.max(Math.abs(dx), Math.abs(dz));

      if (pattern === 'all') {
        place = (gx + gz) % 2 === 0 || t.type >= 2 && t.type <= 5;
      } else if (pattern === 'checker') {
        place = (gx + gz) % 2 === 0;
      } else if (pattern === 'ring') {
        place = cheb % 2 === 1 || (gx === 8 && gz === 8);
      } else if (pattern === 'cross') {
        place = Math.abs(dx) <= 1 || Math.abs(dz) <= 1 || (gx + gz) % 3 === 0;
      } else if (pattern === 'pyramid') {
        place = (gx + gz + (t.h > 2 ? 1 : 0)) % 2 === 0 || t.h >= 3.0;
      } else if (pattern === 'spiral') {
        place = ((gx * 3 + gz * 5) % 4) < 2 || t.type === 8;
      } else {
        // dense arcade rhythm: rich lines of sparkling gems on every tier
        place = ((gx + gz * 2 + world + wave) % 2 === 0) || (t.type >= 2 && t.type <= 5);
      }

      if (place && !used.has(k)) {
        used.add(k);
        const colorIndex = (gx + gz + Math.floor(t.h * 2) + world + wave) % 7;
        const bonus = t.h >= 3.5 && (gx + gz) % 3 === 0;
        gems.push({ gx, gz, colorIndex, bonus });
      }
    }
  }

  // Ensure crisp generous count matching authentic Crystal Castles feel (34..78 gems)
  if (gems.length < 28) {
    for (let gz = 1; gz < GRID_SIZE - 1; gz++) {
      for (let gx = 1; gx < GRID_SIZE - 1; gx++) {
        const k = `${gx}_${gz}`;
        if (used.has(k) || excludeKeys.has(k)) continue;
        if (gx === spawn.gx && gz === spawn.gz) continue;
        const t = tiles[gz * GRID_SIZE + gx];
        if (!t || !isWalkableTile(t)) continue;
        if (t.type === 9 || t.type === 10 || t.type === 12 || t.type === 13) continue;
        used.add(k);
        gems.push({ gx, gz, colorIndex: (gx + gz + world) % 7 });
        if (gems.length >= 42) break;
      }
      if (gems.length >= 42) break;
    }
  }

  return gems;
}

interface BuiltLayout {
  name: string;
  subtitle: string;
  tiles: CastleTile[];
  spawn: { gx: number; gz: number };
  elevators: ElevatorDef[];
  tunnels: TunnelPair[];
  cauldron?: { gx: number; gz: number };
  hatSpawn?: { gx: number; gz: number };
  honeySpawn?: { gx: number; gz: number };
  gemPattern: 'dense' | 'checker' | 'ring' | 'cross' | 'pyramid' | 'spiral' | 'all';
  warp?: WarpDef;
  extraExclude?: [number, number][];
}

// -------------------------------------------------------------------------
// Archetype A: "Ball Wave" (Iconic 1-1 multi-tier castle with front stairs)
// -------------------------------------------------------------------------
function archBallWave(world: number): BuiltLayout {
  const tiles = emptyGrid();
  // Broad lower base courtyard
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  // Iconic back wall & corner turrets (leaves front terrace wide open!)
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.25, 2.5);
  // Central raised keep terrace (x=4..11, z=4..10, h=2.0)
  rectT(tiles, 4, 4, 11, 10, 1, 2.0);
  // Upper crown balcony (x=5..9, z=4..7, h=3.0)
  rectT(tiles, 5, 4, 9, 7, 1, 3.0);
  // Seamless ramps: lower -> mid
  setT(tiles, 7, 11, 3, 1.0, 1.0); // slopes UP toward -Z (into mid)
  setT(tiles, 8, 11, 3, 1.0, 1.0);
  setT(tiles, 3, 7, 4, 1.0, 1.0); // slopes UP toward +X (into mid)
  setT(tiles, 12, 7, 5, 1.0, 1.0); // slopes UP toward -X (into mid)
  // Seamless ramps: mid -> upper crown
  setT(tiles, 7, 8, 3, 2.0, 1.0);
  setT(tiles, 4, 5, 4, 2.0, 1.0);
  setT(tiles, 10, 5, 5, 2.0, 1.0);
  // Decorative front parapet corner piers
  setT(tiles, 14, 14, 7, 1.0, 1.5, 2);
  setT(tiles, 14, 2, 6, 1.0, 0.85, 1);
  setT(tiles, 2, 14, 6, 1.0, 0.85, 1);

  // Subtle recessed warp corner in 1-1 at back-left interior (2, 2)
  if (world === 1) {
    setT(tiles, 2, 2, 11, 1.0, 0, 1);
  }

  return {
    name: world === 1 ? 'Ball Wave' : 'Cortile Reale',
    subtitle: 'Terrazze gemmate e prime sfere di cristallo',
    tiles,
    spawn: { gx: 8, gz: 13 },
    elevators: [],
    tunnels: [],
    hatSpawn: { gx: 2, gz: 11 },
    honeySpawn: { gx: 12, gz: 3 },
    gemPattern: 'dense',
    warp:
      world === 1
        ? {
            gx: 2,
            gz: 2,
            targetStageIndex: 8, // 3-1
            requiresHat: false,
            label: 'Warp Segreto -> 3-1!',
          }
        : undefined,
    extraExclude: world === 1 ? [[2, 2]] : undefined,
  };
}

// -------------------------------------------------------------------------
// Archetype B: "Tree Wave" (Symmetric stepped garden with roaming Nasty Trees)
// -------------------------------------------------------------------------
function archTreeWave(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  // Open courtyard pits creating crisp tree-dodging lanes
  rectT(tiles, 5, 5, 6, 6, 0, 0);
  rectT(tiles, 9, 5, 10, 6, 0, 0);
  rectT(tiles, 5, 9, 6, 10, 0, 0);
  rectT(tiles, 9, 9, 10, 10, 0, 0);
  // Outer back ramparts
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.15, 2.4);
  // Elevated central cross island (h=2.0)
  rectT(tiles, 7, 3, 8, 12, 1, 2.0);
  rectT(tiles, 3, 7, 12, 8, 1, 2.0);
  // Ramp bridges to cross
  setT(tiles, 7, 13, 3, 1.0, 1.0);
  setT(tiles, 8, 13, 3, 1.0, 1.0);
  setT(tiles, 7, 2, 2, 1.0, 1.0);
  setT(tiles, 2, 7, 4, 1.0, 1.0);
  setT(tiles, 13, 7, 5, 1.0, 1.0);
  // Corner raised watch pedestals
  rectT(tiles, 2, 2, 4, 4, 1, 1.75);
  setT(tiles, 4, 4, 2, 1.0, 0.75);
  rectT(tiles, 11, 2, 13, 4, 1, 1.75);
  setT(tiles, 11, 4, 2, 1.0, 0.75);
  // Front corner turret
  setT(tiles, 14, 14, 7, 1.0, 1.6, 2);

  return {
    name: 'Tree Wave',
    subtitle: 'Salta gli Alberi Malvagi per stordirli',
    tiles,
    spawn: { gx: 12, gz: 12 },
    elevators: [],
    tunnels: [{ ax: 3, az: 12, bx: 12, bz: 2 }],
    hatSpawn: { gx: 7, gz: 7 },
    honeySpawn: { gx: 3, gz: 3 },
    gemPattern: 'cross',
  };
}

// -------------------------------------------------------------------------
// Archetype C: "Doomsdome" (Stepped octagonal pyramid dome!)
// -------------------------------------------------------------------------
function archDoomsdome(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.25, 2.75);
  // Tier 2 octagonal base
  rectT(tiles, 3, 3, 12, 12, 1, 1.75);
  // Tier 3 dome ring
  rectT(tiles, 5, 5, 10, 10, 1, 2.5);
  // Tier 4 golden summit
  rectT(tiles, 6, 6, 9, 9, 1, 3.25);
  setT(tiles, 7, 7, 1, 3.75);
  setT(tiles, 8, 7, 1, 3.75);
  setT(tiles, 7, 8, 1, 3.75);
  setT(tiles, 8, 8, 1, 3.75);
  // Cardinal staircase ramps ascending the dome!
  rectT(tiles, 7, 13, 8, 13, 3, 1.0, 0.75);
  rectT(tiles, 7, 11, 8, 11, 3, 1.75, 0.75);
  rectT(tiles, 7, 9, 8, 9, 3, 2.5, 0.75); // to 3.25
  setT(tiles, 2, 7, 4, 1.0, 0.75);
  setT(tiles, 4, 7, 4, 1.75, 0.75);
  setT(tiles, 13, 8, 5, 1.0, 0.75);
  setT(tiles, 11, 8, 5, 1.75, 0.75);
  setT(tiles, 7, 2, 2, 1.0, 0.75);
  setT(tiles, 8, 4, 2, 1.75, 0.75);
  // Elevator flanking east terrace
  setT(tiles, 13, 5, 13, 1.0);
  setT(tiles, 12, 5, 1, 2.5);
  // Decorative side battlements
  setT(tiles, 14, 14, 7, 1.0, 1.8, 2);

  return {
    name: 'Doomsdome',
    subtitle: 'La grande cupola a gradoni con ascensore',
    tiles,
    spawn: { gx: 7, gz: 14 },
    elevators: [{ gx: 13, gz: 5, lowY: 1.0, highY: 2.5, speed: 1.35, phase: 0 }],
    tunnels: [],
    hatSpawn: { gx: 7, gz: 7 },
    honeySpawn: { gx: 2, gz: 12 },
    gemPattern: 'pyramid',
  };
}

// -------------------------------------------------------------------------
// Archetype D: "Berthilda's Castle" (Wave -4 Witch & Steaming Cauldron!)
// -------------------------------------------------------------------------
function archWitchCastle(world: number): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.6, 3.0);
  // Dramatic twin castle wings framing the central cauldron pit
  rectT(tiles, 2, 2, 6, 6, 1, 2.25);
  rectT(tiles, 9, 2, 13, 6, 1, 2.25);
  // Rear high battlements linking both wings
  rectT(tiles, 6, 2, 9, 3, 8, 2.25);
  // Central sunken courtyard holding Berthilda's boiling cauldron!
  rectT(tiles, 6, 6, 9, 9, 1, 1.0);
  setT(tiles, 7, 7, 12, 1.0, 0.5, 1);
  // Stepped bridge ramps up to both wings
  setT(tiles, 4, 7, 3, 1.0, 1.25);
  setT(tiles, 11, 7, 3, 1.0, 1.25);
  // Twin side elevators flanking the arena
  setT(tiles, 2, 10, 13, 1.0);
  setT(tiles, 13, 10, 13, 1.0);
  // Elevated front balcony
  rectT(tiles, 5, 11, 10, 13, 1, 1.75);
  setT(tiles, 4, 12, 4, 1.0, 0.75);
  setT(tiles, 11, 12, 5, 1.0, 0.75);
  setT(tiles, 7, 10, 2, 1.0, 0.75);
  setT(tiles, 8, 10, 2, 1.0, 0.75);
  // Corner fortress turrets
  setT(tiles, 14, 14, 7, 1.0, 2.0, 2);
  setT(tiles, 14, 1, 7, 1.0, 3.0, 2);
  setT(tiles, 1, 14, 7, 1.0, 2.4, 2);

  return {
    name: `Castello di Berthilda ${world}`,
    subtitle: 'Prendi il Cappello Magico per scacciare la Strega',
    tiles,
    spawn: { gx: 7, gz: 13 },
    elevators: [
      { gx: 2, gz: 10, lowY: 1.0, highY: 2.25, speed: 1.4, phase: 0 },
      { gx: 13, gz: 10, lowY: 1.0, highY: 2.25, speed: 1.4, phase: Math.PI },
    ],
    tunnels: [{ ax: 3, az: 3, bx: 12, bz: 3 }],
    cauldron: { gx: 7, gz: 7 },
    hatSpawn: { gx: 12, gz: 4 },
    honeySpawn: { gx: 3, gz: 13 },
    gemPattern: 'ring',
  };
}

// -------------------------------------------------------------------------
// Archetype E: "Hidden Ramp" (Classic 2-1, 3-1 warp, 4-3!)
// -------------------------------------------------------------------------
function archHiddenRamp(world: number): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.4, 2.8);
  // Elevated eastern fortress wall deck (unreachable except via hidden ramp or elevator!)
  rectT(tiles, 10, 2, 14, 12, 1, 2.5);
  // Upper northern parapet
  rectT(tiles, 2, 2, 9, 5, 1, 2.5);
  // Secret glowing crystal Hidden Ramp leading up on the east & north!
  setT(tiles, 9, 7, 14, 1.0, 1.5, 2); // rises toward +X (into 10..14)
  setT(tiles, 9, 8, 14, 1.0, 1.5, 2);
  setT(tiles, 5, 6, 14, 1.0, 1.5, 1); // rises toward -Z (into 2..5)
  setT(tiles, 6, 6, 14, 1.0, 1.5, 1);
  // Inner sunken maze walls
  rectT(tiles, 4, 9, 5, 12, 6, 1.0, 0.9, 1);
  rectT(tiles, 7, 10, 7, 12, 6, 1.0, 0.9, 1);
  // Corner warp niche for Level 3-1 -> 5-1!
  if (world === 3) {
    setT(tiles, 13, 2, 11, 2.5, 0, 1);
  }
  // Tunnel connecting bottom-left courtyard to top bastion
  setT(tiles, 14, 14, 7, 1.0, 2.0, 2);

  return {
    name: 'Hidden Ramp',
    subtitle: world === 3 ? 'Rampa nascosta e Warp per il Livello 5' : 'Scopri le rampe di cristallo nascoste',
    tiles,
    spawn: { gx: 2, gz: 13 },
    elevators: [{ gx: 10, gz: 13, lowY: 1.0, highY: 2.5, speed: 1.35, phase: 0 }],
    tunnels: [{ ax: 2, az: 7, bx: 12, bz: 11 }],
    hatSpawn: { gx: 3, gz: 3 },
    honeySpawn: { gx: 12, gz: 6 },
    gemPattern: 'dense',
    warp:
      world === 3
        ? {
            gx: 13,
            gz: 2,
            targetStageIndex: 16, // 5-1
            requiresHat: true,
            label: 'Warp Segreto -> 5-1!',
          }
        : undefined,
    extraExclude: world === 3 ? [[13, 2]] : undefined,
  };
}

// -------------------------------------------------------------------------
// Archetype F: "Crossroads" (Iconic 2-3 & 5-3 warp to 7-1!)
// -------------------------------------------------------------------------
function archCrossroads(world: number): BuiltLayout {
  const tiles = emptyGrid();
  // Floating cross bridges over shimmering crystal moat!
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  // Carve 4 dramatic moat quadrants leaving wide battlements & crossways
  rectT(tiles, 4, 4, 6, 6, 0, 0);
  rectT(tiles, 9, 4, 11, 6, 0, 0);
  rectT(tiles, 4, 9, 6, 11, 0, 0);
  rectT(tiles, 9, 9, 11, 11, 0, 0);
  // Back walls
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.3, 2.6);
  // Elevated central Crossroads junction (h=2.25)
  rectT(tiles, 6, 6, 9, 9, 1, 2.25);
  // High bridges radiating in 4 directions
  rectT(tiles, 7, 2, 8, 5, 8, 2.25);
  rectT(tiles, 7, 10, 8, 13, 8, 2.25);
  rectT(tiles, 2, 7, 5, 8, 8, 2.25);
  rectT(tiles, 10, 7, 13, 8, 8, 2.25);
  // Corner ramps connecting outer walkways to bridges
  setT(tiles, 7, 14, 3, 1.0, 1.25);
  setT(tiles, 8, 14, 3, 1.0, 1.25);
  setT(tiles, 14, 7, 5, 1.0, 1.25);
  setT(tiles, 2, 6, 2, 1.0, 1.25);
  // Corner warp pad in 5-3!
  if (world === 5) {
    setT(tiles, 2, 2, 11, 1.0, 0, 1);
  }
  setT(tiles, 14, 14, 7, 1.0, 1.7, 2);

  return {
    name: 'Crossroads',
    subtitle: world === 5 ? 'Incrocio sospeso — salta in alto a sinistra!' : 'Ponti sospesi sul fossato a specchio',
    tiles,
    spawn: { gx: 12, gz: 13 },
    elevators: [
      { gx: 3, gz: 12, lowY: 1.0, highY: 2.25, speed: 1.5, phase: 0 },
      { gx: 12, gz: 3, lowY: 1.0, highY: 2.25, speed: 1.5, phase: 1.5 },
    ],
    tunnels: [{ ax: 2, az: 13, bx: 13, bz: 2 }],
    hatSpawn: { gx: 7, gz: 7 },
    honeySpawn: { gx: 3, gz: 2 },
    gemPattern: 'all',
    warp:
      world === 5
        ? {
            gx: 2,
            gz: 2,
            targetStageIndex: 24, // 7-1
            requiresHat: false,
            label: 'Warp Segreto -> 7-1!',
          }
        : undefined,
    extraExclude: world === 5 ? [[2, 2]] : undefined,
  };
}

// -------------------------------------------------------------------------
// Archetype G: "Scala a Spirale" (Ascending helical stone rampart!)
// -------------------------------------------------------------------------
function archSpiral(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.35, 2.7);
  // Outer ring (h=1.0) -> Mid ring (h=2.0) -> Inner ring (h=3.0) -> Summit (h=4.0)
  rectT(tiles, 3, 3, 12, 12, 1, 1.75);
  rectT(tiles, 5, 5, 10, 10, 1, 2.5);
  rectT(tiles, 7, 7, 8, 8, 1, 3.25);
  // Helical ramps winding clockwise upward
  setT(tiles, 3, 13, 3, 1.0, 0.75);
  setT(tiles, 4, 13, 3, 1.0, 0.75);
  setT(tiles, 13, 4, 5, 1.0, 0.75);
  setT(tiles, 11, 5, 4, 1.75, 0.75);
  setT(tiles, 5, 10, 5, 1.75, 0.75);
  setT(tiles, 6, 7, 4, 2.5, 0.75);
  setT(tiles, 9, 8, 5, 2.5, 0.75);
  // Inner decorative arches
  setT(tiles, 3, 3, 6, 1.75, 1.2, 1);
  setT(tiles, 12, 12, 6, 1.75, 1.2, 1);
  setT(tiles, 14, 14, 7, 1.0, 1.8, 2);

  return {
    name: 'Spirale di Cristallo',
    subtitle: 'Sali lungo la torre elicoidale',
    tiles,
    spawn: { gx: 12, gz: 13 },
    elevators: [{ gx: 12, gz: 3, lowY: 1.75, highY: 3.25, speed: 1.4, phase: 0.4 }],
    tunnels: [{ ax: 2, az: 12, bx: 7, bz: 7 }],
    hatSpawn: { gx: 4, gz: 4 },
    honeySpawn: { gx: 11, gz: 11 },
    gemPattern: 'spiral',
  };
}

// -------------------------------------------------------------------------
// Archetype H: "Torre delle Api" (Twin high towers & canyon bridge)
// -------------------------------------------------------------------------
function archTwinTowers(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  // Moat trench cutting through the middle!
  rectT(tiles, 7, 2, 8, 13, 0, 0);
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.4, 2.6);
  // Twin tall fortresses
  rectT(tiles, 2, 3, 6, 7, 1, 2.5);
  rectT(tiles, 9, 3, 13, 7, 1, 2.5);
  rectT(tiles, 2, 9, 6, 13, 1, 1.75);
  rectT(tiles, 9, 9, 13, 13, 1, 1.75);
  // Linking arches across the chasm
  rectT(tiles, 7, 4, 8, 5, 8, 2.5);
  rectT(tiles, 7, 10, 8, 11, 8, 1.75);
  // Ramps up both sides
  setT(tiles, 4, 8, 3, 1.75, 0.75);
  setT(tiles, 11, 8, 3, 1.75, 0.75);
  setT(tiles, 4, 14, 3, 1.0, 0.75);
  setT(tiles, 11, 14, 3, 1.0, 0.75);
  // Corner towers
  setT(tiles, 14, 14, 7, 1.0, 1.9, 2);

  return {
    name: 'Torri Gemelle',
    subtitle: 'Ponti sospesi sul canyon centrale',
    tiles,
    spawn: { gx: 4, gz: 12 },
    elevators: [{ gx: 7, gz: 7, lowY: 1.0, highY: 2.5, speed: 1.6, phase: 0 }],
    tunnels: [{ ax: 2, az: 5, bx: 13, bz: 12 }],
    hatSpawn: { gx: 11, gz: 4 },
    honeySpawn: { gx: 4, gz: 4 },
    gemPattern: 'checker',
  };
}

// -------------------------------------------------------------------------
// Archetype I: "Labirinto Gemmato" (Rich corridor maze with corner tunnels)
// -------------------------------------------------------------------------
function archMaze(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.25);
  rimWalls(tiles, 1, 1, 14, 14, 1.25, 1.25, 2.6);
  // Authentic maze battlements (always wide 2-tile or looped escapes!)
  rectT(tiles, 3, 3, 5, 3, 6, 1.25, 0.9, 1);
  rectT(tiles, 3, 4, 3, 6, 6, 1.25, 0.9, 1);
  rectT(tiles, 10, 3, 12, 3, 6, 1.25, 0.9, 1);
  rectT(tiles, 12, 4, 12, 6, 6, 1.25, 0.9, 1);
  rectT(tiles, 6, 6, 9, 6, 6, 1.25, 0.9, 1);
  rectT(tiles, 3, 10, 5, 10, 6, 1.25, 0.9, 1);
  rectT(tiles, 10, 10, 12, 10, 6, 1.25, 0.9, 1);
  rectT(tiles, 7, 10, 8, 12, 1, 2.25);
  setT(tiles, 7, 9, 3, 1.25, 1.0);
  setT(tiles, 8, 9, 3, 1.25, 1.0);
  setT(tiles, 7, 13, 2, 1.25, 1.0);
  // Raised corner bastions
  rectT(tiles, 4, 4, 5, 5, 1, 2.0);
  setT(tiles, 5, 6, 3, 1.25, 0.75);
  rectT(tiles, 10, 4, 11, 5, 1, 2.0);
  setT(tiles, 10, 6, 3, 1.25, 0.75);
  setT(tiles, 14, 14, 7, 1.25, 1.5, 2);

  return {
    name: 'Labirinto Gemmato',
    subtitle: 'Usa i tunnel laterali per sfuggire ai nemici',
    tiles,
    spawn: { gx: 2, gz: 13 },
    elevators: [],
    tunnels: [
      { ax: 2, az: 2, bx: 13, bz: 13 },
      { ax: 13, az: 2, bx: 2, bz: 8 },
    ],
    hatSpawn: { gx: 7, gz: 4 },
    honeySpawn: { gx: 13, gz: 8 },
    gemPattern: 'dense',
  };
}

// -------------------------------------------------------------------------
// Archetype J: "Piazza degli Scheletri" (Sunken courtyard surrounded by ring)
// -------------------------------------------------------------------------
function archSkeletonPlaza(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 2.0);
  rimWalls(tiles, 1, 1, 14, 14, 2.0, 1.25, 2.6);
  // Sunken marble arena in the center (h=1.0)
  rectT(tiles, 4, 4, 11, 11, 1, 1.0);
  // Central altar island (h=2.5)
  rectT(tiles, 6, 6, 9, 9, 1, 2.5);
  // Ramps descending from outer ring into sunken arena
  rectT(tiles, 7, 3, 8, 3, 2, 1.0, 1.0);
  rectT(tiles, 7, 12, 8, 12, 3, 1.0, 1.0);
  rectT(tiles, 3, 7, 3, 8, 5, 1.0, 1.0);
  rectT(tiles, 12, 7, 12, 8, 4, 1.0, 1.0);
  // Ramps up from arena to altar
  setT(tiles, 7, 10, 3, 1.0, 1.5);
  setT(tiles, 7, 5, 2, 1.0, 1.5);
  setT(tiles, 14, 14, 7, 2.0, 1.4, 2);

  return {
    name: 'Piazza degli Scheletri',
    subtitle: 'Arena ribassata con altare centrale',
    tiles,
    spawn: { gx: 13, gz: 13 },
    elevators: [
      { gx: 5, gz: 7, lowY: 1.0, highY: 2.5, speed: 1.5, phase: 0 },
      { gx: 10, gz: 8, lowY: 1.0, highY: 2.5, speed: 1.5, phase: 2.0 },
    ],
    tunnels: [],
    hatSpawn: { gx: 7, gz: 7 },
    honeySpawn: { gx: 2, gz: 2 },
    gemPattern: 'ring',
  };
}

// -------------------------------------------------------------------------
// Archetype K: "Finale Imperiale 10-1" (Grand multi-tier Crystal Fortress!)
// -------------------------------------------------------------------------
function archFinalCastle(): BuiltLayout {
  const tiles = emptyGrid();
  rectT(tiles, 1, 1, 14, 14, 1, 1.0);
  rimWalls(tiles, 1, 1, 14, 14, 1.0, 1.8, 3.8);
  // Outer moat accents
  rectT(tiles, 3, 12, 4, 13, 0, 0);
  rectT(tiles, 11, 12, 12, 13, 0, 0);
  // Grand stepped imperial tiers
  rectT(tiles, 2, 2, 13, 10, 1, 1.75);
  rectT(tiles, 4, 3, 11, 9, 1, 2.5);
  rectT(tiles, 5, 4, 10, 7, 1, 3.25);
  rectT(tiles, 6, 5, 9, 6, 1, 4.0);
  // Grand twin staircases
  rectT(tiles, 6, 11, 9, 11, 3, 1.0, 0.75);
  rectT(tiles, 6, 10, 9, 10, 3, 1.75, 0.75);
  rectT(tiles, 7, 8, 8, 8, 3, 2.5, 0.75);
  setT(tiles, 7, 7, 3, 3.25, 0.75);
  setT(tiles, 8, 7, 3, 3.25, 0.75);
  // Hidden side ramps
  setT(tiles, 3, 6, 14, 1.75, 1.5, 2);
  setT(tiles, 12, 6, 14, 1.75, 1.5, 3);
  // Imperial corner spires
  setT(tiles, 14, 14, 7, 1.0, 2.8, 2);
  setT(tiles, 1, 14, 7, 1.0, 2.8, 2);
  setT(tiles, 14, 1, 7, 1.0, 3.8, 2);

  return {
    name: 'Castello Imperiale',
    subtitle: 'La prova finale: nessun Cappello Magico!',
    tiles,
    spawn: { gx: 7, gz: 14 },
    elevators: [
      { gx: 2, gz: 11, lowY: 1.0, highY: 2.5, speed: 1.65, phase: 0 },
      { gx: 13, gz: 11, lowY: 1.0, highY: 2.5, speed: 1.65, phase: Math.PI },
    ],
    tunnels: [{ ax: 3, az: 3, bx: 12, bz: 3 }],
    // Level 10-1 authentically has NO magic hat — honey pot priority!
    honeySpawn: { gx: 7, gz: 5 },
    gemPattern: 'all',
  };
}

// =========================================================================
// Build ALL 37 AUTHENTIC STAGES (1-1 through 9-4 + 10-1 Finale!)
// =========================================================================
function buildAllStages(): CastleStageDef[] {
  const stages: CastleStageDef[] = [];
  let idx = 0;

  for (let world = 1; world <= 10; world++) {
    const theme = WORLD_THEMES[world - 1];
    const maxWave = world === 10 ? 1 : 4;

    for (let wave = 1; wave <= maxWave; wave++) {
      let layout: BuiltLayout;

      if (world === 10) {
        layout = archFinalCastle();
      } else if (wave === 4) {
        layout = archWitchCastle(world);
      } else if (world === 1) {
        if (wave === 1) layout = archBallWave(world);
        else if (wave === 2) layout = archTreeWave();
        else layout = archDoomsdome();
      } else if (world === 2) {
        if (wave === 1) layout = archHiddenRamp(world);
        else if (wave === 2) layout = archMaze();
        else layout = archCrossroads(world);
      } else if (world === 3) {
        if (wave === 1) layout = archHiddenRamp(world);
        else if (wave === 2) layout = archSpiral();
        else layout = archTwinTowers();
      } else if (world === 4) {
        if (wave === 1) layout = archSkeletonPlaza();
        else if (wave === 2) layout = archBallWave(world);
        else layout = archHiddenRamp(world);
      } else if (world === 5) {
        if (wave === 1) layout = archSpiral();
        else if (wave === 2) layout = archMaze();
        else layout = archCrossroads(world);
      } else if (world === 6) {
        if (wave === 1) layout = archTwinTowers();
        else if (wave === 2) layout = archDoomsdome();
        else layout = archSkeletonPlaza();
      } else if (world === 7) {
        if (wave === 1) layout = archMaze();
        else if (wave === 2) layout = archTreeWave();
        else layout = archSpiral();
      } else if (world === 8) {
        if (wave === 1) layout = archCrossroads(world);
        else if (wave === 2) layout = archTwinTowers();
        else layout = archDoomsdome();
      } else {
        // World 9 (hat transforms into Crystal Ball!)
        if (wave === 1) layout = archHiddenRamp(world);
        else if (wave === 2) layout = archSkeletonPlaza();
        else layout = archMaze();
      }

      // Stamp tunnel portal tile types (9=A, 10=B) so raytracer draws glowing doorways!
      for (const tn of layout.tunnels) {
        const ta = layout.tiles[tn.az * GRID_SIZE + tn.ax];
        if (ta && isWalkableTile(ta)) {
          layout.tiles[tn.az * GRID_SIZE + tn.ax] = {
            ...ta,
            type: 9,
            aux: 1,
          };
        }
        const tb = layout.tiles[tn.bz * GRID_SIZE + tn.bx];
        if (tb && isWalkableTile(tb)) {
          layout.tiles[tn.bz * GRID_SIZE + tn.bx] = {
            ...tb,
            type: 10,
            aux: 2,
          };
        }
      }

      // Compute excluded cells for gem placement
      const exclude = new Set<string>();
      for (const el of layout.elevators) exclude.add(`${el.gx}_${el.gz}`);
      for (const tn of layout.tunnels) {
        exclude.add(`${tn.ax}_${tn.az}`);
        exclude.add(`${tn.bx}_${tn.bz}`);
      }
      if (layout.cauldron) exclude.add(`${layout.cauldron.gx}_${layout.cauldron.gz}`);
      if (layout.hatSpawn) exclude.add(`${layout.hatSpawn.gx}_${layout.hatSpawn.gz}`);
      if (layout.honeySpawn) exclude.add(`${layout.honeySpawn.gx}_${layout.honeySpawn.gz}`);
      if (layout.extraExclude) {
        for (const [ex, ez] of layout.extraExclude) exclude.add(`${ex}_${ez}`);
      }

      const gems = populateGems(
        layout.tiles,
        world,
        wave,
        layout.spawn,
        exclude,
        layout.gemPattern
      );

      // Authentic escalating enemy roster per world & wave
      const spdScale = 1.0 + (world - 1) * 0.08 + (wave - 1) * 0.05;
      const enemies: EnemySpawn[] = [];

      if (world === 10) {
        enemies.push(
          { kind: 'crystalBall', x: 3.5, z: 3.5, speed: 3.0 * spdScale },
          { kind: 'crystalBall', x: 12.5, z: 3.5, speed: 2.8 * spdScale },
          { kind: 'nastyTree', x: 4.5, z: 9.5, speed: 1.9 * spdScale },
          { kind: 'skeleton', x: 11.5, z: 9.5, speed: 2.5 * spdScale },
          { kind: 'gemEater', x: 7.5, z: 2.5, speed: 2.1 * spdScale },
          { kind: 'witch', x: 7.5, z: 5.5, speed: 2.6 * spdScale }
        );
      } else if (wave === 4) {
        // Berthilda the Witch castle!
        enemies.push(
          { kind: 'witch', x: 7.5, z: 7.5, speed: 2.0 * spdScale },
          { kind: 'gemEater', x: 3.5, z: 4.5, speed: 1.75 * spdScale },
          { kind: 'crystalBall', x: 12.5, z: 4.5, speed: 2.2 * spdScale }
        );
        if (world >= 3) {
          enemies.push({ kind: 'nastyTree', x: 4.5, z: 10.5, speed: 1.65 * spdScale });
        }
        if (world >= 5) {
          enemies.push({ kind: 'skeleton', x: 11.5, z: 11.5, speed: 2.1 * spdScale });
        }
      } else {
        // Normal arcade waves 1..3
        enemies.push({ kind: 'gemEater', x: 4.5, z: 3.5, speed: 1.7 * spdScale });
        enemies.push({ kind: 'crystalBall', x: 12.5, z: 3.5, speed: 2.1 * spdScale });
        if (wave >= 2 || world >= 2) {
          enemies.push({ kind: 'nastyTree', x: 3.5, z: 8.5, speed: 1.55 * spdScale });
        }
        if (world >= 3 && (wave === 3 || world >= 4)) {
          enemies.push({ kind: 'skeleton', x: 12.5, z: 9.5, speed: 2.0 * spdScale });
        }
        if (world >= 6) {
          enemies.push({ kind: 'gemEater', x: 9.5, z: 2.5, speed: 1.9 * spdScale });
        }
        if (world >= 8) {
          enemies.push({ kind: 'crystalBall', x: 2.5, z: 4.5, speed: 2.5 * spdScale });
        }
      }

      const code = `${world}-${wave}`;
      stages.push({
        index: idx,
        world,
        wave,
        code,
        name: layout.name,
        subtitle: layout.subtitle,
        isWitchCastle: wave === 4 || world === 10,
        tiles: layout.tiles,
        gems,
        spawn: layout.spawn,
        enemies,
        elevators: layout.elevators,
        tunnels: layout.tunnels,
        cauldron: layout.cauldron,
        hatSpawn: world === 10 ? undefined : layout.hatSpawn,
        hatBecomesBall: world === 9,
        honeySpawn: layout.honeySpawn,
        beeTime: Math.max(24, 52 - world * 2.4),
        warp: layout.warp,
        theme,
      });

      idx++;
    }
  }

  return stages;
}

export const CASTLE_STAGES: CastleStageDef[] = buildAllStages();
export const TOTAL_STAGES = CASTLE_STAGES.length; // Exactly 37 stages!
export const TOTAL_WORLDS = 10;

export function getFirstStageIndexOfWorld(world: number): number {
  const found = CASTLE_STAGES.findIndex((s) => s.world === world);
  return found >= 0 ? found : 0;
}

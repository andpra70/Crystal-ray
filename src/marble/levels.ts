export type TileType =
  | 0 // VOID
  | 1 // FLAT
  | 2 // SLOPE_N (low edge at -Z, high edge at +Z) -> rolls toward -Z
  | 3 // SLOPE_S (low edge at +Z, high edge at -Z) -> rolls toward +Z
  | 4 // SLOPE_W (low edge at -X, high edge at +X) -> rolls toward -X
  | 5 // SLOPE_E (low edge at +X, high edge at -X) -> rolls toward +X
  | 6 // BOOST (accelerates toward aux dir: 0=-Z, 1=+Z, 2=-X, 3=+X)
  | 7 // ICE (ultra-glossy, very low friction)
  | 8 // ACID (glowing animated hazard pool)
  | 9 // START
  | 10 // FINISH
  | 11 // WALL (raised solid block, top = h + slopeDrop)
  | 12 // BUMPER (spring cushion block)
  | 13 // CHECKPOINT
  | 14 // SAND (high friction amber grip)
  | 15; // BRIDGE (ornate flat narrow slab with subtle rail glow)

export interface TileData {
  type: TileType;
  /** Base height (for flat: surface height; for slope: LOW edge height; for wall: floor height below top) */
  h: number;
  /** For slopes: height rise from low to high edge; for walls: height above base `h` */
  rise: number;
  /** Aux byte: boost direction (0:-Z,1:+Z,2:-X,3:+X), variant, or rail mask */
  aux: number;
}

export interface EnemyDef {
  kind: 'steelie' | 'blackie';
  x: number;
  z: number;
  /** Patrol waypoints relative to spawn */
  patrolAx: number;
  patrolAz: number;
  patrolBx: number;
  patrolBz: number;
  speed: number;
  radius: number;
}

export interface SweeperDef {
  cx: number;
  cz: number;
  /** Base height of track surface beneath sweeper */
  baseY: number;
  /** Horizontal half-span of travel */
  spanX: number;
  spanZ: number;
  speed: number;
  phase: number;
  halfWidth: number;
  halfDepth: number;
  height: number;
}

export interface GemDef {
  x: number;
  z: number;
  color: [number, number, number];
}

export interface LevelTheme {
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  fogColor: [number, number, number];
  fogDensity: number;
  tileA: [number, number, number];
  tileB: [number, number, number];
  sideColor: [number, number, number];
  accentColor: [number, number, number];
  acidColor: [number, number, number];
  floorReflect: number;
  waterLevel: number;
  waterColor: [number, number, number];
}

export interface LevelDef {
  id: number;
  name: string;
  subtitle: string;
  timeLimit: number;
  parTime: number;
  width: number;
  depth: number;
  tiles: TileData[]; // length = width * depth, index = z * width + x
  start: { x: number; z: number; h: number };
  finish: { x: number; z: number; h: number };
  enemies: EnemyDef[];
  sweepers: SweeperDef[];
  gems: GemDef[];
  theme: LevelTheme;
}

export const TILE_MAX_H = 16.0;
export const TILE_MAX_RISE = 8.0;

// Texture packing: RGBA8 (width x depth)
// R,G = 16-bit base height (not needed to waste G on type? Better: R = h * (255/16), G = type, B = rise * (255/8), A = aux)
// Using exact multiples of 0.25 (or 0.5) ensures 0 quantization error with R = round(h * 16) -> step 0.0625!
// 16 * 16 = 256 -> byte 0..255 represents 0.0000 .. 15.9375 with step EXACTLY 1/16 (0.0625).
// B byte 0..255 represents 0.0000 .. 7.96875 with step EXACTLY 1/32 (0.03125).
// Thus integer/half/quarter/eighth heights and rises encode with ZERO floating-point error!
export function encodeLevelTexture(level: LevelDef): Uint8Array {
  const data = new Uint8Array(level.width * level.depth * 4);
  for (let i = 0; i < level.tiles.length; i++) {
    const t = level.tiles[i];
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

function makeGrid(width: number, depth: number): TileData[] {
  const arr: TileData[] = new Array(width * depth);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = { type: 0, h: 0, rise: 0, aux: 0 };
  }
  return arr;
}

function setTile(
  tiles: TileData[],
  w: number,
  d: number,
  x: number,
  z: number,
  type: TileType,
  h: number,
  rise = 0,
  aux = 0
) {
  if (x < 0 || x >= w || z < 0 || z >= d) return;
  tiles[z * w + x] = { type, h, rise, aux };
}

function fillRect(
  tiles: TileData[],
  w: number,
  d: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  type: TileType,
  h: number,
  rise = 0,
  aux = 0
) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      setTile(tiles, w, d, x, z, type, h, rise, aux);
    }
  }
}

export function getTileAt(level: LevelDef, gx: number, gz: number): TileData | null {
  if (gx < 0 || gx >= level.width || gz < 0 || gz >= level.depth) return null;
  return level.tiles[gz * level.width + gx];
}

export function isSolidTile(t: TileData | null): boolean {
  return t !== null && t.type !== 0 && t.type !== 11 && t.type !== 12;
}

export function getTileHeightAt(t: TileData, lx: number, lz: number): number {
  const u = Math.max(0, Math.min(1, lx));
  const v = Math.max(0, Math.min(1, lz));
  switch (t.type) {
    case 0:
      return -100;
    case 2: // SLOPE_N: low at v=0 (-Z), high at v=1 (+Z)
      return t.h + t.rise * v;
    case 3: // SLOPE_S: low at v=1 (+Z), high at v=0 (-Z)
      return t.h + t.rise * (1 - v);
    case 4: // SLOPE_W: low at u=0 (-X), high at u=1 (+X)
      return t.h + t.rise * u;
    case 5: // SLOPE_E: low at u=1 (+X), high at u=0 (-X)
      return t.h + t.rise * (1 - u);
    case 11: // WALL
    case 12: // BUMPER
      return t.h + t.rise;
    default:
      return t.h;
  }
}

export function getTileNormal(t: TileData): [number, number, number] {
  let nx = 0;
  let ny = 1;
  let nz = 0;
  switch (t.type) {
    case 2: // rises toward +Z -> normal tilts toward -Z
      nz = -t.rise;
      break;
    case 3: // rises toward -Z -> normal tilts toward +Z
      nz = t.rise;
      break;
    case 4: // rises toward +X -> normal tilts toward -X
      nx = -t.rise;
      break;
    case 5: // rises toward -X -> normal tilts toward +X
      nx = t.rise;
      break;
    default:
      return [0, 1, 0];
  }
  const len = Math.hypot(nx, ny, nz);
  return [nx / len, ny / len, nz / len];
}

export function sampleTrackHeight(
  level: LevelDef,
  wx: number,
  wz: number
): { h: number; tile: TileData | null; normal: [number, number, number] } {
  const gx = Math.floor(wx);
  const gz = Math.floor(wz);
  const tile = getTileAt(level, gx, gz);
  if (!tile || tile.type === 0) {
    return { h: -100, tile: null, normal: [0, 1, 0] };
  }
  const lx = wx - gx;
  const lz = wz - gz;
  return {
    h: getTileHeightAt(tile, lx, lz),
    tile,
    normal: getTileNormal(tile),
  };
}

// =========================================================================
// LEVEL 1: Pratica di Marmo (Sunlit Travertine & Terracotta Courtyard)
// Flow: starts at +Z (high), rolls downhill toward -Z (north) with wide curves!
// =========================================================================
function buildLevel1(): LevelDef {
  const w = 16;
  const d = 32;
  const tiles = makeGrid(w, d);

  // Start terrace at high altitude (z = 27..30, y = 7.0)
  fillRect(tiles, w, d, 5, 27, 10, 30, 1, 7.0);
  setTile(tiles, w, d, 7, 29, 9, 7.0);
  setTile(tiles, w, d, 8, 29, 9, 7.0);
  // Subtle decorative terracotta guard pillars
  setTile(tiles, w, d, 5, 30, 11, 7.0, 0.75, 1);
  setTile(tiles, w, d, 10, 30, 11, 7.0, 0.75, 1);

  // Ramp down north: z = 25..26 (drops 7.0 -> 5.0, 1.0 per tile)
  fillRect(tiles, w, d, 6, 26, 9, 26, 2, 6.0, 1.0);
  fillRect(tiles, w, d, 6, 25, 9, 25, 2, 5.0, 1.0);

  // Wide flat landing with first boost lane (z = 22..24, y = 5.0)
  fillRect(tiles, w, d, 5, 22, 10, 24, 1, 5.0);
  setTile(tiles, w, d, 7, 23, 6, 5.0, 0, 0); // boost north (-Z)
  setTile(tiles, w, d, 8, 23, 6, 5.0, 0, 0);

  // Gentle right turn terrace leading east (x = 9..13, z = 19..21)
  fillRect(tiles, w, d, 6, 19, 12, 21, 1, 5.0);
  // Ramp down east: x = 13 drops 5.0 -> 4.0
  fillRect(tiles, w, d, 11, 19, 12, 21, 5, 4.0, 1.0);
  fillRect(tiles, w, d, 12, 19, 12, 21, 1, 4.0);
  // Override cleanly so slope connects seamlessly:
  fillRect(tiles, w, d, 6, 19, 9, 21, 1, 5.0);
  fillRect(tiles, w, d, 10, 19, 10, 21, 5, 4.0, 1.0);
  fillRect(tiles, w, d, 11, 19, 13, 21, 1, 4.0);
  // Bumper cushions guiding the outer curve
  setTile(tiles, w, d, 13, 21, 12, 4.0, 0.75, 0);
  setTile(tiles, w, d, 5, 19, 11, 5.0, 0.5, 1);

  // Checkpoint north on east lane (z = 16..18, x = 11..13, y = 4.0)
  fillRect(tiles, w, d, 10, 15, 13, 18, 1, 4.0);
  setTile(tiles, w, d, 11, 17, 13, 4.0);
  setTile(tiles, w, d, 12, 17, 13, 4.0);

  // Broad west descent back to center (x = 3..9, z = 14..16)
  fillRect(tiles, w, d, 9, 14, 9, 16, 4, 3.5, 0.5);
  fillRect(tiles, w, d, 8, 14, 8, 16, 4, 3.0, 0.5);
  fillRect(tiles, w, d, 3, 13, 7, 16, 1, 3.0);
  // Sand strip along left edge for grip contrast
  fillRect(tiles, w, d, 3, 13, 3, 16, 14, 3.0);

  // Bridge straight north across open sky (x = 4..7, z = 9..12, y = 3.0)
  fillRect(tiles, w, d, 4, 9, 7, 12, 15, 3.0);
  // Optional fast side boost bridge on the right (x = 9..10, z = 10..12)
  fillRect(tiles, w, d, 6, 12, 9, 12, 15, 3.0);
  fillRect(tiles, w, d, 8, 9, 9, 11, 6, 3.0, 0, 0);

  // Final dual drop slope into Finish courtyard (z = 7..8 drops 3.0 -> 1.5)
  fillRect(tiles, w, d, 4, 8, 9, 8, 2, 2.25, 0.75);
  fillRect(tiles, w, d, 4, 7, 9, 7, 2, 1.5, 0.75);

  // Grand Finish courtyard (x = 4..10, z = 2..6, y = 1.5)
  fillRect(tiles, w, d, 4, 2, 10, 6, 1, 1.5);
  // Two glossy corner columns
  setTile(tiles, w, d, 4, 2, 11, 1.5, 1.5, 1);
  setTile(tiles, w, d, 10, 2, 11, 1.5, 1.5, 1);
  // Checkered Finish goal pad
  fillRect(tiles, w, d, 6, 3, 8, 4, 10, 1.5);

  return {
    id: 1,
    name: 'Pratica di Marmo',
    subtitle: 'Rampe solari e primo slancio',
    timeLimit: 55,
    parTime: 26,
    width: w,
    depth: d,
    tiles,
    start: { x: 8.0, z: 29.5, h: 7.0 },
    finish: { x: 7.5, z: 4.0, h: 1.5 },
    enemies: [
      {
        kind: 'steelie',
        x: 7.5,
        z: 5.8,
        patrolAx: 4.8,
        patrolAz: 5.6,
        patrolBx: 9.8,
        patrolBz: 5.6,
        speed: 2.3,
        radius: 0.44,
      },
    ],
    sweepers: [],
    gems: [
      { x: 8.0, z: 25.5, color: [1.0, 0.78, 0.18] },
      { x: 8.0, z: 20.5, color: [0.18, 0.88, 1.0] },
      { x: 12.0, z: 16.0, color: [1.0, 0.28, 0.42] },
      { x: 9.0, z: 10.5, color: [1.0, 0.78, 0.18] },
      { x: 5.5, z: 10.5, color: [0.22, 0.95, 0.56] },
    ],
    theme: {
      skyTop: [0.18, 0.46, 0.84],
      skyHorizon: [0.76, 0.86, 0.96],
      sunDir: [-0.52, 0.68, -0.52],
      sunColor: [1.22, 1.12, 0.92],
      fogColor: [0.68, 0.80, 0.92],
      fogDensity: 0.011,
      tileA: [0.90, 0.86, 0.78],
      tileB: [0.76, 0.69, 0.58],
      sideColor: [0.62, 0.34, 0.22],
      accentColor: [0.96, 0.64, 0.18],
      acidColor: [0.15, 0.92, 0.36],
      floorReflect: 0.26,
      waterLevel: -2.0,
      waterColor: [0.06, 0.26, 0.48],
    },
  };
}

// =========================================================================
// LEVEL 2: Piste di Ghiaccio (Alpine Mirror-Crystal Glacier)
// =========================================================================
function buildLevel2(): LevelDef {
  const w = 16;
  const d = 32;
  const tiles = makeGrid(w, d);

  // Start summit (x = 5..10, z = 28..30, y = 9.0)
  fillRect(tiles, w, d, 5, 28, 10, 30, 1, 9.0);
  setTile(tiles, w, d, 7, 29, 9, 9.0);
  setTile(tiles, w, d, 8, 29, 9, 9.0);

  // Steep mirror-ice drop chute (z = 24..27, drops 9.0 -> 6.0)
  fillRect(tiles, w, d, 6, 27, 9, 27, 2, 8.25, 0.75);
  fillRect(tiles, w, d, 6, 26, 9, 26, 2, 7.5, 0.75);
  fillRect(tiles, w, d, 6, 25, 9, 25, 2, 6.75, 0.75);
  fillRect(tiles, w, d, 6, 24, 9, 24, 2, 6.0, 0.75);

  // Wide glacier skating plaza with bumper islands (z = 19..23, y = 6.0)
  fillRect(tiles, w, d, 3, 19, 12, 23, 7, 6.0);
  setTile(tiles, w, d, 6, 21, 12, 6.0, 0.75, 0);
  setTile(tiles, w, d, 9, 21, 12, 6.0, 0.75, 0);
  setTile(tiles, w, d, 3, 19, 11, 6.0, 0.75, 1);
  setTile(tiles, w, d, 12, 19, 11, 6.0, 0.75, 1);

  // Twin parallel paths: Left narrow ice turbo lane vs Right wide safe stone terrace
  // Left path (x = 3..4, z = 11..18)
  fillRect(tiles, w, d, 3, 15, 4, 18, 7, 6.0);
  fillRect(tiles, w, d, 3, 14, 4, 14, 2, 5.0, 1.0);
  fillRect(tiles, w, d, 3, 13, 4, 13, 2, 4.0, 1.0);
  fillRect(tiles, w, d, 3, 11, 4, 12, 6, 4.0, 0, 0);

  // Right path (x = 9..12, z = 11..18) with checkpoint
  fillRect(tiles, w, d, 9, 16, 12, 18, 1, 6.0);
  setTile(tiles, w, d, 10, 17, 13, 6.0);
  setTile(tiles, w, d, 11, 17, 13, 6.0);
  fillRect(tiles, w, d, 9, 15, 12, 15, 2, 5.0, 1.0);
  fillRect(tiles, w, d, 9, 14, 12, 14, 2, 4.0, 1.0);
  fillRect(tiles, w, d, 9, 11, 12, 13, 7, 4.0);

  // Central bridge joining both paths (x = 3..12, z = 9..10, y = 4.0)
  fillRect(tiles, w, d, 3, 9, 12, 10, 15, 4.0);
  setTile(tiles, w, d, 7, 10, 13, 4.0);
  setTile(tiles, w, d, 8, 10, 13, 4.0);

  // Ice descent ramp to finish (x = 5..10, z = 6..8, drops 4.0 -> 2.0)
  fillRect(tiles, w, d, 5, 8, 10, 8, 2, 3.25, 0.75);
  fillRect(tiles, w, d, 5, 7, 10, 7, 2, 2.5, 0.75);
  fillRect(tiles, w, d, 5, 6, 10, 6, 2, 2.0, 0.5);

  // Finish crystal sanctuary (x = 4..11, z = 2..5, y = 2.0)
  fillRect(tiles, w, d, 4, 2, 11, 5, 7, 2.0);
  fillRect(tiles, w, d, 6, 3, 9, 4, 10, 2.0);
  setTile(tiles, w, d, 4, 2, 11, 2.0, 1.6, 1);
  setTile(tiles, w, d, 11, 2, 11, 2.0, 1.6, 1);

  return {
    id: 2,
    name: 'Piste di Ghiaccio',
    subtitle: 'Cristallo a specchio e corsie doppie',
    timeLimit: 65,
    parTime: 30,
    width: w,
    depth: d,
    tiles,
    start: { x: 8.0, z: 29.5, h: 9.0 },
    finish: { x: 8.0, z: 3.8, h: 2.0 },
    enemies: [
      {
        kind: 'steelie',
        x: 5.5,
        z: 20.0,
        patrolAx: 4.0,
        patrolAz: 20.0,
        patrolBx: 11.5,
        patrolBz: 20.0,
        speed: 2.8,
        radius: 0.44,
      },
      {
        kind: 'steelie',
        x: 10.5,
        z: 12.2,
        patrolAx: 9.5,
        patrolAz: 12.2,
        patrolBx: 12.0,
        patrolBz: 12.2,
        speed: 2.6,
        radius: 0.44,
      },
    ],
    sweepers: [
      {
        cx: 7.5,
        cz: 9.7,
        baseY: 4.0,
        spanX: 3.6,
        spanZ: 0.0,
        speed: 1.9,
        phase: 0.0,
        halfWidth: 0.9,
        halfDepth: 0.35,
        height: 0.95,
      },
    ],
    gems: [
      { x: 8.0, z: 22.5, color: [0.35, 0.92, 1.0] },
      { x: 4.0, z: 16.5, color: [1.0, 0.85, 0.25] },
      { x: 4.0, z: 12.0, color: [1.0, 0.30, 0.65] },
      { x: 11.0, z: 12.5, color: [0.35, 0.92, 1.0] },
      { x: 8.0, z: 7.2, color: [1.0, 0.85, 0.25] },
      { x: 5.0, z: 4.2, color: [0.42, 0.98, 0.72] },
    ],
    theme: {
      skyTop: [0.06, 0.14, 0.34],
      skyHorizon: [0.56, 0.78, 0.98],
      sunDir: [0.42, 0.56, -0.71],
      sunColor: [1.08, 1.18, 1.32],
      fogColor: [0.48, 0.68, 0.88],
      fogDensity: 0.011,
      tileA: [0.78, 0.88, 0.96],
      tileB: [0.52, 0.66, 0.82],
      sideColor: [0.22, 0.34, 0.54],
      accentColor: [0.22, 0.84, 1.0],
      acidColor: [0.15, 0.92, 0.45],
      floorReflect: 0.46,
      waterLevel: -2.0,
      waterColor: [0.04, 0.16, 0.34],
    },
  };
}

// =========================================================================
// LEVEL 3: Cittadella d'Acido (Sunset Bronze & Emerald Alchemy Fortress)
// =========================================================================
function buildLevel3(): LevelDef {
  const w = 16;
  const d = 32;
  const tiles = makeGrid(w, d);

  // Fortress start (x = 5..10, z = 28..30, y = 8.5)
  fillRect(tiles, w, d, 5, 28, 10, 30, 1, 8.5);
  setTile(tiles, w, d, 7, 29, 9, 8.5);
  setTile(tiles, w, d, 8, 29, 9, 8.5);

  // Acid moat gauntlet with central narrow stone runway (z = 22..27, y = 8.5 -> 7.0)
  fillRect(tiles, w, d, 4, 27, 11, 27, 2, 7.75, 0.75);
  fillRect(tiles, w, d, 4, 26, 11, 26, 2, 7.0, 0.75);
  fillRect(tiles, w, d, 4, 22, 11, 25, 8, 7.0); // Emerald acid pools!
  // Raised safe basalt islands & center walkway
  fillRect(tiles, w, d, 7, 22, 8, 25, 1, 7.0);
  setTile(tiles, w, d, 5, 24, 1, 7.0);
  setTile(tiles, w, d, 10, 23, 1, 7.0);
  // Subtle boost strip right through center!
  setTile(tiles, w, d, 7, 23, 6, 7.0, 0, 0);
  setTile(tiles, w, d, 8, 23, 6, 7.0, 0, 0);

  // Eastern descent & bumper terrace (x = 7..13, z = 18..21)
  fillRect(tiles, w, d, 6, 18, 12, 21, 1, 7.0);
  fillRect(tiles, w, d, 10, 18, 11, 21, 5, 6.0, 1.0); // oops let's make seamless west-to-east:
  fillRect(tiles, w, d, 6, 18, 9, 21, 1, 7.0);
  fillRect(tiles, w, d, 10, 18, 10, 21, 5, 6.0, 1.0);
  fillRect(tiles, w, d, 11, 18, 13, 21, 1, 6.0);
  setTile(tiles, w, d, 13, 20, 12, 6.0, 0.85, 0);
  setTile(tiles, w, d, 13, 19, 12, 6.0, 0.85, 0);
  setTile(tiles, w, d, 12, 18, 13, 6.0); // Checkpoint

  // Narrow bronze ridge south-to-north on the east then diagonal sweep west (z = 12..17)
  fillRect(tiles, w, d, 11, 14, 12, 17, 15, 6.0);
  fillRect(tiles, w, d, 10, 14, 10, 16, 4, 5.25, 0.75);
  fillRect(tiles, w, d, 9, 14, 9, 16, 4, 4.5, 0.75);
  fillRect(tiles, w, d, 3, 12, 8, 16, 1, 4.5);
  // Acid pits etched inside the arena!
  setTile(tiles, w, d, 5, 14, 8, 4.5);
  setTile(tiles, w, d, 6, 14, 8, 4.5);
  setTile(tiles, w, d, 3, 13, 14, 4.5);
  setTile(tiles, w, d, 3, 14, 14, 4.5);
  setTile(tiles, w, d, 7, 12, 13, 4.5); // Checkpoint 2

  // Steep dual drop ramps flanking a glowing acid waterfall channel (z = 7..11)
  fillRect(tiles, w, d, 4, 11, 5, 11, 2, 3.75, 0.75);
  fillRect(tiles, w, d, 4, 10, 5, 10, 2, 3.0, 0.75);
  fillRect(tiles, w, d, 4, 8, 5, 9, 1, 3.0);

  fillRect(tiles, w, d, 8, 11, 9, 11, 2, 3.75, 0.75);
  fillRect(tiles, w, d, 8, 10, 9, 10, 2, 3.0, 0.75);
  fillRect(tiles, w, d, 8, 8, 9, 9, 6, 3.0, 0, 0);

  // Center acid channel for dramatic emerald reflection
  fillRect(tiles, w, d, 6, 8, 7, 11, 8, 2.5);

  // Final drop & fortress finish ring (z = 2..7, drops 3.0 -> 2.0)
  fillRect(tiles, w, d, 4, 7, 9, 7, 2, 2.0, 1.0);
  fillRect(tiles, w, d, 3, 2, 11, 6, 1, 2.0);
  setTile(tiles, w, d, 3, 5, 8, 2.0);
  setTile(tiles, w, d, 11, 5, 8, 2.0);
  fillRect(tiles, w, d, 6, 3, 8, 4, 10, 2.0);
  setTile(tiles, w, d, 3, 2, 11, 2.0, 1.8, 1);
  setTile(tiles, w, d, 11, 2, 11, 2.0, 1.8, 1);

  return {
    id: 3,
    name: "Cittadella d'Acido",
    subtitle: 'Pozze smeraldo, presse mobili e Blackie',
    timeLimit: 75,
    parTime: 35,
    width: w,
    depth: d,
    tiles,
    start: { x: 8.0, z: 29.5, h: 8.5 },
    finish: { x: 7.5, z: 3.8, h: 2.0 },
    enemies: [
      {
        kind: 'blackie',
        x: 5.5,
        z: 15.8,
        patrolAx: 4.2,
        patrolAz: 15.5,
        patrolBx: 7.8,
        patrolBz: 13.2,
        speed: 3.6,
        radius: 0.45,
      },
      {
        kind: 'steelie',
        x: 8.5,
        z: 5.5,
        patrolAx: 4.5,
        patrolAz: 5.5,
        patrolBx: 10.0,
        patrolBz: 5.5,
        speed: 3.1,
        radius: 0.44,
      },
    ],
    sweepers: [
      {
        cx: 7.8,
        cz: 20.0,
        baseY: 7.0,
        spanX: 0.0,
        spanZ: 1.5,
        speed: 2.1,
        phase: 0.5,
        halfWidth: 1.1,
        halfDepth: 0.35,
        height: 1.0,
      },
      {
        cx: 7.2,
        cz: 5.8,
        baseY: 2.0,
        spanX: 2.8,
        spanZ: 0.0,
        speed: 2.3,
        phase: 1.2,
        halfWidth: 0.85,
        halfDepth: 0.35,
        height: 1.0,
      },
    ],
    gems: [
      { x: 5.5, z: 24.5, color: [0.35, 1.0, 0.55] },
      { x: 10.5, z: 23.5, color: [1.0, 0.65, 0.16] },
      { x: 12.0, z: 15.5, color: [1.0, 0.28, 0.38] },
      { x: 4.0, z: 13.8, color: [1.0, 0.82, 0.20] },
      { x: 9.0, z: 9.0, color: [0.35, 0.95, 1.0] },
      { x: 4.8, z: 8.8, color: [1.0, 0.65, 0.16] },
    ],
    theme: {
      skyTop: [0.16, 0.09, 0.20],
      skyHorizon: [0.88, 0.42, 0.22],
      sunDir: [-0.62, 0.34, -0.71],
      sunColor: [1.35, 0.78, 0.42],
      fogColor: [0.52, 0.28, 0.22],
      fogDensity: 0.012,
      tileA: [0.34, 0.30, 0.28],
      tileB: [0.22, 0.19, 0.18],
      sideColor: [0.46, 0.26, 0.14],
      accentColor: [0.20, 0.96, 0.52],
      acidColor: [0.14, 1.0, 0.34],
      floorReflect: 0.34,
      waterLevel: -2.0,
      waterColor: [0.06, 0.22, 0.12],
    },
  };
}

// =========================================================================
// LEVEL 4: Abisso Cromatico (Midnight Sapphire & Gold Finale)
// =========================================================================
function buildLevel4(): LevelDef {
  const w = 16;
  const d = 32;
  const tiles = makeGrid(w, d);

  // High golden launch podium (x = 5..10, z = 28..30, y = 11.0)
  fillRect(tiles, w, d, 5, 28, 10, 30, 1, 11.0);
  setTile(tiles, w, d, 7, 29, 9, 11.0);
  setTile(tiles, w, d, 8, 29, 9, 11.0);
  setTile(tiles, w, d, 5, 30, 11, 11.0, 1.4, 1);
  setTile(tiles, w, d, 10, 30, 11, 11.0, 1.4, 1);

  // Steep mirror-ice turbo dive (z = 24..27, drops 11.0 -> 7.0)
  fillRect(tiles, w, d, 6, 27, 9, 27, 2, 10.0, 1.0);
  fillRect(tiles, w, d, 6, 26, 9, 26, 2, 9.0, 1.0);
  fillRect(tiles, w, d, 6, 25, 9, 25, 2, 8.0, 1.0);
  fillRect(tiles, w, d, 6, 24, 9, 24, 2, 7.0, 1.0);

  // Pinball bumper arena (x = 3..12, z = 19..23, y = 7.0)
  fillRect(tiles, w, d, 3, 19, 12, 23, 7, 7.0);
  setTile(tiles, w, d, 5, 22, 12, 7.0, 0.85, 0);
  setTile(tiles, w, d, 10, 22, 12, 7.0, 0.85, 0);
  setTile(tiles, w, d, 7, 20, 12, 7.0, 0.85, 0);
  setTile(tiles, w, d, 8, 20, 12, 7.0, 0.85, 0);
  // Acid gutters on outer flanks!
  setTile(tiles, w, d, 3, 21, 8, 7.0);
  setTile(tiles, w, d, 12, 21, 8, 7.0);
  setTile(tiles, w, d, 4, 19, 13, 7.0);
  setTile(tiles, w, d, 11, 19, 13, 7.0);

  // Narrow twin obsidian bridges flanking acid trench (z = 13..18, y = 7.0 -> 5.0)
  fillRect(tiles, w, d, 3, 16, 4, 18, 15, 7.0);
  fillRect(tiles, w, d, 11, 16, 12, 18, 15, 7.0);
  // Central boost jump corridor (risky fast line!)
  fillRect(tiles, w, d, 7, 16, 8, 18, 6, 7.0, 0, 0);

  // Descending bridge deck (x = 3..12, z = 14..15)
  fillRect(tiles, w, d, 3, 15, 12, 15, 2, 6.0, 1.0);
  fillRect(tiles, w, d, 3, 14, 12, 14, 2, 5.0, 1.0);
  // Carve acid pockets in the mid-deck
  fillRect(tiles, w, d, 3, 11, 12, 13, 1, 5.0);
  setTile(tiles, w, d, 5, 12, 8, 5.0);
  setTile(tiles, w, d, 6, 12, 8, 5.0);
  setTile(tiles, w, d, 9, 12, 8, 5.0);
  setTile(tiles, w, d, 10, 12, 8, 5.0);
  setTile(tiles, w, d, 7, 13, 13, 5.0);
  setTile(tiles, w, d, 8, 13, 13, 5.0);

  // Grand double-tiered drop to Finish crown (z = 7..10, drops 5.0 -> 2.0)
  fillRect(tiles, w, d, 5, 10, 10, 10, 2, 4.25, 0.75);
  fillRect(tiles, w, d, 5, 9, 10, 9, 2, 3.5, 0.75);
  fillRect(tiles, w, d, 5, 8, 10, 8, 6, 3.5, 0, 0);
  fillRect(tiles, w, d, 5, 7, 10, 7, 2, 2.75, 0.75);
  fillRect(tiles, w, d, 5, 6, 10, 6, 2, 2.0, 0.75);

  // Imperial golden crown Finish sanctuary (x = 4..11, z = 1..5, y = 2.0)
  fillRect(tiles, w, d, 4, 1, 11, 5, 7, 2.0);
  fillRect(tiles, w, d, 6, 2, 9, 4, 10, 2.0);
  setTile(tiles, w, d, 4, 1, 11, 2.0, 2.2, 1);
  setTile(tiles, w, d, 11, 1, 11, 2.0, 2.2, 1);
  setTile(tiles, w, d, 4, 5, 12, 2.0, 0.75, 0);
  setTile(tiles, w, d, 11, 5, 12, 2.0, 0.75, 0);

  return {
    id: 4,
    name: 'Abisso Cromatico',
    subtitle: 'Notte dorata, ghiaccio, acido e sfida finale',
    timeLimit: 90,
    parTime: 40,
    width: w,
    depth: d,
    tiles,
    start: { x: 8.0, z: 29.5, h: 11.0 },
    finish: { x: 8.0, z: 3.3, h: 2.0 },
    enemies: [
      {
        kind: 'blackie',
        x: 7.5,
        z: 11.6,
        patrolAx: 4.5,
        patrolAz: 11.4,
        patrolBx: 11.2,
        patrolBz: 11.4,
        speed: 4.1,
        radius: 0.45,
      },
      {
        kind: 'steelie',
        x: 5.0,
        z: 21.0,
        patrolAx: 4.5,
        patrolAz: 21.0,
        patrolBx: 11.5,
        patrolBz: 21.0,
        speed: 3.4,
        radius: 0.44,
      },
      {
        kind: 'steelie',
        x: 10.2,
        z: 4.6,
        patrolAx: 5.2,
        patrolAz: 4.6,
        patrolBx: 10.6,
        patrolBz: 4.6,
        speed: 3.5,
        radius: 0.44,
      },
    ],
    sweepers: [
      {
        cx: 7.8,
        cz: 16.5,
        baseY: 7.0,
        spanX: 3.8,
        spanZ: 0.0,
        speed: 2.4,
        phase: 0.0,
        halfWidth: 0.85,
        halfDepth: 0.35,
        height: 1.05,
      },
      {
        cx: 7.8,
        cz: 8.2,
        baseY: 3.5,
        spanX: 2.2,
        spanZ: 0.0,
        speed: 2.6,
        phase: 1.6,
        halfWidth: 0.8,
        halfDepth: 0.35,
        height: 1.05,
      },
    ],
    gems: [
      { x: 8.0, z: 25.5, color: [1.0, 0.84, 0.25] },
      { x: 4.2, z: 20.0, color: [0.30, 0.95, 1.0] },
      { x: 11.8, z: 20.0, color: [1.0, 0.32, 0.72] },
      { x: 8.0, z: 17.0, color: [1.0, 0.84, 0.25] },
      { x: 4.0, z: 12.2, color: [0.25, 1.0, 0.65] },
      { x: 11.8, z: 12.2, color: [0.25, 1.0, 0.65] },
      { x: 8.0, z: 8.5, color: [1.0, 0.35, 0.40] },
    ],
    theme: {
      skyTop: [0.03, 0.04, 0.12],
      skyHorizon: [0.24, 0.18, 0.42],
      sunDir: [0.18, 0.36, -0.91],
      sunColor: [1.28, 1.04, 0.62],
      fogColor: [0.14, 0.12, 0.26],
      fogDensity: 0.011,
      tileA: [0.16, 0.18, 0.26],
      tileB: [0.09, 0.10, 0.16],
      sideColor: [0.58, 0.42, 0.16],
      accentColor: [1.0, 0.78, 0.24],
      acidColor: [0.18, 1.0, 0.48],
      floorReflect: 0.52,
      waterLevel: -2.0,
      waterColor: [0.03, 0.05, 0.14],
    },
  };
}

export const LEVELS: LevelDef[] = [
  buildLevel1(),
  buildLevel2(),
  buildLevel3(),
  buildLevel4(),
];

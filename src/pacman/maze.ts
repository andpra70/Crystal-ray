export type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

export const DIR_VECTORS: Record<Exclude<Direction, 'none'>, [number, number]> = {
  up: [0, -1],
  left: [-1, 0],
  down: [0, 1],
  right: [1, 0],
};

export const OPPOSITE_DIR: Record<Exclude<Direction, 'none'>, Exclude<Direction, 'none'>> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

// Classic Pac-Man priority order for tie-breaking at intersections
export const DIR_PRIORITY: Exclude<Direction, 'none'>[] = [
  'up',
  'left',
  'down',
  'right',
];

export const MAZE_WIDTH = 28;
export const MAZE_HEIGHT = 31;

// Tile codes
export const TILE_EMPTY = 0;
export const TILE_WALL = 1;
export const TILE_GATE = 2;

export const PELLET_NONE = 0;
export const PELLET_DOT = 1;
export const PELLET_POWER = 2;

// Classic 28x31 Pac-Man maze layout
// '#' = wall, '.' = pellet, 'o' = power pellet, '-' = ghost house gate, ' ' = empty/tunnel/house
const CLASSIC_LAYOUT: string[] = [
  '############################', // 0
  '#............##............#', // 1
  '#.####.#####.##.#####.####.#', // 2
  '#o####.#####.##.#####.####o#', // 3
  '#.####.#####.##.#####.####.#', // 4
  '#..........................#', // 5
  '#.####.##.########.##.####.#', // 6
  '#.####.##.########.##.####.#', // 7
  '#......##....##....##......#', // 8
  '######.##### ## #####.######', // 9
  '     #.##### ## #####.#     ', // 10
  '     #.##          ##.#     ', // 11
  '     #.## ###--### ##.#     ', // 12
  '######.## #      # ##.######', // 13
  '      .   #      #   .      ', // 14 (tunnel row)
  '######.## #      # ##.######', // 15
  '     #.## ######## ##.#     ', // 16
  '     #.##          ##.#     ', // 17
  '     #.## ######## ##.#     ', // 18
  '######.## ######## ##.######', // 19
  '#............##............#', // 20
  '#.####.#####.##.#####.####.#', // 21
  '#.####.#####.##.#####.####.#', // 22
  '#o..##.......  .......##..o#', // 23 (Pac-Man start at 13.5, 23)
  '###.##.##.########.##.##.###', // 24
  '###.##.##.########.##.##.###', // 25
  '#......##....##....##......#', // 26
  '#.##########.##.##########.#', // 27
  '#.##########.##.##########.#', // 28
  '#..........................#', // 29
  '############################', // 30
];

export const TUNNEL_ROW = 14;
export const HOUSE_EXIT_TILE = { x: 13.5, y: 11 };
export const HOUSE_CENTER_TILE = { x: 13.5, y: 14 };
export const PACMAN_START = { x: 13.5, y: 23 };
export const FRUIT_POS = { x: 13.5, y: 17 };

export interface MazeData {
  tiles: Uint8Array;   // TILE_EMPTY | TILE_WALL | TILE_GATE
  pellets: Uint8Array; // PELLET_NONE | PELLET_DOT | PELLET_POWER
  totalPellets: number;
  remainingPellets: number;
}

export function createMaze(): MazeData {
  const tiles = new Uint8Array(MAZE_WIDTH * MAZE_HEIGHT);
  const pellets = new Uint8Array(MAZE_WIDTH * MAZE_HEIGHT);
  let totalPellets = 0;

  for (let y = 0; y < MAZE_HEIGHT; y++) {
    const row = CLASSIC_LAYOUT[y];
    for (let x = 0; x < MAZE_WIDTH; x++) {
      const ch = row[x] ?? '#';
      const idx = y * MAZE_WIDTH + x;
      if (ch === '#') {
        tiles[idx] = TILE_WALL;
      } else if (ch === '-') {
        tiles[idx] = TILE_GATE;
      } else {
        tiles[idx] = TILE_EMPTY;
        if (ch === '.') {
          pellets[idx] = PELLET_DOT;
          totalPellets++;
        } else if (ch === 'o') {
          pellets[idx] = PELLET_POWER;
          totalPellets++;
        }
      }
    }
  }

  return {
    tiles,
    pellets,
    totalPellets,
    remainingPellets: totalPellets,
  };
}

export function getTile(maze: MazeData, x: number, y: number): number {
  const row = Math.floor(y);
  if (row < 0 || row >= MAZE_HEIGHT) return TILE_WALL;
  let col = Math.floor(x);
  // Tunnel wraps left/right seamlessly
  if (row === TUNNEL_ROW) {
    if (col < 0) col = MAZE_WIDTH - 1;
    if (col >= MAZE_WIDTH) col = 0;
  } else if (col < 0 || col >= MAZE_WIDTH) {
    return TILE_WALL;
  }
  return maze.tiles[row * MAZE_WIDTH + col];
}

export function isWalkableForPacman(maze: MazeData, x: number, y: number): boolean {
  return getTile(maze, x, y) === TILE_EMPTY;
}

export function isWalkableForGhost(
  maze: MazeData,
  x: number,
  y: number,
  allowGate: boolean
): boolean {
  const t = getTile(maze, x, y);
  if (t === TILE_EMPTY) return true;
  if (t === TILE_GATE && allowGate) return true;
  return false;
}

export function isInGhostHouse(x: number, y: number): boolean {
  return x >= 10.5 && x <= 16.5 && y >= 13 && y <= 15.6;
}

// Convert tile coordinates (0..28, 0..31) to centered world XZ coordinates
// World origin (0,0,0) is the center of the maze floor
export function tileToWorld(tx: number, ty: number): [number, number] {
  return [tx + 0.5 - MAZE_WIDTH * 0.5, ty + 0.5 - MAZE_HEIGHT * 0.5];
}

// Pack maze walls and pellets into an RGBA8 Uint8Array texture for WebGL2
export function packMazeTexture(maze: MazeData, out: Uint8Array): void {
  for (let i = 0; i < MAZE_WIDTH * MAZE_HEIGHT; i++) {
    const t = maze.tiles[i];
    const p = maze.pellets[i];
    const o = i * 4;
    out[o + 0] = t === TILE_WALL ? 255 : t === TILE_GATE ? 128 : 0;
    out[o + 1] = p === PELLET_POWER ? 255 : p === PELLET_DOT ? 128 : 0;
    out[o + 2] = 0;
    out[o + 3] = 255;
  }
}

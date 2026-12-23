import { circleIntersectsRect, pointInRect } from "./physics";
import {
  createSeededRng,
  mathRandomRng,
  randomSeed,
  type Rng,
} from "./rng";

// Collision helpers live in the independent physics module. Re-exported for
// existing callers that import them from roomGenerator.
export { circleIntersectsRect, pointInRect };

/**
 * RoomGenerator: pure TypeScript room and dungeon generation for the 2.5D
 * combat rooms.
 *
 * This module has no PixiJS, DOM or renderer imports. It only returns plain
 * data: a 22x14 tile grid on 16x16 tiles, 2.5D props with hitboxes that cover
 * the bottom half of their footprint, door entities with lock state, enemy
 * spawn points and the dungeon layout that links rooms together.
 *
 * Seeding: every generator accepts an optional string or number seed. The
 * same seed always produces the same rooms. A run without a seed picks a
 * random seed once and stores it on the result (`room.seed`, `dungeon.seed`),
 * so that run can be replayed by passing its seed back in.
 */

export const TILE_SIZE = 16;
export const ROOM_COLS = 22;
export const ROOM_ROWS = 14;
export const ROOM_WIDTH = ROOM_COLS * TILE_SIZE;
export const ROOM_HEIGHT = ROOM_ROWS * TILE_SIZE;

/** North walls always use two rows: WALL_TOP above WALL_FRONT (3/4 view). */
export const NORTH_WALL_TOP_ROW = 0;
export const NORTH_WALL_FRONT_ROW = 1;

/** Playable floor rectangle in tile coordinates (inclusive). */
export const INTERIOR = {
  minX: 1,
  maxX: ROOM_COLS - 2,
  minY: 2,
  maxY: ROOM_ROWS - 2,
} as const;

export const TileType = {
  FLOOR: "FLOOR",
  WALL_TOP: "WALL_TOP",
  WALL_FRONT: "WALL_FRONT",
  PIT: "PIT",
  DOOR: "DOOR",
} as const;
export type TileType = (typeof TileType)[keyof typeof TileType];

export type Vec2 = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type TilePos = { x: number; y: number };
/** Rectangle in tile coordinates. */
export type TileRect = { x: number; y: number; w: number; h: number };

export type DoorSide = "north" | "south" | "east" | "west";
export type RoomRole = "start" | "combat" | "boss";
export type PropKind = "pillar" | "table" | "crate" | "barrel";
export type PropState = "intact" | "flipped" | "destroyed";
export type SeedInput = string | number;

export type RoomTemplateId =
  | "open-arena"
  | "twin-hallway"
  | "pit-bridges"
  | "staggered-crates"
  | "corner-cover";

export const TEMPLATE_IDS: RoomTemplateId[] = [
  "open-arena",
  "twin-hallway",
  "pit-bridges",
  "staggered-crates",
  "corner-cover",
];

export type TemplateProp = { kind: PropKind; tx: number; ty: number; span?: number };

export type RoomTemplate = {
  id: RoomTemplateId;
  name: string;
  blurb: string;
  /** Pit areas in interior tile coordinates. */
  pitRects: TileRect[];
  /** Floor tiles restored on top of the pit to form bridges. */
  bridgeRects: TileRect[];
  /** Curated cover props placed at interior tile coordinates. */
  props: TemplateProp[];
};

export const ROOM_TEMPLATES: Record<RoomTemplateId, RoomTemplate> = {
  "open-arena": {
    id: "open-arena",
    name: "Open Arena",
    blurb: "Open floor with four corner pillars.",
    pitRects: [],
    bridgeRects: [],
    props: [
      { kind: "pillar", tx: 5, ty: 4 },
      { kind: "pillar", tx: 16, ty: 4 },
      { kind: "pillar", tx: 5, ty: 10 },
      { kind: "pillar", tx: 16, ty: 10 },
    ],
  },
  "twin-hallway": {
    id: "twin-hallway",
    name: "Cover Hallway",
    blurb: "Two rows of flip-able cover tables frame a central hallway.",
    pitRects: [],
    bridgeRects: [],
    props: [
      { kind: "table", tx: 5, ty: 5 },
      { kind: "table", tx: 9, ty: 5 },
      { kind: "table", tx: 14, ty: 5 },
      { kind: "table", tx: 5, ty: 9 },
      { kind: "table", tx: 9, ty: 9 },
      { kind: "table", tx: 14, ty: 9 },
    ],
  },
  "pit-bridges": {
    id: "pit-bridges",
    name: "Central Pit",
    blurb: "A central pit crossed by two bridges.",
    pitRects: [{ x: 7, y: 5, w: 8, h: 5 }],
    bridgeRects: [
      { x: 7, y: 6, w: 8, h: 2 },
      { x: 10, y: 5, w: 2, h: 5 },
    ],
    props: [],
  },
  "staggered-crates": {
    id: "staggered-crates",
    name: "Staggered Cover",
    blurb: "Staggered crate stacks break sight lines.",
    pitRects: [],
    bridgeRects: [],
    props: [
      { kind: "crate", tx: 5, ty: 4 },
      { kind: "crate", tx: 6, ty: 5 },
      { kind: "crate", tx: 8, ty: 7 },
      { kind: "crate", tx: 9, ty: 8 },
      { kind: "crate", tx: 13, ty: 8 },
      { kind: "crate", tx: 14, ty: 7 },
      { kind: "crate", tx: 16, ty: 5 },
      { kind: "crate", tx: 17, ty: 4 },
    ],
  },
  "corner-cover": {
    id: "corner-cover",
    name: "Corner Cover",
    blurb: "Crate corners and two sentinel pillars.",
    pitRects: [],
    bridgeRects: [],
    props: [
      { kind: "crate", tx: 4, ty: 4 },
      { kind: "crate", tx: 5, ty: 4 },
      { kind: "crate", tx: 4, ty: 5 },
      { kind: "crate", tx: 16, ty: 4 },
      { kind: "crate", tx: 17, ty: 4 },
      { kind: "crate", tx: 17, ty: 5 },
      { kind: "crate", tx: 4, ty: 9 },
      { kind: "crate", tx: 4, ty: 10 },
      { kind: "crate", tx: 5, ty: 10 },
      { kind: "crate", tx: 16, ty: 9 },
      { kind: "crate", tx: 17, ty: 9 },
      { kind: "crate", tx: 17, ty: 10 },
      { kind: "pillar", tx: 9, ty: 4 },
      { kind: "pillar", tx: 12, ty: 9 },
    ],
  },
};

/* ------------------------------------------------------------------ */
/* Seeded randomness (delegated to the central rng.ts module)          */
/* ------------------------------------------------------------------ */

export { createSeededRng, hashSeed, type Rng } from "./rng";

/**
 * Turn an optional seed into a stable string. No seed draws a fresh seed
 * from the caller's Rng (never from Math.random directly).
 */
export function normalizeSeed(
  seed?: SeedInput,
  rng: Rng = mathRandomRng,
): string {
  if (typeof seed === "number" && Number.isFinite(seed)) return String(seed);
  if (typeof seed === "string" && seed.length > 0) return seed;
  return randomSeed(rng);
}

function shuffle<T>(items: T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Props                                                               */
/* ------------------------------------------------------------------ */

type PropDef = {
  widthTiles: number;
  /** Footprint depth on the floor plane, in world units. */
  depth: number;
  /** Visual height above the floor, in world units. */
  visualHeight: number;
  solid: boolean;
  destructible: boolean;
  flipable: boolean;
  hp: number;
};

const PROP_DEFS: Record<PropKind, PropDef> = {
  pillar: {
    widthTiles: 1,
    depth: 14,
    visualHeight: 44,
    solid: true,
    destructible: false,
    flipable: false,
    hp: 0,
  },
  table: {
    widthTiles: 2,
    depth: 16,
    visualHeight: 15,
    solid: true,
    destructible: false,
    flipable: true,
    hp: 0,
  },
  crate: {
    widthTiles: 1,
    depth: 14,
    visualHeight: 18,
    solid: true,
    destructible: true,
    flipable: false,
    hp: 10,
  },
  barrel: {
    widthTiles: 1,
    depth: 12,
    visualHeight: 19,
    solid: true,
    destructible: true,
    flipable: false,
    hp: 14,
  },
};

export type Prop = {
  id: string;
  kind: PropKind;
  /** Left tile column and tile row of the footprint. */
  tileX: number;
  tileY: number;
  /** Center x of the footprint, in world units. */
  x: number;
  /** Bottom y of the footprint (ground contact line), in world units. */
  y: number;
  width: number;
  depth: number;
  visualHeight: number;
  solid: boolean;
  destructible: boolean;
  flipable: boolean;
  hp: number;
  maxHp: number;
  state: PropState;
  flippedDirX: number;
  flippedDirY: number;
  /**
   * 2.5D hitbox: only the bottom 50% of the footprint blocks movement and
   * shots. The top half of the footprint is walk-behind space.
   */
  collision: Rect;
  /** Y-sorting key: the bottom y coordinate of the prop. */
  sortY: number;
};

/** Collision box for a prop: the bottom 50% of its floor footprint. */
export function propCollisionRect(prop: {
  x: number;
  y: number;
  width: number;
  depth: number;
}): Rect {
  return {
    x: prop.x - prop.width / 2,
    y: prop.y - prop.depth / 2,
    width: prop.width,
    height: prop.depth / 2,
  };
}

function makeProp(id: string, kind: PropKind, tx: number, ty: number): Prop {
  const def = PROP_DEFS[kind];
  const width = def.widthTiles * TILE_SIZE - 2;
  const x = (tx + def.widthTiles / 2) * TILE_SIZE;
  const y = (ty + 1) * TILE_SIZE - 1;
  const prop: Prop = {
    id,
    kind,
    tileX: tx,
    tileY: ty,
    x,
    y,
    width,
    depth: def.depth,
    visualHeight: def.visualHeight,
    solid: def.solid,
    destructible: def.destructible,
    flipable: def.flipable,
    hp: def.hp,
    maxHp: def.hp,
    state: "intact",
    flippedDirX: 0,
    flippedDirY: 0,
    collision: { x: 0, y: 0, width: 0, height: 0 },
    sortY: y,
  };
  prop.collision = propCollisionRect(prop);
  return prop;
}

/* ------------------------------------------------------------------ */
/* Doors                                                               */
/* ------------------------------------------------------------------ */

export const DOOR_SPAN_TILES = 2;

const DOOR_TILES: Record<DoorSide, TilePos[]> = {
  north: [
    { x: 10, y: 0 },
    { x: 11, y: 0 },
    { x: 10, y: 1 },
    { x: 11, y: 1 },
  ],
  south: [
    { x: 10, y: ROOM_ROWS - 1 },
    { x: 11, y: ROOM_ROWS - 1 },
  ],
  west: [
    { x: 0, y: 6 },
    { x: 0, y: 7 },
  ],
  east: [
    { x: ROOM_COLS - 1, y: 6 },
    { x: ROOM_COLS - 1, y: 7 },
  ],
};

/**
 * Tile areas in front of each possible doorway. Template props and the
 * procedural decorator keep these clear so doors never get blocked.
 */
const DOOR_ZONES: Record<DoorSide, TileRect> = {
  north: { x: 9, y: 2, w: 4, h: 2 },
  south: { x: 9, y: 11, w: 4, h: 2 },
  west: { x: 1, y: 5, w: 2, h: 4 },
  east: { x: 19, y: 5, w: 2, h: 4 },
};

/** Center tiles reserved for the player start and the boss spawn. */
const CENTER_RESERVED: TileRect = { x: 9, y: 5, w: 5, h: 5 };

export type DoorLink = {
  side: DoorSide;
  targetRoomId?: string | null;
  targetSide?: DoorSide;
};

export type DoorEntity = {
  id: string;
  side: DoorSide;
  tiles: TilePos[];
  /** World rectangle of the doorway opening in the wall. */
  rect: Rect;
  /** World rectangle that blocks the player while the door is locked. */
  block: Rect;
  /** The player center inside this rectangle changes room. */
  trigger: Rect;
  /** Doorway center, for renderers. */
  center: Vec2;
  locked: boolean;
  targetRoomId: string | null;
  targetSide: DoorSide;
};

export function oppositeSide(side: DoorSide): DoorSide {
  switch (side) {
    case "north":
      return "south";
    case "south":
      return "north";
    case "east":
      return "west";
    case "west":
      return "east";
  }
}

function doorGeometry(side: DoorSide): {
  rect: Rect;
  block: Rect;
  trigger: Rect;
  center: Vec2;
} {
  switch (side) {
    case "north":
      return {
        rect: { x: 10 * TILE_SIZE, y: 0, width: 32, height: 2 * TILE_SIZE },
        block: { x: 10 * TILE_SIZE, y: 18, width: 32, height: 14 },
        trigger: { x: 10 * TILE_SIZE, y: 0, width: 32, height: 26 },
        center: { x: 11 * TILE_SIZE, y: 20 },
      };
    case "south":
      return {
        rect: {
          x: 10 * TILE_SIZE,
          y: (ROOM_ROWS - 1) * TILE_SIZE,
          width: 32,
          height: TILE_SIZE,
        },
        block: {
          x: 10 * TILE_SIZE,
          y: (ROOM_ROWS - 1) * TILE_SIZE,
          width: 32,
          height: TILE_SIZE,
        },
        trigger: {
          x: 10 * TILE_SIZE,
          y: (ROOM_ROWS - 1) * TILE_SIZE - 2,
          width: 32,
          height: TILE_SIZE + 2,
        },
        center: { x: 11 * TILE_SIZE, y: ROOM_HEIGHT - 8 },
      };
    case "west":
      return {
        rect: { x: 0, y: 6 * TILE_SIZE, width: TILE_SIZE, height: 32 },
        block: { x: 0, y: 6 * TILE_SIZE, width: TILE_SIZE, height: 32 },
        trigger: { x: 0, y: 6 * TILE_SIZE, width: 14, height: 32 },
        center: { x: 8, y: 7 * TILE_SIZE },
      };
    case "east":
      return {
        rect: {
          x: (ROOM_COLS - 1) * TILE_SIZE,
          y: 6 * TILE_SIZE,
          width: TILE_SIZE,
          height: 32,
        },
        block: {
          x: (ROOM_COLS - 1) * TILE_SIZE,
          y: 6 * TILE_SIZE,
          width: TILE_SIZE,
          height: 32,
        },
        trigger: {
          x: (ROOM_COLS - 1) * TILE_SIZE + 2,
          y: 6 * TILE_SIZE,
          width: 14,
          height: 32,
        },
        center: { x: ROOM_WIDTH - 8, y: 7 * TILE_SIZE },
      };
  }
}

/**
 * Safe arrival position just inside a doorway of the given side. Used when
 * the player enters a room through the opposite door of the one they left.
 */
export function doorArrivalPoint(side: DoorSide, playerRadius: number): Vec2 {
  switch (side) {
    case "north":
      return {
        x: 11 * TILE_SIZE,
        y: 2 * TILE_SIZE + playerRadius + 5,
      };
    case "south":
      return {
        x: 11 * TILE_SIZE,
        y: (ROOM_ROWS - 1) * TILE_SIZE - playerRadius - 5,
      };
    case "west":
      return {
        x: TILE_SIZE + playerRadius + 5,
        y: 7 * TILE_SIZE,
      };
    case "east":
      return {
        x: (ROOM_COLS - 1) * TILE_SIZE - playerRadius - 5,
        y: 7 * TILE_SIZE,
      };
  }
}

/* ------------------------------------------------------------------ */
/* Room data                                                           */
/* ------------------------------------------------------------------ */

/** Secret-room compatibility metadata. Gameplay stays deferred. */
export type SecretRoomMetadata = {
  compatible: boolean;
  hiddenDoors: DoorSide[];
  destructibleWalls: Array<{ tx: number; ty: number }>;
  secretConnections: string[];
  discovered: boolean;
  discoveryFlags: string[];
};

export type RoomEncounterDef = {
  id: string;
  kind: "start" | "wave" | "boss";
  enemySlots: number;
};

export type RoomMetadata = {
  roomId: string;
  roomType: RoomRole;
  difficultyRating: number;
  width: number;
  height: number;
  tileSize: number;
  doorLocations: Array<{
    side: DoorSide;
    targetRoomId: string | null;
    center: Vec2;
    trigger: Rect;
  }>;
  enemySpawnLocations: Vec2[];
  propLocations: Array<{
    id: string;
    kind: PropKind;
    x: number;
    y: number;
    destructible: boolean;
  }>;
  encounter: RoomEncounterDef;
  secretRoom: SecretRoomMetadata;
  hazards: { compatible: string[] };
  loot: { tableId: string; chestOnClear: boolean };
  connectivity: {
    links: Array<{ side: DoorSide; targetRoomId: string | null }>;
  };
};

export type Room = {
  id: string;
  /** Normalized seed for this room. Pass it back to reproduce the room. */
  seed: string;
  template: RoomTemplateId;
  role: RoomRole;
  cols: number;
  rows: number;
  tileSize: number;
  /** Row-major tile grid, `tiles[y * cols + x]`. */
  tiles: TileType[];
  props: Prop[];
  doors: DoorEntity[];
  /** Floor positions where an enemy wave can spawn. */
  spawnPoints: Vec2[];
  /** Boss spawn position (boss rooms only). */
  bossSpawn: Vec2 | null;
  /** Where the hero starts in a fresh run (center of the room). */
  playerStart: Vec2;
  /** Bridge floor rectangles, for the renderer. */
  bridges: TileRect[];
  /** Uncleared rooms lock their doors and spawn a wave on first entry. */
  cleared: boolean;
  /** Structured room metadata for progression, secrets, hazards and loot. */
  metadata: RoomMetadata;
};

export type Dungeon = {
  seed: string;
  rooms: Room[];
  startRoomId: string;
  exitRoomId: string;
};

export type GenerateRoomOptions = {
  id?: string;
  seed?: SeedInput;
  template?: RoomTemplateId;
  role?: RoomRole;
  doors?: DoorLink[];
  /** Source for a fresh seed when `seed` is omitted. Defaults to Math.random via rng.ts. */
  rng?: Rng;
};

const ALL_DOOR_LINKS: DoorLink[] = [
  { side: "north" },
  { side: "east" },
  { side: "south" },
  { side: "west" },
];

/* ------------------------------------------------------------------ */
/* Grid and collision helpers                                          */
/* ------------------------------------------------------------------ */

function tileKey(tx: number, ty: number): number {
  return ty * ROOM_COLS + tx;
}

function inInterior(tx: number, ty: number): boolean {
  return (
    tx >= INTERIOR.minX &&
    tx <= INTERIOR.maxX &&
    ty >= INTERIOR.minY &&
    ty <= INTERIOR.maxY
  );
}

function inTileRect(rect: TileRect, tx: number, ty: number): boolean {
  return (
    tx >= rect.x && tx < rect.x + rect.w && ty >= rect.y && ty < rect.y + rect.h
  );
}

function setTile(
  tiles: TileType[],
  tx: number,
  ty: number,
  tile: TileType,
): void {
  if (tx < 0 || tx >= ROOM_COLS || ty < 0 || ty >= ROOM_ROWS) return;
  tiles[tileKey(tx, ty)] = tile;
}

function getTile(tiles: TileType[], tx: number, ty: number): TileType | null {
  if (tx < 0 || tx >= ROOM_COLS || ty < 0 || ty >= ROOM_ROWS) return null;
  return tiles[tileKey(tx, ty)];
}

/** Read one grid tile. Out-of-bounds reads return null. */
export function tileAt(
  room: Pick<Room, "tiles">,
  tx: number,
  ty: number,
): TileType | null {
  return getTile(room.tiles, tx, ty);
}

export function isSolidTile(tile: TileType | null): boolean {
  return (
    tile === TileType.WALL_TOP ||
    tile === TileType.WALL_FRONT ||
    tile === TileType.PIT
  );
}

export function isWalkableTile(tile: TileType | null): boolean {
  return tile === TileType.FLOOR || tile === TileType.DOOR;
}

function fillTiles(
  tiles: TileType[],
  rect: TileRect,
  tile: TileType,
): void {
  for (let ty = rect.y; ty < rect.y + rect.h; ty += 1) {
    for (let tx = rect.x; tx < rect.x + rect.w; tx += 1) {
      if (inInterior(tx, ty)) setTile(tiles, tx, ty, tile);
    }
  }
}

function mergeSolidTiles(
  tiles: TileType[],
  isSolid: (tile: TileType) => boolean,
): Rect[] {
  const rects: Rect[] = [];
  for (let ty = 0; ty < ROOM_ROWS; ty += 1) {
    let runStart = -1;
    for (let tx = 0; tx <= ROOM_COLS; tx += 1) {
      const tile = tx < ROOM_COLS ? getTile(tiles, tx, ty) : null;
      const solid = tile !== null && isSolid(tile);
      if (solid && runStart < 0) runStart = tx;
      if (!solid && runStart >= 0) {
        rects.push({
          x: runStart * TILE_SIZE,
          y: ty * TILE_SIZE,
          width: (tx - runStart) * TILE_SIZE,
          height: TILE_SIZE,
        });
        runStart = -1;
      }
    }
  }
  return rects;
}

/** Merged wall tiles. Used to stop projectiles and the player. */
export function buildWallRects(room: Pick<Room, "tiles">): Rect[] {
  return mergeSolidTiles(room.tiles, (tile) => tile === TileType.WALL_TOP || tile === TileType.WALL_FRONT);
}

/** Merged wall and pit tiles. Pits block movement but not projectiles. */
export function buildMovementSolids(room: Pick<Room, "tiles">): Rect[] {
  return mergeSolidTiles(room.tiles, isSolidTile);
}

/** Deep clone of a room, used when the combat sim takes ownership. */
export function cloneRoom(room: Room): Room {
  return {
    ...room,
    tiles: room.tiles.slice(),
    props: room.props.map((prop) => ({
      ...prop,
      collision: { ...prop.collision },
    })),
    doors: room.doors.map((door) => ({
      ...door,
      tiles: door.tiles.map((tile) => ({ ...tile })),
      rect: { ...door.rect },
      block: { ...door.block },
      trigger: { ...door.trigger },
      center: { ...door.center },
    })),
    spawnPoints: room.spawnPoints.map((point) => ({ ...point })),
    playerStart: { ...room.playerStart },
    bossSpawn: room.bossSpawn ? { ...room.bossSpawn } : null,
    bridges: room.bridges.map((rect) => ({ ...rect })),
    metadata: {
      ...room.metadata,
      doorLocations: room.metadata.doorLocations.map((door) => ({
        ...door,
        center: { ...door.center },
        trigger: { ...door.trigger },
      })),
      enemySpawnLocations: room.metadata.enemySpawnLocations.map((p) => ({
        ...p,
      })),
      propLocations: room.metadata.propLocations.map((p) => ({ ...p })),
      encounter: { ...room.metadata.encounter },
      secretRoom: {
        ...room.metadata.secretRoom,
        hiddenDoors: room.metadata.secretRoom.hiddenDoors.slice(),
        destructibleWalls: room.metadata.secretRoom.destructibleWalls.map(
          (wall) => ({ ...wall }),
        ),
        secretConnections: room.metadata.secretRoom.secretConnections.slice(),
        discoveryFlags: room.metadata.secretRoom.discoveryFlags.slice(),
      },
      hazards: { compatible: room.metadata.hazards.compatible.slice() },
      loot: { ...room.metadata.loot },
      connectivity: {
        links: room.metadata.connectivity.links.map((link) => ({ ...link })),
      },
    },
  };
}

/* ------------------------------------------------------------------ */
/* Room generation                                                     */
/* ------------------------------------------------------------------ */

function normalizeDoorLinks(links: DoorLink[]): DoorLink[] {
  const seen = new Set<DoorSide>();
  const out: DoorLink[] = [];
  for (const link of links) {
    if (seen.has(link.side)) continue;
    seen.add(link.side);
    out.push({
      side: link.side,
      targetRoomId: link.targetRoomId ?? null,
      targetSide: link.targetSide ?? oppositeSide(link.side),
    });
  }
  return out;
}

function pickTemplateForRole(rng: Rng, role: RoomRole): RoomTemplateId {
  if (role === "boss") return "open-arena";
  const pool: RoomTemplateId[] = [
    "twin-hallway",
    "pit-bridges",
    "staggered-crates",
    "corner-cover",
  ];
  const index = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[index];
}

function expandTileRect(rect: TileRect, margin: number): TileRect {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    w: rect.w + margin * 2,
    h: rect.h + margin * 2,
  };
}

function addTileRectToSet(rect: TileRect, set: Set<number>): void {
  for (let ty = rect.y; ty < rect.y + rect.h; ty += 1) {
    for (let tx = rect.x; tx < rect.x + rect.w; tx += 1) {
      if (tx < 0 || tx >= ROOM_COLS || ty < 0 || ty >= ROOM_ROWS) continue;
      set.add(tileKey(tx, ty));
    }
  }
}

function addTileBuffer(tx: number, ty: number, set: Set<number>): void {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || x >= ROOM_COLS || y < 0 || y >= ROOM_ROWS) continue;
      set.add(tileKey(x, y));
    }
  }
}

function distanceToRect(px: number, py: number, rect: Rect): number {
  const nx = Math.max(rect.x, Math.min(px, rect.x + rect.width));
  const ny = Math.max(rect.y, Math.min(py, rect.y + rect.height));
  return Math.hypot(px - nx, py - ny);
}

/** Generate one combat room. Same seed and template give identical data. */
export function generateRoom(options: GenerateRoomOptions = {}): Room {
  const id = options.id ?? "room";
  const role = options.role ?? "combat";
  const seed = normalizeSeed(options.seed, options.rng);
  const rng = createSeededRng(seed);
  const templateId = options.template ?? pickTemplateForRole(rng, role);
  const template = ROOM_TEMPLATES[templateId];
  const links = normalizeDoorLinks(options.doors ?? ALL_DOOR_LINKS);

  // 1. Base grid: floor inside, walls on the border. The north wall takes
  //    two rows: WALL_TOP above WALL_FRONT for the 3/4 oblique view.
  const tiles = new Array<TileType>(ROOM_COLS * ROOM_ROWS).fill(TileType.FLOOR);
  for (let ty = 0; ty < ROOM_ROWS; ty += 1) {
    for (let tx = 0; tx < ROOM_COLS; tx += 1) {
      if (ty === NORTH_WALL_TOP_ROW) {
        setTile(tiles, tx, ty, TileType.WALL_TOP);
      } else if (
        ty === NORTH_WALL_FRONT_ROW ||
        ty === ROOM_ROWS - 1 ||
        tx === 0 ||
        tx === ROOM_COLS - 1
      ) {
        setTile(tiles, tx, ty, TileType.WALL_FRONT);
      }
    }
  }

  // 2. Doors on the requested room edges.
  const doors: DoorEntity[] = links.map((link) => {
    const geometry = doorGeometry(link.side);
    return {
      id: `${id}-door-${link.side}`,
      side: link.side,
      tiles: DOOR_TILES[link.side].map((tile) => ({ ...tile })),
      rect: geometry.rect,
      block: geometry.block,
      trigger: geometry.trigger,
      center: geometry.center,
      locked: false,
      targetRoomId: link.targetRoomId ?? null,
      targetSide: link.targetSide ?? oppositeSide(link.side),
    };
  });
  for (const door of doors) {
    for (const tile of door.tiles) {
      if (tile.x >= 0 && tile.x < ROOM_COLS && tile.y >= 0 && tile.y < ROOM_ROWS) {
        setTile(tiles, tile.x, tile.y, TileType.DOOR);
      }
    }
  }

  // 3. Template terrain: pits, then bridges restored to floor on top.
  for (const rect of template.pitRects) fillTiles(tiles, rect, TileType.PIT);
  const bridgeTiles = new Set<number>();
  for (const rect of template.bridgeRects) {
    fillTiles(tiles, rect, TileType.FLOOR);
    for (let ty = rect.y; ty < rect.y + rect.h; ty += 1) {
      for (let tx = rect.x; tx < rect.x + rect.w; tx += 1) {
        if (inInterior(tx, ty)) bridgeTiles.add(tileKey(tx, ty));
      }
    }
  }

  const doorZones = links.map((link) => DOOR_ZONES[link.side]);

  // 4. Template props.
  const occupied = new Set<number>();
  const props: Prop[] = [];

  const templateCanUse = (kind: PropKind, tx: number, ty: number): boolean => {
    const widthTiles = PROP_DEFS[kind].widthTiles;
    for (let dx = 0; dx < widthTiles; dx += 1) {
      const x = tx + dx;
      if (!inInterior(x, ty)) return false;
      if (getTile(tiles, x, ty) !== TileType.FLOOR) return false;
      if (bridgeTiles.has(tileKey(x, ty))) return false;
      if (occupied.has(tileKey(x, ty))) return false;
      if (doorZones.some((zone) => inTileRect(zone, x, ty))) return false;
    }
    return true;
  };

  for (const spec of template.props) {
    if (!templateCanUse(spec.kind, spec.tx, spec.ty)) continue;
    const prop = makeProp(`${id}-p${props.length}`, spec.kind, spec.tx, spec.ty);
    props.push(prop);
    for (let dx = 0; dx < PROP_DEFS[spec.kind].widthTiles; dx += 1) {
      occupied.add(tileKey(spec.tx + dx, spec.ty));
    }
  }

  // Tiles that must stay clear of props: doorways (plus a one tile margin
  // so decor stays "away from doorways"), the center start area and bridges.
  const baseReserved = new Set<number>();
  for (const zone of doorZones) addTileRectToSet(expandTileRect(zone, 1), baseReserved);
  addTileRectToSet(CENTER_RESERVED, baseReserved);
  for (const key of bridgeTiles) baseReserved.add(key);

  // Tiles directly next to any prop. Keeps decor and spawns readable.
  const propBuffer = new Set<number>();
  for (const prop of props) {
    const widthTiles = PROP_DEFS[prop.kind].widthTiles;
    for (let dx = 0; dx < widthTiles; dx += 1) {
      addTileBuffer(prop.tileX + dx, prop.tileY, propBuffer);
    }
  }

  const playerStart: Vec2 = {
    x: ((INTERIOR.minX + INTERIOR.maxX + 1) * TILE_SIZE) / 2,
    y: ((INTERIOR.minY + INTERIOR.maxY + 1) * TILE_SIZE) / 2,
  };

  // 5. Enemy spawn points: shuffled free floor tiles, spread apart.
  const spawnCandidates: Vec2[] = [];
  for (let ty = INTERIOR.minY; ty <= INTERIOR.maxY; ty += 1) {
    for (let tx = INTERIOR.minX; tx <= INTERIOR.maxX; tx += 1) {
      if (getTile(tiles, tx, ty) !== TileType.FLOOR) continue;
      const key = tileKey(tx, ty);
      if (occupied.has(key) || baseReserved.has(key) || propBuffer.has(key)) continue;
      const point = {
        x: (tx + 0.5) * TILE_SIZE,
        y: (ty + 0.5) * TILE_SIZE,
      };
      if (Math.hypot(point.x - playerStart.x, point.y - playerStart.y) < 44) continue;
      spawnCandidates.push(point);
    }
  }
  const shuffledSpawns = shuffle(spawnCandidates, rng);
  const spawnPoints: Vec2[] = [];
  const addSpreadSpawns = (minSpacing: number, limit: number): void => {
    for (const point of shuffledSpawns) {
      if (spawnPoints.length >= limit) break;
      if (spawnPoints.includes(point)) continue;
      let ok = true;
      for (const other of spawnPoints) {
        if (Math.hypot(point.x - other.x, point.y - other.y) < minSpacing) {
          ok = false;
          break;
        }
      }
      if (ok) spawnPoints.push(point);
    }
  };
  addSpreadSpawns(42, 6);
  if (spawnPoints.length < 4) addSpreadSpawns(24, 4);

  // 6. Procedural prop decorator: destructible barrels and flip-able tables
  //    on free floor tiles, away from doorways, spawns, cover and each other.
  const spawnBlocked = new Set<number>();
  for (const point of spawnPoints) {
    const stx = Math.floor(point.x / TILE_SIZE);
    const sty = Math.floor(point.y / TILE_SIZE);
    addTileBuffer(stx, sty, spawnBlocked);
  }

  const decorBlocked = new Set<number>(propBuffer);
  const canDecorate = (tx: number, ty: number): boolean => {
    if (!inInterior(tx, ty)) return false;
    if (getTile(tiles, tx, ty) !== TileType.FLOOR) return false;
    const key = tileKey(tx, ty);
    return (
      !occupied.has(key) &&
      !baseReserved.has(key) &&
      !decorBlocked.has(key) &&
      !spawnBlocked.has(key)
    );
  };
  const commitDecorProp = (prop: Prop): void => {
    props.push(prop);
    const widthTiles = PROP_DEFS[prop.kind].widthTiles;
    for (let dx = 0; dx < widthTiles; dx += 1) {
      const tx = prop.tileX + dx;
      occupied.add(tileKey(tx, prop.tileY));
      addTileBuffer(tx, prop.tileY, decorBlocked);
    }
  };

  const tableTarget = 1 + Math.floor(rng() * 2); // 1..2 flip-able tables
  const barrelTarget = 2 + Math.floor(rng() * 3); // 2..4 destructible barrels

  const tablePairs: Array<{ tx: number; ty: number }> = [];
  for (let ty = INTERIOR.minY; ty <= INTERIOR.maxY; ty += 1) {
    for (let tx = INTERIOR.minX; tx < INTERIOR.maxX; tx += 1) {
      if (canDecorate(tx, ty) && canDecorate(tx + 1, ty)) {
        tablePairs.push({ tx, ty });
      }
    }
  }
  let tablesPlaced = 0;
  for (const cell of shuffle(tablePairs, rng)) {
    if (tablesPlaced >= tableTarget) break;
    if (!canDecorate(cell.tx, cell.ty) || !canDecorate(cell.tx + 1, cell.ty)) {
      continue;
    }
    commitDecorProp(
      makeProp(`${id}-p${props.length}`, "table", cell.tx, cell.ty),
    );
    tablesPlaced += 1;
  }

  const barrelCells: Array<{ tx: number; ty: number }> = [];
  for (let ty = INTERIOR.minY; ty <= INTERIOR.maxY; ty += 1) {
    for (let tx = INTERIOR.minX; tx <= INTERIOR.maxX; tx += 1) {
      if (canDecorate(tx, ty)) barrelCells.push({ tx, ty });
    }
  }
  let barrelsPlaced = 0;
  for (const cell of shuffle(barrelCells, rng)) {
    if (barrelsPlaced >= barrelTarget) break;
    if (!canDecorate(cell.tx, cell.ty)) continue;
    commitDecorProp(
      makeProp(`${id}-p${props.length}`, "barrel", cell.tx, cell.ty),
    );
    barrelsPlaced += 1;
  }

  // 7. Boss spawn: free floor near the center with clearance for the Warden.
  let bossSpawn: Vec2 | null = null;
  if (role === "boss") {
    let best: { point: Vec2; dist: number } | null = null;
    for (let ty = INTERIOR.minY; ty <= INTERIOR.maxY; ty += 1) {
      for (let tx = INTERIOR.minX; tx <= INTERIOR.maxX; tx += 1) {
        if (getTile(tiles, tx, ty) !== TileType.FLOOR) continue;
        const key = tileKey(tx, ty);
        if (occupied.has(key)) continue;
        if (doorZones.some((zone) => inTileRect(zone, tx, ty))) continue;
        const point = {
          x: (tx + 0.5) * TILE_SIZE,
          y: (ty + 0.5) * TILE_SIZE,
        };
        const clear = props.every(
          (prop) => distanceToRect(point.x, point.y, prop.collision) >= 36,
        );
        if (!clear) continue;
        const dist = Math.hypot(
          point.x - playerStart.x,
          point.y - playerStart.y,
        );
        if (!best || dist < best.dist) best = { point, dist };
      }
    }
    bossSpawn = best ? best.point : { ...playerStart };
  }

  const encounterKind = role === "boss" ? "boss" : role === "start" ? "start" : "wave";
  const difficultyRating =
    (role === "boss" ? 3 : role === "start" ? 1 : 2) +
    (templateId === "pit-bridges" ? 1 : 0);
  const metadata: RoomMetadata = {
    roomId: id,
    roomType: role,
    difficultyRating,
    width: ROOM_WIDTH,
    height: ROOM_HEIGHT,
    tileSize: TILE_SIZE,
    doorLocations: doors.map((door) => ({
      side: door.side,
      targetRoomId: door.targetRoomId,
      center: { ...door.center },
      trigger: { ...door.trigger },
    })),
    enemySpawnLocations: spawnPoints.map((point) => ({ ...point })),
    propLocations: props.map((prop) => ({
      id: prop.id,
      kind: prop.kind,
      x: prop.x,
      y: prop.y,
      destructible: prop.destructible,
    })),
    encounter: {
      id: `${id}:${encounterKind}:${templateId}`,
      kind: encounterKind,
      enemySlots: spawnPoints.length,
    },
    secretRoom: {
      compatible: true,
      hiddenDoors: [],
      destructibleWalls: [],
      secretConnections: [],
      discovered: false,
      discoveryFlags: [],
    },
    hazards: {
      compatible: ["pit", "explosive-barrel", "elemental", "trap", "destructible-wall"],
    },
    loot: {
      tableId:
        role === "boss"
          ? "boss.warden"
          : role === "start"
            ? "room.start"
            : "room.clear",
      chestOnClear: role !== "start",
    },
    connectivity: {
      links: doors.map((door) => ({
        side: door.side,
        targetRoomId: door.targetRoomId,
      })),
    },
  };

  return {
    id,
    seed,
    template: templateId,
    role,
    cols: ROOM_COLS,
    rows: ROOM_ROWS,
    tileSize: TILE_SIZE,
    tiles,
    props,
    doors,
    spawnPoints,
    bossSpawn,
    playerStart,
    bridges: template.bridgeRects.map((rect) => ({ ...rect })),
    cleared: role === "start",
    metadata,
  };
}

/* ------------------------------------------------------------------ */
/* Dungeon generation                                                  */
/* ------------------------------------------------------------------ */

export const DUNGEON_START_ID = "nw";
export const DUNGEON_EXIT_ID = "se";

type DungeonNode = {
  id: string;
  role: RoomRole;
  links: Array<{ side: DoorSide; target: string }>;
};

/**
 * A 2x2 dungeon. The hero starts in the cleared north-west chamber, picks
 * a path east or south, and ends at the Warden's chamber in the south-east.
 */
const DUNGEON_PLAN: DungeonNode[] = [
  {
    id: "nw",
    role: "start",
    links: [
      { side: "east", target: "ne" },
      { side: "south", target: "sw" },
    ],
  },
  {
    id: "ne",
    role: "combat",
    links: [
      { side: "west", target: "nw" },
      { side: "south", target: "se" },
    ],
  },
  {
    id: "sw",
    role: "combat",
    links: [
      { side: "north", target: "nw" },
      { side: "east", target: "se" },
    ],
  },
  {
    id: "se",
    role: "boss",
    links: [
      { side: "north", target: "ne" },
      { side: "west", target: "sw" },
    ],
  },
];

/**
 * Generate a complete four-room dungeon. The same seed always gives the
 * same layout, templates, props, doors and spawn points.
 */
export function generateDungeon(
  seed?: SeedInput,
  rng: Rng = mathRandomRng,
): Dungeon {
  const normalized = normalizeSeed(seed, rng);
  const templateRng = createSeededRng(`${normalized}:templates`);
  const deck = shuffle<RoomTemplateId>(
    ["twin-hallway", "pit-bridges", "staggered-crates", "corner-cover"],
    templateRng,
  );
  const templates: Record<string, RoomTemplateId> = {
    nw: deck[0],
    ne: deck[1],
    sw: deck[2],
    se: "open-arena",
  };

  const rooms = DUNGEON_PLAN.map((node) =>
    generateRoom({
      id: node.id,
      seed: `${normalized}:${node.id}`,
      template: templates[node.id],
      role: node.role,
      doors: node.links.map((link) => ({
        side: link.side,
        targetRoomId: link.target,
        targetSide: oppositeSide(link.side),
      })),
    }),
  );

  return {
    seed: normalized,
    rooms,
    startRoomId: DUNGEON_START_ID,
    exitRoomId: DUNGEON_EXIT_ID,
  };
}

export type RoomValidationResult = {
  valid: boolean;
  errors: string[];
};

/**
 * Validate a generated room: clear doorways, valid spawn points and player
 * start, no solid props inside door triggers, and every spawn point and door
 * trigger reachable on foot from the player start.
 */
export function validateRoom(room: Room): RoomValidationResult {
  const errors: string[] = [];
  const cols = room.cols;
  const rows = room.rows;
  const active = room.props.filter(
    (prop) => prop.solid && prop.state !== "destroyed",
  );
  const solids = [
    ...buildMovementSolids(room),
    ...active.map((prop) => prop.collision),
  ];
  const inside = (tx: number, ty: number): boolean =>
    tx >= 0 && ty >= 0 && tx < cols && ty < rows;
  const tilePassable = (tx: number, ty: number): boolean => {
    if (!inside(tx, ty)) return false;
    if (!isWalkableTile(tileAt(room, tx, ty))) return false;
    const cx = (tx + 0.5) * room.tileSize;
    const cy = (ty + 0.5) * room.tileSize;
    for (const rect of solids) {
      if (pointInRect(rect, cx, cy)) return false;
    }
    return true;
  };

  const startTx = Math.floor(room.playerStart.x / room.tileSize);
  const startTy = Math.floor(room.playerStart.y / room.tileSize);
  const seen = new Set<number>();
  if (tilePassable(startTx, startTy)) {
    const queue: number[] = [startTy * cols + startTx];
    seen.add(queue[0]);
    for (let head = 0; head < queue.length; head += 1) {
      const index = queue[head];
      const tx = index % cols;
      const ty = Math.floor(index / cols);
      const neighbors = [
        [tx + 1, ty],
        [tx - 1, ty],
        [tx, ty + 1],
        [tx, ty - 1],
      ];
      for (const [nx, ny] of neighbors) {
        if (!tilePassable(nx, ny)) continue;
        const ni = ny * cols + nx;
        if (seen.has(ni)) continue;
        seen.add(ni);
        queue.push(ni);
      }
    }
  }
  const isReachable = (x: number, y: number): boolean => {
    const tx = Math.floor(x / room.tileSize);
    const ty = Math.floor(y / room.tileSize);
    if (!inside(tx, ty)) return false;
    return seen.has(ty * cols + tx);
  };

  if (!isReachable(room.playerStart.x, room.playerStart.y)) {
    errors.push("player start is blocked or unreachable");
  }
  if (
    active.some((prop) =>
      circleIntersectsRect(
        room.playerStart.x,
        room.playerStart.y,
        room.tileSize * 0.3,
        prop.collision,
      ),
    )
  ) {
    errors.push("player start overlaps a prop");
  }

  for (let i = 0; i < room.spawnPoints.length; i += 1) {
    const point = room.spawnPoints[i];
    const tx = Math.floor(point.x / room.tileSize);
    const ty = Math.floor(point.y / room.tileSize);
    if (!inside(tx, ty) || !isWalkableTile(tileAt(room, tx, ty))) {
      errors.push(`spawn ${i} is not on walkable floor`);
    }
    if (!isReachable(point.x, point.y)) {
      errors.push(`spawn ${i} is unreachable`);
    }
    if (
      active.some((prop) =>
        circleIntersectsRect(point.x, point.y, 4, prop.collision),
      )
    ) {
      errors.push(`spawn ${i} overlaps a prop`);
    }
  }

  for (const door of room.doors) {
    let hasReachableTile = false;
    for (let ty = 0; ty < rows && !hasReachableTile; ty += 1) {
      for (let tx = 0; tx < cols; tx += 1) {
        const cx = (tx + 0.5) * room.tileSize;
        const cy = (ty + 0.5) * room.tileSize;
        if (pointInRect(door.trigger, cx, cy) && seen.has(ty * cols + tx)) {
          hasReachableTile = true;
          break;
        }
      }
    }
    if (!hasReachableTile) errors.push(`door ${door.id} is unreachable`);
    if (active.some((prop) => circleIntersectsRect(prop.x, prop.y, 12, door.trigger))) {
      errors.push(`door ${door.id} is blocked by a prop`);
    }
  }

  return { valid: errors.length === 0, errors };
}

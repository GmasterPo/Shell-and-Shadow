/**
 * Independent pure physics and collision helpers. No DOM, Pixi or gameplay
 * state imports, so room generation, room combat, the boss simulation and
 * tests all share the same collision rules.
 */

export type PhysicsVec2 = { x: number; y: number };

export type PhysicsRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function pointInRect(
  rect: PhysicsRect,
  x: number,
  y: number,
): boolean {
  return (
    x >= rect.x &&
    x <= rect.x + rect.width &&
    y >= rect.y &&
    y <= rect.y + rect.height
  );
}

/** True when a circle touches or overlaps an axis-aligned rectangle. */
export function circleIntersectsRect(
  cx: number,
  cy: number,
  radius: number,
  rect: PhysicsRect,
): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.width));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.height));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= radius * radius;
}

/** True when two circles touch or overlap. Uses squared distance. */
export function circlesOverlap(
  ax: number,
  ay: number,
  aRadius: number,
  bx: number,
  by: number,
  bRadius: number,
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const reach = aRadius + bRadius;
  return dx * dx + dy * dy <= reach * reach;
}

/**
 * Axis-separated AABB movement for a circle (treated as an AABB of half-size
 * `half`) against solid rectangles, clamped inside the room bounds. Clamping
 * straight to the blocking edge keeps travel independent of frame rate.
 */
export function moveCircleWithSolids(
  solids: readonly PhysicsRect[],
  x: number,
  y: number,
  half: number,
  dx: number,
  dy: number,
  boundsWidth: number,
  boundsHeight: number,
): PhysicsVec2 {
  let nx = x + dx;
  if (dx !== 0) {
    for (let i = 0; i < solids.length; i += 1) {
      const r = solids[i];
      if (y + half <= r.y || y - half >= r.y + r.height) continue;
      if (nx + half <= r.x || nx - half >= r.x + r.width) continue;
      nx = dx > 0 ? Math.min(nx, r.x - half) : Math.max(nx, r.x + r.width + half);
    }
  }

  let ny = y + dy;
  if (dy !== 0) {
    for (let i = 0; i < solids.length; i += 1) {
      const r = solids[i];
      if (nx + half <= r.x || nx - half >= r.x + r.width) continue;
      if (ny + half <= r.y || ny - half >= r.y + r.height) continue;
      ny = dy > 0 ? Math.min(ny, r.y - half) : Math.max(ny, r.y + r.height + half);
    }
  }

  nx = Math.max(half, Math.min(boundsWidth - half, nx));
  ny = Math.max(half, Math.min(boundsHeight - half, ny));
  return { x: nx, y: ny };
}

export type SpatialBody = {
  x: number;
  y: number;
  radius: number;
};

/**
 * SpatialHash: uniform grid broadphase for circular bodies. Query with a
 * circle to get nearby candidates without checking every entity. Uses cell
 * buckets stored in a Map, so clearing and reusing one hash per step creates
 * no per-frame arrays for unused cells.
 */
export class SpatialHash<T extends SpatialBody> {
  private readonly cells = new Map<string, T[]>();
  private readonly cellSize: number;

  constructor(cellSize = 32) {
    this.cellSize = Math.max(8, cellSize);
  }

  clear(): void {
    this.cells.clear();
  }

  private cellCoord(value: number): number {
    return Math.floor(value / this.cellSize);
  }

  private key(cx: number, cy: number): string {
    return `${cx},${cy}`;
  }

  insert(item: T): void {
    const minX = this.cellCoord(item.x - item.radius);
    const maxX = this.cellCoord(item.x + item.radius);
    const minY = this.cellCoord(item.y - item.radius);
    const maxY = this.cellCoord(item.y + item.radius);
    for (let cy = minY; cy <= maxY; cy += 1) {
      for (let cx = minX; cx <= maxX; cx += 1) {
        const key = this.key(cx, cy);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(item);
      }
    }
  }

  /** Collect bodies whose circle may overlap the query circle. */
  query(x: number, y: number, radius: number, out: T[] = []): T[] {
    const minX = this.cellCoord(x - radius);
    const maxX = this.cellCoord(x + radius);
    const minY = this.cellCoord(y - radius);
    const maxY = this.cellCoord(y + radius);
    for (let cy = minY; cy <= maxY; cy += 1) {
      for (let cx = minX; cx <= maxX; cx += 1) {
        const bucket = this.cells.get(this.key(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          if (!out.includes(bucket[i])) out.push(bucket[i]);
        }
      }
    }
    return out;
  }
}

/** Named physics entry point: shared pure motion and overlap helpers. */
export const PhysicsSystem = {
  pointInRect,
  circleIntersectsRect,
  circlesOverlap,
  moveCircleWithSolids,
  SpatialHash,
} as const;

/** Named collision entry point for adjacent-body queries and overlap tests. */
export const CollisionSystem = {
  circlesOverlap,
  circleIntersectsRect,
  SpatialHash,
  queryCircle<T extends SpatialBody>(hash: SpatialHash<T>, body: SpatialBody): T[] {
    return hash.query(body.x, body.y, body.radius);
  },
} as const;

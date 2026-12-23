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

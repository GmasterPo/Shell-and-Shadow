import type { Vec2 } from "./combatSim";

/**
 * Pure auto-aim targeting. No DOM, Pixi or gameplay-state imports, so the
 * same rules run in the room simulation, the older boss simulation and node
 * checks.
 *
 * Target selection is deterministic: the nearest valid target wins, ties go
 * to the lower `id`, and invalid targets (dead, despawning, not targetable or
 * still spawning) are ignored. Distances use squared values; no square roots
 * are needed to pick a target.
 */

export type TargetCandidate = {
  id: number;
  kind: string;
  x: number;
  y: number;
  radius: number;
  hp: number;
  /** Enemies still rising from their spawn point cannot be targeted. */
  spawnDelay?: number;
  /** Set when an enemy is leaving the room. */
  despawn?: boolean;
  /** Extra per-target flag for future weapons or effects. */
  targetable?: boolean;
};

/** A target is valid when it is alive, present and spawned. */
export function isTargetValid(target: TargetCandidate): boolean {
  return (
    target.hp > 0 &&
    !target.despawn &&
    target.targetable !== false &&
    (target.spawnDelay === undefined || target.spawnDelay <= 0)
  );
}

/**
 * Pick the closest valid target inside the weapon's effective range.
 *
 * `weaponRange` is measured from the player to the edge of the target, so a
 * large foe such as the Warden can be hit from its rim. `extra` lets callers
 * pass a single extra candidate (for example the Warden) without building a
 * combined array. Returns null when no valid target is in range.
 */
export function findClosestValidTarget<T extends TargetCandidate>(
  playerPosition: Vec2,
  enemies: readonly T[],
  weaponRange: number,
  extra?: T | null,
): T | null {
  if (!(weaponRange > 0)) return null;

  let best: T | null = null;
  let bestDistSq = Infinity;
  let bestId = Infinity;

  // Inlined check keeps this hot path allocation-free.
  const consider = (target: T): void => {
    if (
      target.hp <= 0 ||
      target.despawn ||
      target.targetable === false ||
      (target.spawnDelay !== undefined && target.spawnDelay > 0)
    ) {
      return;
    }
    const dx = target.x - playerPosition.x;
    const dy = target.y - playerPosition.y;
    const reach = weaponRange + Math.max(0, target.radius);
    const distSq = dx * dx + dy * dy;
    if (distSq > reach * reach) return;
    if (distSq < bestDistSq || (distSq === bestDistSq && target.id < bestId)) {
      best = target;
      bestDistSq = distSq;
      bestId = target.id;
    }
  };

  for (let i = 0; i < enemies.length; i += 1) {
    consider(enemies[i]);
  }
  if (extra) consider(extra);

  return best;
}

/**
 * Unit direction from the player's firing origin toward the target.
 * Returns null when the two points coincide, so callers keep the last facing.
 */
export function aimDirection(from: Vec2, to: Vec2): Vec2 | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.0001) return null;
  return { x: dx / length, y: dy / length };
}

/**
 * Public targeting interface. Player, input and weapon code never pick
 * targets directly; they call TargetingSystem so target rules live in one
 * place and stay independent of rendering.
 */
export const TargetingSystem = {
  isTargetValid,
  findClosestValidTarget,
  aimDirection,
} as const;

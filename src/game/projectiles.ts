import type { Bullet } from "./combatSim";
import type { EnemyDef } from "./enemies";
import {
  circleIntersectsRect,
  circlesOverlap,
  pointInRect,
  type PhysicsRect,
} from "./physics";
import type { Rng } from "./rng";
import type { WeaponDef } from "./weapons";

/**
 * Pure projectile factory, stepper and hit-test helpers. No DOM, Pixi or
 * state imports, so room combat, the legacy boss simulation and tests share
 * one projectile implementation. Event emission and damage stay in callers.
 */

export type ProjectileOrigin = { x: number; y: number; radius: number };

function normalize(dirX: number, dirY: number): { x: number; y: number } {
  const length = Math.hypot(dirX, dirY);
  if (length < 0.0001) return { x: 1, y: 0 };
  return { x: dirX / length, y: dirY / length };
}

/** Extensible projectile behavior tags for future weapon content. */
export type ProjectileBehavior =
  | "pierce"
  | "ricochet"
  | "explosive"
  | "homing"
  | "splitting"
  | "elemental"
  | "chain";

/** Optional data bag for future projectile behaviors; no behavior runs yet. */
export type ProjectileTraits = {
  behaviors?: ProjectileBehavior[];
  bounces?: number;
  element?: string;
};

/** Create a player bolt from the weapon definition and aim direction. */
export function createPlayerBolt(
  weapon: WeaponDef,
  id: number,
  origin: ProjectileOrigin,
  dirX: number,
  dirY: number,
  rng: Rng,
  ttl: number = weapon.projectileTtl,
  damageScale = 1,
  speedScale = 1,
): Bullet {
  const n = normalize(dirX, dirY);
  const muzzle = origin.radius + 2;
  return {
    id,
    owner: "player",
    kind: "bolt",
    x: origin.x + n.x * muzzle,
    y: origin.y + n.y * muzzle,
    vx: n.x * weapon.projectileSpeed * speedScale,
    vy: n.y * weapon.projectileSpeed * speedScale,
    radius: weapon.projectileRadius,
    damage: weapon.damage * damageScale,
    ttl,
    age: 0,
    grazed: true,
    penetration: weapon.penetration,
    seed: rng(),
  };
}

/** Create an enemy orb from an enemy definition and aim direction. */
export function createEnemyOrb(
  def: EnemyDef,
  id: number,
  origin: ProjectileOrigin,
  dirX: number,
  dirY: number,
  rng: Rng,
): Bullet {
  const n = normalize(dirX, dirY);
  const muzzle = origin.radius + 2;
  return {
    id,
    owner: "enemy",
    kind: "orb",
    x: origin.x + n.x * muzzle,
    y: origin.y + n.y * muzzle,
    vx: n.x * def.bulletSpeed,
    vy: n.y * def.bulletSpeed,
    radius: def.bulletRadius,
    damage: def.bulletDamage,
    ttl: def.bulletTtl,
    age: 0,
    grazed: false,
    seed: rng(),
  };
}

/** Advance one projectile by dt and return the moved copy. */
export function advanceBullet(bullet: Bullet, step: number): Bullet {
  return {
    ...bullet,
    age: bullet.age + step,
    ttl: bullet.ttl - step,
    x: bullet.x + bullet.vx * step,
    y: bullet.y + bullet.vy * step,
  };
}

/** True when a bullet has left the room bounds plus a margin. */
export function bulletOutsideRoom(
  bullet: Bullet,
  width: number,
  height: number,
  margin = 24,
): boolean {
  return (
    bullet.x < -margin ||
    bullet.x > width + margin ||
    bullet.y < -margin ||
    bullet.y > height + margin
  );
}

/** Point-in-rect test against a set of blocking rectangles (walls/gates). */
export function bulletHitsPointRect(
  bullet: Bullet,
  rects: readonly PhysicsRect[],
): boolean {
  for (let i = 0; i < rects.length; i += 1) {
    if (pointInRect(rects[i], bullet.x, bullet.y)) return true;
  }
  return false;
}

/** Circle hit test against a target such as an enemy or the Warden. */
export function bulletHitsCircle(
  bullet: Bullet,
  x: number,
  y: number,
  radius: number,
): boolean {
  return circlesOverlap(bullet.x, bullet.y, bullet.radius, x, y, radius);
}

/** Circle-vs-rect hit test for cover props and bottom-half prop hitboxes. */
export function bulletOverlapsRect(
  bullet: Bullet,
  rect: PhysicsRect,
): boolean {
  return circleIntersectsRect(bullet.x, bullet.y, bullet.radius, rect);
}

import type { GameConfig } from "./config";

/**
 * Data-driven weapon definition. Pure data, no DOM or Pixi imports.
 *
 * Milestone 1 has one default weapon (the bolt caster) whose numbers come
 * from `GameConfig.player`, so live config overrides and tests keep working.
 * Phase 2 can add entries to a weapon catalog without changing the firing,
 * targeting or projectile code: `weaponFromConfig` is the adapter for the
 * current config-based weapon.
 */
export type WeaponDef = {
  id: string;
  name: string;
  damage: number;
  fireInterval: number;
  projectileSpeed: number;
  projectileRadius: number;
  /** Effective auto-aim range from the player to the target edge. */
  range: number;
  projectileTtl: number;
  critChance: number;
  critMultiplier: number;
  knockback: number;
};

export const DEFAULT_WEAPON_ID = "bolt-caster";

export function weaponFromConfig(
  config: GameConfig,
  id: string = DEFAULT_WEAPON_ID,
): WeaponDef {
  const p = config.player;
  return {
    id,
    name: "Bolt Caster",
    damage: p.boltDamage,
    fireInterval: p.fireInterval,
    projectileSpeed: p.boltSpeed,
    projectileRadius: p.boltRadius,
    range: p.boltRange,
    projectileTtl: 2.0,
    critChance: p.critChance,
    critMultiplier: p.critMultiplier,
    knockback: p.knockback,
  };
}

/** Seconds between shots. Never below the 0.04 s safety floor. */
export function fireCooldown(weapon: WeaponDef): number {
  return Math.max(0.04, weapon.fireInterval);
}

import type { EnemyDef, EnemyState } from "./enemies";
import type { Rng } from "./rng";

/**
 * Data-driven enemy behaviors. Pure TypeScript: the room simulation passes
 * positions and a frozen/slow flag, and receives a movement request plus
 * optional attack intents. No DOM, Pixi or room imports.
 *
 * Behaviors:
 * - chase: melee pursuit (Grunt).
 * - ranged: keep preferred distance, strafe and fire orbs (Spitter).
 * - charger: telegraphed wind-up, fast dash, recovery (Charger).
 * - area: approach, light a fuse, then explode in a blast (Bloater).
 */

export type EnemyAIContext = {
  dt: number;
  elapsed: number;
  playerX: number;
  playerY: number;
  playerRadius: number;
  frozen: boolean;
  speedMultiplier: number;
  rng: Rng;
};

export type EnemyAIResult = {
  /** Desired movement direction, length <= 1. */
  dirX: number;
  dirY: number;
  /** Movement speed in world units/sec (0 while standing still). */
  speed: number;
  /** Contact damage for this step (charge dash overrides it). */
  contactDamage: number;
  orb: boolean;
  orbDirX: number;
  orbDirY: number;
  explode: boolean;
  blastRadius: number;
  blastDamage: number;
};

export function stepEnemyAI(
  enemy: EnemyState,
  def: EnemyDef,
  ctx: EnemyAIContext,
): EnemyAIResult {
  const result: EnemyAIResult = {
    dirX: 0,
    dirY: 0,
    speed: 0,
    contactDamage: 0,
    orb: false,
    orbDirX: 0,
    orbDirY: 0,
    explode: false,
    blastRadius: def.blastRadius,
    blastDamage: def.blastDamage,
  };

  const dx = ctx.playerX - enemy.x;
  const dy = ctx.playerY - enemy.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = dx / dist;
  const ny = dy / dist;
  enemy.facingX = nx;
  enemy.facingY = ny;

  // Frozen enemies keep their timers paused and cannot act.
  if (ctx.frozen) return result;

  const dt = ctx.dt;
  const speedMul = Math.max(0, ctx.speedMultiplier);
  const contactDist = enemy.radius + ctx.playerRadius + 2;

  switch (def.behavior) {
    case "chase": {
      if (dist > contactDist) {
        result.dirX = nx;
        result.dirY = ny;
      }
      result.speed = def.speed * speedMul;
      result.contactDamage = def.contactDamage;
      break;
    }

    case "evasive": {
      // Fast skirmisher: approaches the hero along a weaving path, so it is
      // harder to hit with straight shots while still closing in.
      if (dist > contactDist) {
        const weave = Math.sin(ctx.elapsed * 7 + enemy.wobble) * 0.65;
        let mx = nx - ny * weave;
        let my = ny + nx * weave;
        const len = Math.hypot(mx, my) || 1;
        mx /= len;
        my /= len;
        result.dirX = mx;
        result.dirY = my;
      }
      result.speed = def.speed * speedMul;
      result.contactDamage = def.contactDamage;
      break;
    }

    case "ranged": {
      if (dist < def.preferredMin) {
        result.dirX = -nx;
        result.dirY = -ny;
      } else if (dist > def.preferredMax) {
        result.dirX = nx;
        result.dirY = ny;
      } else {
        const strafe = Math.sin(ctx.elapsed * 1.3 + enemy.wobble) * 0.8;
        result.dirX = -ny * strafe;
        result.dirY = nx * strafe;
      }
      result.speed = def.speed * speedMul;
      result.contactDamage = def.contactDamage;

      enemy.fireTimer -= dt;
      if (enemy.fireTimer <= 0 && dist < def.range) {
        result.orb = true;
        result.orbDirX = nx;
        result.orbDirY = ny;
        enemy.fireTimer = def.fireInterval * (0.85 + ctx.rng() * 0.3);
      }
      break;
    }

    case "charger": {
      if (enemy.aiPhase === "windup") {
        enemy.aiTimer -= dt;
        if (enemy.aiTimer <= 0) {
          enemy.aiPhase = "dash";
          enemy.aiTimer = def.chargeDuration;
          enemy.chargeDirX = nx;
          enemy.chargeDirY = ny;
          enemy.facingX = nx;
          enemy.facingY = ny;
        }
      } else if (enemy.aiPhase === "dash") {
        enemy.aiTimer -= dt;
        enemy.facingX = enemy.chargeDirX;
        enemy.facingY = enemy.chargeDirY;
        result.dirX = enemy.chargeDirX;
        result.dirY = enemy.chargeDirY;
        result.speed = def.chargeSpeed * speedMul;
        result.contactDamage = def.chargeDamage;
        if (enemy.aiTimer <= 0) {
          enemy.aiPhase = "recover";
          enemy.aiTimer = def.chargeRecover;
        }
      } else if (enemy.aiPhase === "recover") {
        enemy.aiTimer -= dt;
        result.contactDamage = def.contactDamage;
        if (enemy.aiTimer <= 0) enemy.aiPhase = "idle";
      } else {
        result.contactDamage = def.contactDamage;
        if (dist <= def.chargeRange && dist > contactDist + 4) {
          enemy.aiPhase = "windup";
          enemy.aiTimer = def.chargeWindup;
        } else if (dist > contactDist) {
          result.dirX = nx;
          result.dirY = ny;
          result.speed = def.speed * speedMul;
        }
      }
      break;
    }

    case "area": {
      if (enemy.aiPhase === "fuse") {
        enemy.aiTimer -= dt;
        if (enemy.aiTimer <= 0) {
          enemy.aiPhase = "idle";
          enemy.aiTimer = 0;
          result.explode = true;
        }
      } else if (dist <= def.fuseRange) {
        enemy.aiPhase = "fuse";
        enemy.aiTimer = def.fuseTime;
      } else if (dist > contactDist) {
        result.dirX = nx;
        result.dirY = ny;
        result.speed = def.speed * speedMul;
        result.contactDamage = def.contactDamage;
      } else {
        result.contactDamage = def.contactDamage;
      }
      break;
    }
  }

  return result;
}

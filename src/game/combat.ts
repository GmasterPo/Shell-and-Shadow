import type { Rng } from "./rng";

/**
 * Reusable combat calculations. Pure TypeScript: no DOM, Pixi or gameplay
 * state imports, so room combat, the boss simulation and tests share the
 * same rules.
 *
 * - resolveDamage: base damage, multiplicative modifiers and critical hits.
 *   The RNG is only drawn when crit chance is above zero.
 * - Status effects: burn, poison (damage over time), shock (slow) and freeze
 *   (full stop, skipped for crowd-control immune targets).
 * - Knockback: a decaying velocity impulse applied by the room simulation.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/* ------------------------------------------------------------------ */
/* Damage                                                              */
/* ------------------------------------------------------------------ */

export type DamageInput = {
  base: number;
  critChance?: number;
  critMultiplier?: number;
  /** Multiplicative modifiers, 1 = unchanged. */
  modifiers?: readonly number[];
  rng: Rng;
};

export type DamageResult = {
  amount: number;
  critical: boolean;
};

/** Resolve one hit. Returns fractional damage so tuning stays precise. */
export function resolveDamage(input: DamageInput): DamageResult {
  const base = Number.isFinite(input.base) ? Math.max(0, input.base) : 0;
  let multiplier = 1;
  if (input.modifiers) {
    for (let i = 0; i < input.modifiers.length; i += 1) {
      const value = input.modifiers[i];
      if (Number.isFinite(value) && value >= 0) multiplier *= value;
    }
  }
  const critChance = clamp(input.critChance ?? 0, 0, 1);
  const critical = critChance > 0 && input.rng() < critChance;
  const critMultiplier = critical
    ? Math.max(1, input.critMultiplier ?? 1.5)
    : 1;
  return { amount: base * multiplier * critMultiplier, critical };
}

/* ------------------------------------------------------------------ */
/* Status effects                                                      */
/* ------------------------------------------------------------------ */

export type StatusKind = "burn" | "freeze" | "shock" | "poison";

export type StatusEffectState = {
  kind: StatusKind;
  /** Seconds left. */
  remaining: number;
  /** Damage per second for burn/poison, slow fraction for shock. */
  magnitude: number;
};

export type StatusTarget = {
  statuses: StatusEffectState[];
  /** Crowd-control immune targets ignore freeze. */
  ccImmune?: boolean;
};

export type StatusTickOptions = {
  ccImmune?: boolean;
};

export type StatusTickResult = {
  /** Damage over time dealt this tick. */
  damage: number;
  /** True while a freeze effect is active. */
  frozen: boolean;
  /** Movement speed multiplier from shock/freeze. */
  speedMultiplier: number;
  /** 0 while frozen, 1 otherwise. Used to pause AI timers. */
  controlMultiplier: number;
};

/**
 * Add or refresh a status effect. Freeze is refused for CC-immune targets.
 * Refreshing keeps the longest remaining time and the strongest magnitude,
 * so repeated hits cannot stack unbounded damage.
 */
export function applyStatusEffect(
  target: StatusTarget,
  kind: StatusKind,
  duration: number,
  magnitude = 0,
): boolean {
  if (!Number.isFinite(duration) || duration <= 0) return false;
  if (kind === "freeze" && target.ccImmune) return false;
  const mag = Number.isFinite(magnitude) ? Math.max(0, magnitude) : 0;

  for (let i = 0; i < target.statuses.length; i += 1) {
    const existing = target.statuses[i];
    if (existing.kind !== kind) continue;
    existing.remaining = Math.max(existing.remaining, duration);
    existing.magnitude = Math.max(existing.magnitude, mag);
    return true;
  }
  target.statuses.push({ kind, remaining: duration, magnitude: mag });
  return true;
}

/**
 * Advance all status effects by dt seconds. Expired effects are removed.
 * Damage over time is continuous and time-based, so it is frame-rate
 * independent.
 */
export function tickStatusEffects(
  statuses: StatusEffectState[],
  dt: number,
  options: StatusTickOptions = {},
): StatusTickResult {
  let damage = 0;
  let frozen = false;
  let speedMultiplier = 1;

  if (dt > 0) {
    for (let i = 0; i < statuses.length; i += 1) {
      const effect = statuses[i];
      const active = Math.min(Math.max(0, effect.remaining), dt);
      if (
        (effect.kind === "burn" || effect.kind === "poison") &&
        effect.remaining > 0
      ) {
        damage += effect.magnitude * active;
      }
      effect.remaining = Math.max(0, effect.remaining - dt);
    }
    for (let i = statuses.length - 1; i >= 0; i -= 1) {
      if (statuses[i].remaining <= 0) statuses.splice(i, 1);
    }
    for (let i = 0; i < statuses.length; i += 1) {
      const effect = statuses[i];
      if (effect.kind === "freeze") {
        if (!options.ccImmune) frozen = true;
      } else if (effect.kind === "shock") {
        speedMultiplier *= 1 - clamp(effect.magnitude, 0, 0.9);
      }
    }
  }

  if (frozen) speedMultiplier = 0;
  return {
    damage,
    frozen,
    speedMultiplier,
    controlMultiplier: frozen ? 0 : 1,
  };
}

/* ------------------------------------------------------------------ */
/* Knockback                                                           */
/* ------------------------------------------------------------------ */

export type KnockbackTarget = {
  knockX: number;
  knockY: number;
};

/** Add a velocity impulse along (dirX, dirY). Force is in world units/sec. */
export function applyKnockback(
  target: KnockbackTarget,
  dirX: number,
  dirY: number,
  force: number,
): void {
  const length = Math.hypot(dirX, dirY);
  if (length < 0.0001 || !(force > 0)) return;
  target.knockX += (dirX / length) * force;
  target.knockY += (dirY / length) * force;
}

/** Decay knockback velocity over time and snap tiny values to zero. */
export function decayKnockback(target: KnockbackTarget, dt: number): void {
  const damping = Math.exp(-Math.max(0, dt) * 9);
  target.knockX *= damping;
  target.knockY *= damping;
  if (Math.abs(target.knockX) < 0.01) target.knockX = 0;
  if (Math.abs(target.knockY) < 0.01) target.knockY = 0;
}

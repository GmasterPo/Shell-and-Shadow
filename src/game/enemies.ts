import type { StatusEffectState } from "./combat";
import { hashSeed, type Rng } from "./rng";

/**
 * Data-driven enemy catalog and state. Pure data and small factories: no
 * DOM, Pixi or room imports. Each enemy kind maps to a reusable behavior
 * (chase, ranged, charger, area) plus configurable stats, so new enemies
 * only need a new entry here.
 */

export type EnemyKind =
  | "grunt"
  | "fast_grunt"
  | "spitter"
  | "heavy_grunt"
  | "charger"
  | "bloater";
export type EnemyTargetKind = EnemyKind | "warden";
export type EnemyBehavior =
  | "chase"
  | "evasive"
  | "ranged"
  | "charger"
  | "area";

/** Per-enemy AI phase for telegraphed attacks. */
export type EnemyAIPhase = "idle" | "windup" | "dash" | "recover" | "fuse";

/** High-level AI lifecycle state, readable by debug tools and future behaviors. */
export type EnemyAIState =
  | "idle"
  | "searching"
  | "pursuing"
  | "repositioning"
  | "attacking"
  | "taking_damage"
  | "stunned"
  | "dead";

/**
 * Reusable elite-ready modifier interface. Modifiers are pure data; define
 * them here or in future elite tables and apply them through
 * `applyEnemyModifiers` without changing AI code.
 */
export type EnemyModifier = {
  id: string;
  hpMul?: number;
  damageMul?: number;
  speedMul?: number;
  attackSpeedMul?: number;
  /** Flat damage reduction per hit, clamped at 0. */
  armor?: number;
  /** Multiplier on incoming damage (0.8 = 20% resistance). */
  resistance?: number;
  specialAbilities?: string[];
};

export type EnemyDef = {
  kind: EnemyKind;
  name: string;
  behavior: EnemyBehavior;
  hp: number;
  speed: number;
  radius: number;
  contactDamage: number;

  /** Ranged behavior. */
  fireInterval: number;
  bulletSpeed: number;
  bulletRadius: number;
  bulletDamage: number;
  bulletTtl: number;
  preferredMin: number;
  preferredMax: number;
  range: number;

  /** Charger behavior. */
  chargeRange: number;
  chargeWindup: number;
  chargeSpeed: number;
  chargeDuration: number;
  chargeRecover: number;
  chargeDamage: number;

  /** Area (fuse and blast) behavior. */
  fuseRange: number;
  fuseTime: number;
  blastRadius: number;
  blastDamage: number;

  /** Elite modifier hooks (optional on baseline definitions). */
  armor?: number;
  resistance?: number;
  specialAbilities?: string[];
};

const NO_RANGED = {
  fireInterval: 0,
  bulletSpeed: 0,
  bulletRadius: 0,
  bulletDamage: 0,
  bulletTtl: 0,
  preferredMin: 0,
  preferredMax: 0,
  range: 0,
};

const NO_CHARGE = {
  chargeRange: 0,
  chargeWindup: 0,
  chargeSpeed: 0,
  chargeDuration: 0,
  chargeRecover: 0,
  chargeDamage: 0,
};

const NO_AREA = {
  fuseRange: 0,
  fuseTime: 0,
  blastRadius: 0,
  blastDamage: 0,
};

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  grunt: {
    ...NO_RANGED,
    ...NO_CHARGE,
    ...NO_AREA,
    kind: "grunt",
    name: "Basic Grunt",
    behavior: "chase",
    hp: 30,
    speed: 65,
    radius: 8,
    contactDamage: 5,
  },
  fast_grunt: {
    ...NO_RANGED,
    ...NO_CHARGE,
    ...NO_AREA,
    kind: "fast_grunt",
    name: "Fast Grunt",
    behavior: "evasive",
    hp: 20,
    speed: 105,
    radius: 7,
    contactDamage: 4,
  },
  spitter: {
    ...NO_CHARGE,
    ...NO_AREA,
    kind: "spitter",
    name: "Ranged Grunt",
    behavior: "ranged",
    hp: 25,
    speed: 40,
    radius: 8,
    contactDamage: 6,
    fireInterval: 1.8,
    bulletSpeed: 112,
    bulletRadius: 3.8,
    bulletDamage: 6,
    bulletTtl: 3.2,
    preferredMin: 70,
    preferredMax: 120,
    range: 190,
  },
  heavy_grunt: {
    ...NO_RANGED,
    ...NO_AREA,
    kind: "heavy_grunt",
    name: "Heavy Grunt",
    behavior: "charger",
    hp: 80,
    speed: 35,
    radius: 11,
    contactDamage: 12,
    chargeRange: 115,
    chargeWindup: 0.8,
    chargeSpeed: 155,
    chargeDuration: 0.5,
    chargeRecover: 1.6,
    chargeDamage: 18,
  },
  charger: {
    ...NO_RANGED,
    ...NO_AREA,
    kind: "charger",
    name: "Charger",
    behavior: "charger",
    hp: 32,
    speed: 44,
    radius: 9,
    contactDamage: 8,
    chargeRange: 130,
    chargeWindup: 0.5,
    chargeSpeed: 210,
    chargeDuration: 0.36,
    chargeRecover: 1.2,
    chargeDamage: 14,
  },
  bloater: {
    ...NO_RANGED,
    ...NO_CHARGE,
    kind: "bloater",
    name: "Bloater",
    behavior: "area",
    hp: 28,
    speed: 30,
    radius: 9,
    contactDamage: 6,
    fuseRange: 46,
    fuseTime: 0.8,
    blastRadius: 44,
    blastDamage: 16,
  },
};

export type EnemyState = {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  hitFlash: number;
  fireTimer: number;
  facingX: number;
  facingY: number;
  /** Seconds until the enemy finishes rising from its spawn point. */
  spawnDelay: number;
  wobble: number;
  /** Knockback velocity, decayed every step. */
  knockX: number;
  knockY: number;
  /** Active burn/poison/shock/freeze effects. */
  statuses: StatusEffectState[];
  /** Crowd-control immune enemies ignore freeze. */
  ccImmune: boolean;
  aiPhase: EnemyAIPhase;
  /** High-level AI state for debug tools and future behaviors. */
  aiState: EnemyAIState;
  /** Countdown for the current telegraphed phase. */
  aiTimer: number;
  chargeDirX: number;
  chargeDirY: number;
};

/** Apply elite-ready modifiers to a base definition without mutating it. */
export function applyEnemyModifiers(
  base: EnemyDef,
  modifiers: readonly EnemyModifier[],
): EnemyDef {
  if (modifiers.length === 0) return { ...base };
  let hpMul = 1;
  let damageMul = 1;
  let speedMul = 1;
  let attackSpeedMul = 1;
  let armor = base.armor ?? 0;
  let resistance = base.resistance ?? 1;
  const abilities = new Set(base.specialAbilities ?? []);
  for (const mod of modifiers) {
    if (mod.hpMul !== undefined) hpMul *= mod.hpMul;
    if (mod.damageMul !== undefined) damageMul *= mod.damageMul;
    if (mod.speedMul !== undefined) speedMul *= mod.speedMul;
    if (mod.attackSpeedMul !== undefined) attackSpeedMul *= mod.attackSpeedMul;
    if (mod.armor !== undefined) armor += mod.armor;
    if (mod.resistance !== undefined) resistance *= mod.resistance;
    for (const ability of mod.specialAbilities ?? []) abilities.add(ability);
  }
  const fireInterval =
    base.fireInterval > 0
      ? base.fireInterval / Math.max(0.05, attackSpeedMul)
      : base.fireInterval;
  return {
    ...base,
    hp: Math.max(1, Math.round(base.hp * hpMul)),
    speed: base.speed * speedMul,
    contactDamage: base.contactDamage * damageMul,
    chargeDamage: base.chargeDamage * damageMul,
    blastDamage: base.blastDamage * damageMul,
    bulletDamage: base.bulletDamage * damageMul,
    fireInterval,
    armor,
    resistance: Math.max(0, resistance),
    specialAbilities: [...abilities],
  };
}

export function createEnemyState(
  id: number,
  kind: EnemyKind,
  point: { x: number; y: number },
  delay: number,
): EnemyState {
  const def = ENEMY_DEFS[kind];
  return {
    id,
    kind,
    x: point.x,
    y: point.y,
    vx: 0,
    vy: 0,
    hp: def.hp,
    maxHp: def.hp,
    radius: def.radius,
    hitFlash: 0,
    fireTimer: 0.9 + (id % 3) * 0.35,
    facingX: 0,
    facingY: 1,
    spawnDelay: delay,
    wobble: (id * 1.7) % (Math.PI * 2),
    knockX: 0,
    knockY: 0,
    statuses: [],
    ccImmune: false,
    aiPhase: "idle",
    aiState: delay > 0 ? "idle" : "searching",
    aiTimer: 0,
    chargeDirX: 0,
    chargeDirY: 1,
  };
}

/**
 * Wave composition. The plan is chosen deterministically from the room seed
 * and room id, so the same seed always gives the same foes without drawing
 * from (and shifting) the combat RNG stream.
 */
export const WAVE_PLANS: readonly (readonly EnemyKind[])[] = [
  // Milestone 1 core archetypes: Basic, Fast, Ranged and Heavy Grunts.
  ["grunt", "fast_grunt", "spitter", "grunt"],
  ["grunt", "heavy_grunt", "spitter", "fast_grunt"],
  ["fast_grunt", "grunt", "spitter", "heavy_grunt"],
  // Extra Phase 1 archetypes stay available in later plan variants.
  ["grunt", "charger", "spitter", "grunt"],
  ["bloater", "grunt", "spitter", "charger"],
];

/**
 * Pick a wave plan with the injected RNG (all enemy spawning uses the
 * caller's Rng). Without an rng, a stable seed hash keeps saved/replayed
 * rooms reproducible for tooling and tests.
 */
export function wavePlanFor(
  seed: string,
  roomId: string,
  rng?: Rng,
): EnemyKind[] {
  const index = rng
    ? Math.min(WAVE_PLANS.length - 1, Math.floor(rng() * WAVE_PLANS.length))
    : hashSeed(`${seed}:wave:${roomId}`) % WAVE_PLANS.length;
  return [...WAVE_PLANS[index]];
}

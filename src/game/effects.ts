/**
 * Lightweight visual effects fed by combat events. Pure data, no renderer
 * imports: the Pixi renderer (or any other renderer) reads these lists.
 */

export type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  /** Hex color, Pixi-ready. */
  color: number;
  drag: number;
};

export type RingEffect = {
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  maxLife: number;
  /** Hex color, Pixi-ready. */
  color: number;
  alpha: number;
  width: number;
  delay: number;
};

/** Soft additive light: muzzle flashes, explosions and pickups. */
export type GlowEffect = {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  /** Hex color, Pixi-ready. */
  color: number;
  alpha: number;
};

export type DamageNumber = {
  x: number;
  y: number;
  value: number;
  critical: boolean;
  life: number;
  maxLife: number;
};

export type Effects = {
  sparks: Spark[];
  rings: RingEffect[];
  glows: GlowEffect[];
  numbers: DamageNumber[];
};

export type TrailPoint = {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  rolling: boolean;
};

const TAU = Math.PI * 2;
const PARTICLE_COLORS = [0xffe4b2, 0xe8b86c, 0xffb07a, 0xfff7e6];

export function createEffects(): Effects {
  return { sparks: [], rings: [], glows: [], numbers: [] };
}

/** Add a floating damage number (render-only, grounded at x/y). */
export function addDamageNumber(
  effects: Effects,
  x: number,
  y: number,
  value: number,
  critical = false,
): void {
  if (!(value > 0)) return;
  effects.numbers.push({
    x,
    y,
    value: Math.max(1, Math.round(value)),
    critical,
    life: 0.55,
    maxLife: 0.55,
  });
  if (effects.numbers.length > 32) {
    effects.numbers.splice(0, effects.numbers.length - 32);
  }
}

export function addGlow(
  effects: Effects,
  glow: Omit<GlowEffect, "life"> & { life?: number },
): void {
  const life = glow.life ?? glow.maxLife;
  effects.glows.push({ ...glow, life, maxLife: Math.max(0.01, glow.maxLife) });
  if (effects.glows.length > 40) {
    effects.glows.splice(0, effects.glows.length - 40);
  }
}

export function addRing(
  effects: Effects,
  ring: Omit<RingEffect, "life" | "delay" | "alpha"> & {
    delay?: number;
    alpha?: number;
  },
): void {
  effects.rings.push({
    ...ring,
    alpha: ring.alpha ?? 0.68,
    life: ring.maxLife,
    delay: ring.delay ?? 0,
  });
  if (effects.rings.length > 24) {
    effects.rings.splice(0, effects.rings.length - 24);
  }
}

export function addSparks(
  effects: Effects,
  x: number,
  y: number,
  count: number,
  options: {
    colors?: number[];
    speedMin?: number;
    speedMax?: number;
    life?: number;
    sizeMin?: number;
    sizeMax?: number;
    drag?: number;
  } = {},
): void {
  const colors = options.colors ?? PARTICLE_COLORS;
  const speedMin = options.speedMin ?? 20;
  const speedMax = options.speedMax ?? 110;
  const life = options.life ?? 0.42;
  const sizeMin = options.sizeMin ?? 0.5;
  const sizeMax = options.sizeMax ?? 1.4;
  const drag = options.drag ?? 2.4;

  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * TAU;
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    const sparkLife = life * (0.55 + Math.random() * 0.45);
    effects.sparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: sparkLife,
      maxLife: sparkLife,
      size: sizeMin + Math.random() * (sizeMax - sizeMin),
      color: colors[Math.floor(Math.random() * colors.length)],
      drag,
    });
  }

  if (effects.sparks.length > 320) {
    effects.sparks.splice(0, effects.sparks.length - 320);
  }
}

export function updateEffects(effects: Effects, dt: number): void {
  for (const spark of effects.sparks) {
    spark.life -= dt;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    const damping = Math.exp(-spark.drag * dt);
    spark.vx *= damping;
    spark.vy *= damping;
  }
  effects.sparks = effects.sparks.filter((spark) => spark.life > 0);

  for (const ring of effects.rings) {
    ring.life -= dt;
  }
  effects.rings = effects.rings.filter((ring) => ring.life > 0);

  for (const glow of effects.glows) {
    glow.life -= dt;
  }
  effects.glows = effects.glows.filter((glow) => glow.life > 0);

  for (const number of effects.numbers) {
    number.life -= dt;
    number.y -= 22 * dt;
  }
  effects.numbers = effects.numbers.filter((number) => number.life > 0);
}

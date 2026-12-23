import type { GameMode } from "./modes";

/**
 * Unified RNG module for gameplay, map generation, loot and chest rewards.
 *
 * Rules:
 * - Story and Endless use plain Math.random() for standard runs.
 * - Weekly Tower Climb always uses a deterministic Mulberry32 stream derived
 *   from the weekly seed, so every player gets the same sequence.
 * - An explicitly entered practice seed (Story/Endless) also uses Mulberry32.
 *   That keeps the earlier "same seed, same rooms" feature intact while the
 *   default for those modes stays Math.random().
 *
 * This module has no DOM, renderer, Supabase or gameplay-state imports.
 * It is the only gameplay module that calls Math.random() directly.
 */

export type Rng = () => number;
/** `SeedInput` matches the type used by the room generator. */
export type SeedInput = string | number;
export type RngKind = "math-random" | "mulberry32";

const UINT32 = 4294967296;

/** FNV-1a hash with a final avalanche, used to seed the generator RNG. */
export function hashSeed(text: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 3266489909);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** Deterministic Mulberry32 generator. Same seed, same sequence. */
export function createSeededRng(seed: SeedInput): Rng {
  let state = hashSeed(String(seed)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32;
  };
}

/** Spec-named alias for createSeededRng. Same Mulberry32 sequence. */
export const createSeededRNG = createSeededRng;

/** Shared Math.random() source for Story, Endless and legacy callers. */
export const mathRandomRng: Rng = () => Math.random();

export type RngStream = {
  /** The raw function, so callers can pass it straight into simulations. */
  next: Rng;
  float(min: number, max: number): number;
  int(minInclusive: number, maxInclusive: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T | undefined;
  shuffle<T>(items: readonly T[]): T[];
};

/** Small typed helpers on top of any Rng function. Never draws extra values. */
export function createStream(rng: Rng): RngStream {
  const int = (minInclusive: number, maxInclusive: number): number => {
    const lo = Math.ceil(Math.min(minInclusive, maxInclusive));
    const hi = Math.floor(Math.max(minInclusive, maxInclusive));
    return lo + Math.floor(rng() * (hi - lo + 1));
  };
  return {
    next: rng,
    float(min, max) {
      return min + rng() * (max - min);
    },
    int,
    chance(probability) {
      return rng() < probability;
    },
    pick(items) {
      if (items.length === 0) return undefined;
      return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
    },
    shuffle(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
      }
      return out;
    },
  };
}

/** Fresh random seed drawn from the supplied RNG (never Math.random directly). */
export function randomSeed(rng: Rng): string {
  return `run-${Math.floor(rng() * 0xffffffff).toString(36)}`;
}

export type ModeRngOptions = {
  /** Explicit practice seed. Ignored for Weekly Tower Climb. */
  seed?: SeedInput | null;
  /** Weekly seed from weekly_challenges. Required for Weekly Tower Climb. */
  weeklySeed?: string | null;
};

export type ModeRng = {
  mode: GameMode;
  kind: RngKind;
  rng: Rng;
  label: string;
};

function hasSeed(seed: SeedInput | null | undefined): seed is SeedInput {
  if (typeof seed === "number") return Number.isFinite(seed);
  return typeof seed === "string" && seed.trim().length > 0;
}

/**
 * Pick the RNG source for a mode. Story and Endless default to Math.random().
 * Weekly Tower Climb ignores any player seed and always uses the weekly seed.
 */
export function createModeRng(
  mode: GameMode,
  options: ModeRngOptions = {},
): ModeRng {
  if (mode === "tower") {
    const weeklySeed =
      typeof options.weeklySeed === "string" ? options.weeklySeed.trim() : "";
    if (!weeklySeed) {
      throw new Error("Weekly Tower Climb needs a weekly seed.");
    }
    return {
      mode,
      kind: "mulberry32",
      rng: createSeededRng(`tower:${weeklySeed}`),
      label: `weekly:${weeklySeed}`,
    };
  }

  if (hasSeed(options.seed)) {
    const seed =
      typeof options.seed === "string" ? options.seed.trim() : options.seed;
    return {
      mode,
      kind: "mulberry32",
      rng: createSeededRng(seed),
      label: `practice:${seed}`,
    };
  }

  return { mode, kind: "math-random", rng: mathRandomRng, label: "math-random" };
}

/** Deterministic floor seed for Weekly Tower Climb (same for all players). */
export function towerFloorSeed(weeklySeed: string, floor: number): string {
  return `${weeklySeed}:floor:${Math.max(1, Math.floor(floor))}`;
}

/**
 * Deterministic per-floor stream for Weekly Tower Climb. Combat and loot use
 * separate streams, so a chest reward never depends on how a fight went.
 */
export function towerFloorRng(
  weeklySeed: string,
  floor: number,
  stream: "combat" | "loot",
): Rng {
  return createSeededRng(
    `tower:${weeklySeed}:${stream}:${Math.max(1, Math.floor(floor))}`,
  );
}

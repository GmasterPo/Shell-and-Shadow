export type GameConfig = {
  world: { width: number; height: number };
  arena: { cx: number; cy: number; radius: number };
  player: {
    startX: number;
    startY: number;
    maxHp: number;
    radius: number;
    speed: number;
    rollSpeed: number;
    rollDuration: number;
    /** Total dodge-roll travel distance in world units. */
    rollDistance: number;
    /** Fake height of the roll arc, in world units. Visual only. */
    rollZHeight: number;
    iFrameDuration: number;
    rollCooldown: number;
    hitInvulnerability: number;
    fireInterval: number;
    /** Effective auto-aim range: player to target edge, in world units. */
    boltRange: number;
    boltDamage: number;
    /** Chance per hit in [0, 1]. Zero skips the RNG draw. */
    critChance: number;
    critMultiplier: number;
    /** Knockback impulse on hit, in world units/sec. */
    knockback: number;
    boltSpeed: number;
    boltRadius: number;
  };
  boss: {
    x: number;
    y: number;
    maxHp: number;
    radius: number;
    turretOrbit: number;
    turretRadius: number;
    contactDamage: number;
  };
  patterns: {
    openingDelay: number;
    cycleGap: number;
    turretSpinSpeed: number;
    radial: {
      windup: number;
      rings: number;
      ringGap: number;
      bulletCount: number;
      bulletSpeed: number;
      bulletRadius: number;
      bulletDamage: number;
      bulletTtl: number;
      rotationPerVolley: number;
    };
    burst: {
      windup: number;
      volleys: number;
      shotsPerVolley: number;
      spread: number;
      volleyGap: number;
      bulletSpeed: number;
      bulletRadius: number;
      bulletDamage: number;
      bulletTtl: number;
      aimJitter: number;
    };
  };
  tuning: {
    highIntensityThreshold: number;
    highIntensityGapScale: number;
    lowHealthSpeedBoost: number;
    extraBurstVolley: number;
  };
};

export const DEFAULT_CONFIG: GameConfig = {
  // World units match the generated room: 22x14 tiles on a 16x16 grid.
  world: { width: 352, height: 224 },
  arena: { cx: 176, cy: 120, radius: 96 },
  player: {
    startX: 176,
    startY: 120,
    maxHp: 100,
    radius: 7,
    speed: 140,
    rollSpeed: 260,
    rollDuration: 0.32,
    rollDistance: 56,
    rollZHeight: 14,
    iFrameDuration: 0.3,
    rollCooldown: 0.62,
    hitInvulnerability: 0.75,
    fireInterval: 0.35,
    boltRange: 350,
    boltDamage: 10,
    critChance: 0,
    critMultiplier: 1.6,
    knockback: 28,
    boltSpeed: 320,
    boltRadius: 4,
  },
  boss: {
    x: 176,
    y: 120,
    maxHp: 900,
    radius: 30,
    turretOrbit: 46,
    turretRadius: 9,
    contactDamage: 14,
  },
  patterns: {
    openingDelay: 1.8,
    cycleGap: 1.15,
    turretSpinSpeed: 0.55,
    radial: {
      windup: 0.8,
      rings: 2,
      ringGap: 0.4,
      bulletCount: 7,
      bulletSpeed: 112,
      bulletRadius: 4.4,
      bulletDamage: 10,
      bulletTtl: 4.2,
      rotationPerVolley: 0.22,
    },
    burst: {
      windup: 0.62,
      volleys: 3,
      shotsPerVolley: 2,
      spread: 0.16,
      volleyGap: 0.17,
      bulletSpeed: 188,
      bulletRadius: 4.2,
      bulletDamage: 11,
      bulletTtl: 4.0,
      aimJitter: 0.055,
    },
  },
  tuning: {
    highIntensityThreshold: 0.3,
    highIntensityGapScale: 0.78,
    lowHealthSpeedBoost: 1.12,
    extraBurstVolley: 1,
  },
};

type NumericRecord = Record<string, unknown>;

function isRecord(value: unknown): value is NumericRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeNumbers<T>(base: T, patch: unknown): T {
  if (!isRecord(base) || !isRecord(patch)) return base;
  const out: NumericRecord = { ...base };

  for (const key of Object.keys(base)) {
    if (!(key in patch)) continue;
    const baseValue = base[key];
    const patchValue = patch[key];

    if (typeof baseValue === "number") {
      if (
        typeof patchValue !== "number" ||
        !Number.isFinite(patchValue) ||
        patchValue < 0
      ) {
        continue;
      }
      let next = patchValue;
      if (Number.isInteger(baseValue)) next = Math.round(next);
      if (baseValue > 0) {
        next = Math.min(Math.max(next, baseValue * 0.25), baseValue * 4);
      }
      out[key] = next;
    } else if (isRecord(baseValue) && isRecord(patchValue)) {
      out[key] = mergeNumbers(baseValue, patchValue);
    }
  }

  return out as T;
}

const REMOTE_ROOTS = ["player", "boss", "patterns", "tuning"] as const;

/** Merge a partial remote config into the defaults. Unknown or invalid values are ignored. */
export function withConfigOverrides(raw: unknown): GameConfig {
  if (!isRecord(raw)) return DEFAULT_CONFIG;
  const patch: NumericRecord = {};
  for (const root of REMOTE_ROOTS) {
    if (root in raw) patch[root] = raw[root];
  }
  return mergeNumbers(DEFAULT_CONFIG, patch);
}

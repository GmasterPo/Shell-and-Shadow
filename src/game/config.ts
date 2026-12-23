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
    /** Fake height of the roll arc, in world units. Visual only. */
    rollZHeight: number;
    iFrameDuration: number;
    rollCooldown: number;
    hitInvulnerability: number;
    fireInterval: number;
    boltDamage: number;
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
  world: { width: 900, height: 900 },
  arena: { cx: 450, cy: 450, radius: 310 },
  player: {
    startX: 450,
    startY: 668,
    maxHp: 100,
    radius: 14,
    speed: 252,
    rollSpeed: 580,
    rollDuration: 0.32,
    rollZHeight: 30,
    iFrameDuration: 0.3,
    rollCooldown: 0.62,
    hitInvulnerability: 0.65,
    fireInterval: 0.24,
    boltDamage: 11,
    boltSpeed: 760,
    boltRadius: 4.5,
  },
  boss: {
    x: 450,
    y: 450,
    maxHp: 1620,
    radius: 48,
    turretOrbit: 74,
    turretRadius: 13,
    contactDamage: 18,
  },
  patterns: {
    openingDelay: 1.8,
    cycleGap: 1.15,
    turretSpinSpeed: 0.55,
    radial: {
      windup: 0.8,
      rings: 2,
      ringGap: 0.34,
      bulletCount: 10,
      bulletSpeed: 128,
      bulletRadius: 5.8,
      bulletDamage: 12,
      bulletTtl: 5.6,
      rotationPerVolley: 0.2,
    },
    burst: {
      windup: 0.62,
      volleys: 3,
      shotsPerVolley: 3,
      spread: 0.18,
      volleyGap: 0.16,
      bulletSpeed: 236,
      bulletRadius: 5.2,
      bulletDamage: 13,
      bulletTtl: 4.6,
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

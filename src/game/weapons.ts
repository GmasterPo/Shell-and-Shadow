import type { GameConfig } from "./config";

/**
 * Data-driven weapon definitions, firing patterns and the weapon controller.
 * Pure TypeScript: no DOM, Pixi or state imports.
 *
 * Milestone 1 exposes one basic firearm whose numbers come from
 * `GameConfig.player` so live config overrides keep working. Firing patterns
 * are separate from weapon definitions: the single-shot pattern is active,
 * while burst, spread, radial, charge, beam and multi-projectile patterns are
 * implemented and tested for later content without adding extra weapons now.
 */

export type FiringPatternKind =
  | "single"
  | "burst"
  | "spread"
  | "radial"
  | "charge"
  | "beam"
  | "multi";

export type FiringPattern = {
  kind: FiringPatternKind;
  /** Number of projectiles or bolts in one trigger. */
  shots?: number;
  /** Total spread angle in radians (spread/multi patterns). */
  spreadRadians?: number;
  /** Delay between burst shots in seconds. */
  interval?: number;
  /** Charge time before a charged shot releases. */
  chargeTime?: number;
  /** Duration of a beam attack in seconds. */
  beamDuration?: number;
  /** Damage multiplier applied to each spawned projectile. */
  damageScale?: number;
};

export type ShotSpec = {
  /** Angle offset from the aim direction, in radians. */
  angleOffset: number;
  /** Delay before this shot fires, in seconds. */
  delay: number;
  speedScale: number;
  damageScale: number;
};

export type FiringPatternResult = {
  kind: FiringPatternKind;
  shots: ShotSpec[];
  requiresCharge: boolean;
  chargeTime: number;
  beamDuration: number;
  continuous: boolean;
};

export type WeaponDef = {
  id: string;
  name: string;
  damage: number;
  fireInterval: number;
  projectileSpeed: number;
  projectileRadius: number;
  /** Projectile sprite footprint in pixels (square). */
  projectileSize: number;
  /** Effective auto-aim range from the player to the target edge. */
  range: number;
  projectileTtl: number;
  /** Extra enemies a bolt can pass through after its first hit (0 = none). */
  penetration: number;
  critChance: number;
  critMultiplier: number;
  knockback: number;
  firingPattern: FiringPattern;
};

export const DEFAULT_WEAPON_ID = "bolt-caster";

/** Curated weapon catalog. Stats still resolve through `weaponFromConfig`. */
export const WeaponDefinitions = {
  [DEFAULT_WEAPON_ID]: {
    id: DEFAULT_WEAPON_ID,
    name: "Bolt Caster",
    firingPattern: { kind: "single", shots: 1 } as FiringPattern,
  },
} as const;

export type WeaponDefinitionId = keyof typeof WeaponDefinitions;

export const FIRING_PATTERNS = {
  single: (): FiringPattern => ({ kind: "single", shots: 1 }),
  burst: (shots = 3, interval = 0.08): FiringPattern => ({
    kind: "burst",
    shots,
    interval,
  }),
  spread: (shots = 5, spreadRadians = 0.5): FiringPattern => ({
    kind: "spread",
    shots,
    spreadRadians,
  }),
  radial: (shots = 8): FiringPattern => ({ kind: "radial", shots }),
  charge: (chargeTime = 0.6, damageScale = 2): FiringPattern => ({
    kind: "charge",
    shots: 1,
    chargeTime,
    damageScale,
  }),
  beam: (beamDuration = 0.35): FiringPattern => ({
    kind: "beam",
    shots: 1,
    beamDuration,
  }),
  multi: (shots = 2, spreadRadians = 0.12): FiringPattern => ({
    kind: "multi",
    shots,
    spreadRadians,
  }),
} as const;

function clampShots(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(64, Math.round(value)));
}

/**
 * FiringPatternSystem: turn a firing pattern into concrete shot specs.
 * Offsets are relative to the aim direction, so callers rotate by the same
 * aim angle and stay independent from rendering.
 */
export const FiringPatternSystem = {
  resolve(pattern: FiringPattern): FiringPatternResult {
    const shots = clampShots(pattern.shots);
    const damageScale = pattern.damageScale ?? 1;
    const spread = Math.max(0, pattern.spreadRadians ?? 0.5);
    const base = {
      kind: pattern.kind,
      requiresCharge: pattern.kind === "charge",
      chargeTime: pattern.kind === "charge" ? Math.max(0, pattern.chargeTime ?? 0.6) : 0,
      beamDuration: pattern.kind === "beam" ? Math.max(0, pattern.beamDuration ?? 0.35) : 0,
      continuous: pattern.kind === "beam",
    };
    const single: ShotSpec[] = [
      { angleOffset: 0, delay: 0, speedScale: 1, damageScale },
    ];

    switch (pattern.kind) {
      case "single":
      case "charge":
      case "beam":
        return { ...base, shots: single };
      case "burst": {
        const interval = Math.max(0, pattern.interval ?? 0.08);
        const out: ShotSpec[] = [];
        for (let i = 0; i < shots; i += 1) {
          out.push({
            angleOffset: 0,
            delay: i * interval,
            speedScale: 1,
            damageScale,
          });
        }
        return { ...base, shots: out };
      }
      case "spread":
      case "multi": {
        const out: ShotSpec[] = [];
        if (shots === 1) {
          out.push({ angleOffset: 0, delay: 0, speedScale: 1, damageScale });
        } else {
          const step = spread / (shots - 1);
          for (let i = 0; i < shots; i += 1) {
            out.push({
              angleOffset: -spread / 2 + step * i,
              delay: 0,
              speedScale: 1,
              damageScale,
            });
          }
        }
        return { ...base, shots: out };
      }
      case "radial": {
        const out: ShotSpec[] = [];
        for (let i = 0; i < shots; i += 1) {
          out.push({
            angleOffset: (Math.PI * 2 * i) / shots,
            delay: 0,
            speedScale: 1,
            damageScale,
          });
        }
        return { ...base, shots: out };
      }
    }
  },

  /** Apply a shot angle offset to an aim vector. */
  rotate(aimX: number, aimY: number, angle: number): { x: number; y: number } {
    if (angle === 0) return { x: aimX, y: aimY };
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return { x: aimX * cos - aimY * sin, y: aimX * sin + aimY * cos };
  },
} as const;

export function weaponFromConfig(
  config: GameConfig,
  id: WeaponDefinitionId = DEFAULT_WEAPON_ID,
): WeaponDef {
  const p = config.player;
  const definition = WeaponDefinitions[id] ?? WeaponDefinitions[DEFAULT_WEAPON_ID];
  return {
    id: definition.id,
    name: definition.name,
    damage: p.boltDamage,
    fireInterval: p.fireInterval,
    projectileSpeed: p.boltSpeed,
    projectileRadius: p.boltRadius,
    projectileSize: 8,
    range: p.boltRange,
    projectileTtl: 1.5,
    penetration: 0,
    critChance: p.critChance,
    critMultiplier: p.critMultiplier,
    knockback: p.knockback,
    firingPattern: definition.firingPattern,
  };
}

/** Seconds between shots. Never below the 0.04 s safety floor. */
export function fireCooldown(weapon: WeaponDef): number {
  return Math.max(0.04, weapon.fireInterval);
}

/**
 * WeaponController: owns the trigger cooldown for one weapon instance and
 * asks FiringPatternSystem for shot specs when the trigger is ready.
 */
export class WeaponController {
  readonly weapon: WeaponDef;
  private cooldown = 0;
  private charge = 0;

  constructor(weapon: WeaponDef) {
    this.weapon = weapon;
  }

  get ready(): boolean {
    return this.cooldown <= 0;
  }

  get cooldownRemaining(): number {
    return this.cooldown;
  }

  get chargeProgress(): number {
    const needed = FiringPatternSystem.resolve(this.weapon.firingPattern).chargeTime;
    if (needed <= 0) return 0;
    return Math.min(1, this.charge / needed);
  }

  tick(dt: number): void {
    const step = Math.max(0, dt);
    this.cooldown = Math.max(0, this.cooldown - step);
    if (this.cooldown < fireCooldown(this.weapon)) {
      this.charge = Math.min(
        FiringPatternSystem.resolve(this.weapon.firingPattern).chargeTime,
        this.charge + step,
      );
    }
  }

  /** Fire when ready. Returns shot specs or null when cooling down. */
  fire(): FiringPatternResult | null {
    if (!this.ready) return null;
    const result = FiringPatternSystem.resolve(this.weapon.firingPattern);
    if (result.requiresCharge) {
      // Charge patterns need chargeProgress >= 1 before release.
      if (this.chargeProgress < 1) return null;
      this.charge = 0;
    }
    this.cooldown = fireCooldown(this.weapon);
    return result;
  }

  reset(): void {
    this.cooldown = 0;
    this.charge = 0;
  }
}

/** WeaponSystem: factory and shared entry points for weapon control. */
export const WeaponSystem = {
  create(config: GameConfig, id: WeaponDefinitionId = DEFAULT_WEAPON_ID): WeaponController {
    return new WeaponController(weaponFromConfig(config, id));
  },
  fire(controller: WeaponController): FiringPatternResult | null {
    return controller.fire();
  },
  definitions: WeaponDefinitions,
} as const;

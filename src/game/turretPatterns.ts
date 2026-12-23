import type { BossState, Bullet, CombatState, Rng } from "./combatSim";
import type { GameConfig } from "./config";
import { mathRandomRng } from "./rng";

export type PatternKind = "radial" | "burst";
export type PatternPhase = "idle" | "windup" | "firing";

export type PatternState = {
  kind: PatternKind;
  phase: PatternPhase;
  timer: number;
  phaseTotal: number;
  cycle: number;
  ringsLeft: number;
  ringIndex: number;
  volleysLeft: number;
  shotIndex: number;
  aimAngle: number;
  offset: number;
  intensity: number;
};

export type PatternEvent = {
  type: "pattern-start" | "volley" | "pattern-end";
  pattern: PatternKind;
  cycle: number;
};

export type PatternStepResult = {
  state: CombatState;
  pattern: PatternState;
  events: PatternEvent[];
};

const TAU = Math.PI * 2;

export function createPatternState(config: GameConfig): PatternState {
  const timer = Math.max(0.1, config.patterns.openingDelay);
  return {
    kind: "radial",
    phase: "idle",
    timer,
    phaseTotal: timer,
    cycle: 1,
    ringsLeft: 0,
    ringIndex: 0,
    volleysLeft: 0,
    shotIndex: 0,
    aimAngle: -Math.PI / 2,
    offset: 0,
    intensity: 0,
  };
}

export function patternLabel(kind: PatternKind): string {
  return kind === "radial" ? "Radial Ring" : "Aimed Burst";
}

export function turretPositions(boss: BossState): { x: number; y: number }[] {
  return [0, 1].map((index) => {
    const angle = boss.turretAngle + index * Math.PI;
    return {
      x: boss.x + Math.cos(angle) * boss.turretOrbit,
      y: boss.y + Math.sin(angle) * boss.turretOrbit,
    };
  });
}

/**
 * Advance the Warden's two Phase 1 patterns: expanding radial rings and aimed bursts.
 * Emits bullets into the shared combat bullet list.
 */
export function stepTurretPatterns(
  state: CombatState,
  previous: PatternState,
  dt: number,
  config: GameConfig,
  random: Rng = mathRandomRng,
): PatternStepResult {
  const events: PatternEvent[] = [];
  if (state.status !== "playing") {
    return { state, pattern: previous, events };
  }

  const step = Math.max(0, Math.min(dt, 0.05));
  const p: PatternState = { ...previous };
  const boss = state.boss;
  const { patterns, tuning } = config;
  const radial = patterns.radial;
  const burst = patterns.burst;

  const healthRatio = boss.hp / Math.max(1, boss.maxHp);
  p.intensity = Math.min(1, Math.max(0, 1 - healthRatio));
  const isHigh = healthRatio <= tuning.highIntensityThreshold;

  const spin = patterns.turretSpinSpeed;
  const spinMultiplier = p.phase === "windup" ? 2.6 : p.phase === "firing" ? 1.5 : 1;
  const turretAngle = boss.turretAngle + spin * spinMultiplier * step;

  const added: Bullet[] = [];
  let nextBulletId = state.nextBulletId;

  const aimAtPlayer = () =>
    Math.atan2(state.player.y - boss.y, state.player.x - boss.x);

  const spawnBullet = (
    kind: "ring" | "burst",
    x: number,
    y: number,
    angle: number,
    speed: number,
    radius: number,
    damage: number,
    ttl: number,
  ) => {
    added.push({
      id: nextBulletId++,
      owner: "boss",
      kind,
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      damage,
      ttl,
      age: 0,
      grazed: false,
      seed: random(),
    });
  };

  const speedBoost = isHigh ? tuning.lowHealthSpeedBoost : 1;

  const fireRadialRing = () => {
    const count = Math.max(3, Math.round(radial.bulletCount));
    const rings = Math.max(1, Math.round(radial.rings));
    const speed = radial.bulletSpeed * speedBoost;

    for (let turret = 0; turret < 2; turret += 1) {
      const angle = turretAngle + turret * Math.PI;
      const tx = boss.x + Math.cos(angle) * boss.turretOrbit;
      const ty = boss.y + Math.sin(angle) * boss.turretOrbit;
      const gapOffset = (p.ringIndex % 2) * (Math.PI / count);

      for (let k = 0; k < count; k += 1) {
        const shotAngle =
          p.offset + gapOffset + (k / count) * TAU + (turret * Math.PI) / count;
        const muzzle = boss.turretRadius + radial.bulletRadius + 4;
        spawnBullet(
          "ring",
          tx + Math.cos(shotAngle) * muzzle,
          ty + Math.sin(shotAngle) * muzzle,
          shotAngle,
          speed,
          radial.bulletRadius,
          radial.bulletDamage,
          radial.bulletTtl,
        );
      }
    }

    p.offset += radial.rotationPerVolley;
    p.offset %= TAU;
    // Keep the ring count used for later logic honest after any remote change.
    p.ringsLeft = Math.min(p.ringsLeft, rings);
  };

  const fireBurstVolley = () => {
    const count = Math.max(1, Math.round(burst.shotsPerVolley));
    const speed = burst.bulletSpeed * speedBoost;

    for (let turret = 0; turret < 2; turret += 1) {
      const orbit = turretAngle + turret * Math.PI;
      const tx = boss.x + Math.cos(orbit) * boss.turretOrbit;
      const ty = boss.y + Math.sin(orbit) * boss.turretOrbit;
      const baseAngle =
        Math.atan2(state.player.y - ty, state.player.x - tx) +
        (random() * 2 - 1) * burst.aimJitter;

      for (let k = 0; k < count; k += 1) {
        const spread =
          count === 1 ? 0 : (k / (count - 1) - 0.5) * 2 * burst.spread;
        const shotAngle = baseAngle + spread;
        const muzzle = boss.turretRadius + burst.bulletRadius + 7;
        spawnBullet(
          "burst",
          tx + Math.cos(shotAngle) * muzzle,
          ty + Math.sin(shotAngle) * muzzle,
          shotAngle,
          speed,
          burst.bulletRadius,
          burst.bulletDamage,
          burst.bulletTtl,
        );
      }
    }
  };

  const endPattern = () => {
    events.push({ type: "pattern-end", pattern: p.kind, cycle: p.cycle });
    const gapScale = isHigh ? tuning.highIntensityGapScale : 1;
    const gap = Math.max(0.25, patterns.cycleGap * gapScale);
    p.phase = "idle";
    p.timer = gap;
    p.phaseTotal = gap;
    p.kind = p.kind === "radial" ? "burst" : "radial";
    p.cycle += 1;
    p.ringsLeft = 0;
    p.volleysLeft = 0;
    p.shotIndex = 0;
  };

  if (p.phase === "idle") {
    p.timer -= step;
    if (p.timer <= 0) {
      p.phase = "windup";
      p.phaseTotal =
        p.kind === "radial"
          ? Math.max(0.05, radial.windup)
          : Math.max(0.05, burst.windup);
      p.timer = p.phaseTotal;
      p.aimAngle = aimAtPlayer();
      events.push({ type: "pattern-start", pattern: p.kind, cycle: p.cycle });
    }
  } else if (p.phase === "windup") {
    p.aimAngle = aimAtPlayer();
    p.timer -= step;
    if (p.timer <= 0) {
      p.phase = "firing";
      p.timer = 0;
      p.phaseTotal = 0;
      if (p.kind === "radial") {
        p.ringsLeft = Math.max(1, Math.round(radial.rings));
        p.ringIndex = 0;
      } else {
        p.volleysLeft =
          Math.max(1, Math.round(burst.volleys)) +
          (isHigh ? Math.max(0, Math.round(tuning.extraBurstVolley)) : 0);
        p.shotIndex = 0;
      }
    }
  }

  if (p.phase === "firing") {
    p.timer -= step;
    let guard = 0;
    while (p.phase === "firing" && p.timer <= 0 && guard < 8) {
      guard += 1;
      if (p.kind === "radial") {
        if (p.ringsLeft <= 0) {
          endPattern();
          break;
        }
        fireRadialRing();
        p.ringsLeft -= 1;
        p.ringIndex += 1;
        events.push({ type: "volley", pattern: "radial", cycle: p.cycle });
        if (p.ringsLeft <= 0) {
          endPattern();
        } else {
          p.timer += Math.max(0.05, radial.ringGap);
          p.phaseTotal = Math.max(0.05, radial.ringGap);
        }
      } else {
        if (p.volleysLeft <= 0) {
          endPattern();
          break;
        }
        fireBurstVolley();
        p.volleysLeft -= 1;
        p.shotIndex += 1;
        events.push({ type: "volley", pattern: "burst", cycle: p.cycle });
        if (p.volleysLeft <= 0) {
          endPattern();
        } else {
          p.timer += Math.max(0.04, burst.volleyGap);
          p.phaseTotal = Math.max(0.04, burst.volleyGap);
        }
      }
    }
  }

  if (added.length === 0 && turretAngle === boss.turretAngle) {
    return { state, pattern: p, events };
  }

  const stats =
    added.length > 0
      ? {
          ...state.stats,
          bossBulletsSpawned: state.stats.bossBulletsSpawned + added.length,
        }
      : state.stats;

  return {
    state: {
      ...state,
      boss: { ...boss, turretAngle },
      bullets: added.length > 0 ? [...state.bullets, ...added] : state.bullets,
      nextBulletId,
      stats,
    },
    pattern: p,
    events,
  };
}

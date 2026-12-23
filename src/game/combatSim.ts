import { resolveDamage } from "./combat";
import type { GameConfig } from "./config";
import {
  advanceBullet,
  bulletHitsCircle,
  createPlayerBolt,
} from "./projectiles";
import { mathRandomRng } from "./rng";
import { TargetingSystem } from "./targeting";
import { fireCooldown, weaponFromConfig } from "./weapons";

/**
 * Pure Phase 1 combat core.
 *
 * This module has no DOM, canvas, React or renderer imports. It owns the
 * authoritative ground position (x, y), hitboxes, timers and fake z height.
 * Renderers only read the state. All randomness arrives through the injected
 * Rng callback, so the host can attach its own RNG module.
 */

export type Vec2 = { x: number; y: number };
export type Rng = () => number;
export type RunStatus = "playing" | "victory" | "defeat";
export type BulletOwner = "boss" | "player" | "enemy";
export type BulletKind = "ring" | "burst" | "bolt" | "orb";

export type Bullet = {
  id: number;
  owner: BulletOwner;
  kind: BulletKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ttl: number;
  age: number;
  grazed: boolean;
  /** Extra enemies a player bolt can pass through after its first hit. */
  penetration?: number;
  seed: number;
};

export type PlayerState = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  facingX: number;
  facingY: number;
  /** Fake height above the floor, in world units. Render-only; hit tests use x/y. */
  z: number;
  rollTimer: number;
  rollDuration: number;
  rollElapsed: number;
  rollDirX: number;
  rollDirY: number;
  iFrameTimer: number;
  rollCooldown: number;
  hurtInvuln: number;
  rollId: number;
  perfectRollId: number;
  fireTimer: number;
  hitFlash: number;
};

export type BossState = {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  radius: number;
  turretAngle: number;
  turretOrbit: number;
  turretRadius: number;
  hitFlash: number;
};

export type CombatStats = {
  shotsFired: number;
  shotsHit: number;
  damageDealt: number;
  damageTaken: number;
  hitsTaken: number;
  dodges: number;
  perfectDodges: number;
  grazes: number;
  bossBulletsSpawned: number;
};

export type CombatState = {
  status: RunStatus;
  elapsed: number;
  player: PlayerState;
  boss: BossState;
  bullets: Bullet[];
  nextBulletId: number;
  stats: CombatStats;
};

export type ControlState = {
  moveX: number;
  moveY: number;
  /** True while the attack button (or its keyboard fallback) is held. */
  attack: boolean;
  rollDir: Vec2 | null;
};

export type CombatEvent =
  | { type: "dodge"; x: number; y: number; dirX: number; dirY: number }
  | { type: "graze"; x: number; y: number }
  | { type: "perfect-dodge"; x: number; y: number }
  | {
      type: "player-hit";
      x: number;
      y: number;
      damage: number;
      hpAfter: number;
      source: "contact" | "ring" | "burst";
    }
  | { type: "boss-hit"; x: number; y: number; damage: number }
  | { type: "victory"; x: number; y: number }
  | { type: "defeat"; x: number; y: number };

export type CombatStepResult = {
  state: CombatState;
  events: CombatEvent[];
};

const MOVE_DEADZONE = 0.08;
const MAX_STEP = 0.05;
/** Shared empty list so boss-only targeting never allocates per frame. */
const NO_ENEMIES: readonly never[] = [];
/** Roll speed starts at 1.0x and falls to 0.58x by the end of the roll. */
const ROLL_SPEED_FLOOR = 0.58;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Analytic roll travel for normalized progress p in [0, 1].
 * Integral of the speed curve (1 -> 0.58) over the roll duration.
 * Position depends only on progress, so the roll covers the same distance
 * at any frame rate.
 */
export function rollTravel(
  progress: number,
  speed: number,
  duration: number,
  distance?: number,
): number {
  const p = clamp01(progress);
  const curve = ROLL_SPEED_FLOOR * p + (1 - ROLL_SPEED_FLOOR) * (p - (p * p) / 2);
  if (distance !== undefined && distance >= 0) {
    const total = ROLL_SPEED_FLOOR + (1 - ROLL_SPEED_FLOOR) * 0.5;
    return distance * (curve / total);
  }
  return speed * duration * curve;
}

/**
 * Move by (vx, vy) * dt inside the circular arena.
 * Open movement is a straight line. At the wall, excess outward travel turns
 * into arc travel along the rim. A ray-circle hit and exact arc rotation keep
 * the result independent of frame rate, including when pushing into the wall.
 */
function slideInArena(
  x: number,
  y: number,
  vx: number,
  vy: number,
  dt: number,
  config: GameConfig,
  radius: number,
): Vec2 {
  const maxDist = Math.max(1, config.arena.radius - radius);
  const speedSq = vx * vx + vy * vy;
  if (speedSq <= 1e-12) return { x, y };

  let px = x - config.arena.cx;
  let py = y - config.arena.cy;

  // Pull back inside if numerical drift left the point outside the rim.
  const startDist = Math.hypot(px, py);
  if (startDist > maxDist) {
    px = (px / startDist) * maxDist;
    py = (py / startDist) * maxDist;
  }

  const c = px * px + py * py - maxDist * maxDist;
  const b = 2 * (px * vx + py * vy);
  const a = speedSq;

  /**
   * Exact slide along the rim for `time` seconds under constant velocity v.
   * The rim angle f follows df/dt = (|v| / R) * sin(alpha - f), where alpha
   * is the velocity angle. Solving it keeps wall travel the same at any dt.
   */
  const slideOnRim = (
    rx: number,
    ry: number,
    time: number,
  ): Vec2 => {
    if (time <= 0) {
      return { x: config.arena.cx + rx, y: config.arena.cy + ry };
    }
    const speed = Math.sqrt(speedSq);
    const alpha = Math.atan2(vy, vx);
    const phi = Math.atan2(ry, rx);
    const u0 = Math.atan2(Math.sin(alpha - phi), Math.cos(alpha - phi));
    const tanHalf =
      Math.tan(u0 / 2) * Math.exp(-(speed / maxDist) * time);
    const phiNext = alpha - 2 * Math.atan(tanHalf);
    return {
      x: config.arena.cx + Math.cos(phiNext) * maxDist,
      y: config.arena.cy + Math.sin(phiNext) * maxDist,
    };
  };

  if (c >= -1e-9) {
    // Treat the point as exactly on the rim.
    const rimLen = Math.hypot(px, py) || 1;
    const rimX = (px / rimLen) * maxDist;
    const rimY = (py / rimLen) * maxDist;

    if (b < 0) {
      // On the rim and moving inward: straight line.
      const nx = rimX + vx * dt;
      const ny = rimY + vy * dt;
      const d = Math.hypot(nx, ny);
      if (d <= maxDist) {
        return { x: config.arena.cx + nx, y: config.arena.cy + ny };
      }
      return {
        x: config.arena.cx + (nx / d) * maxDist,
        y: config.arena.cy + (ny / d) * maxDist,
      };
    }
    // On the rim and pushing outward or along it: slide along the arc.
    return slideOnRim(rimX, rimY, dt);
  }

  // Strictly inside: find the time when the straight path meets the rim.
  const disc = b * b - 4 * a * c;
  const tHit = disc > 0 ? (-b + Math.sqrt(disc)) / (2 * a) : 0;
  if (tHit <= 0 || tHit >= dt) {
    return { x: x + vx * dt, y: y + vy * dt };
  }

  // Touch the rim mid-step, then slide along it for the rest of the step.
  const hx = px + vx * tHit;
  const hy = py + vy * tHit;
  const hl = Math.hypot(hx, hy) || 1;
  const ux = (hx / hl) * maxDist;
  const uy = (hy / hl) * maxDist;
  return slideOnRim(ux, uy, dt - tHit);
}

export function createInitialState(config: GameConfig): CombatState {
  const p = config.player;
  const b = config.boss;

  return {
    status: "playing",
    elapsed: 0,
    player: {
      x: p.startX,
      y: p.startY,
      vx: 0,
      vy: 0,
      hp: p.maxHp,
      maxHp: p.maxHp,
      radius: p.radius,
      facingX: 0,
      facingY: -1,
      z: 0,
      rollTimer: 0,
      rollDuration: p.rollDuration,
      rollElapsed: 0,
      rollDirX: 0,
      rollDirY: -1,
      iFrameTimer: 0,
      rollCooldown: 0,
      hurtInvuln: 0,
      rollId: 0,
      perfectRollId: -1,
      fireTimer: 0.25,
      hitFlash: 0,
    },
    boss: {
      x: b.x,
      y: b.y,
      hp: b.maxHp,
      maxHp: b.maxHp,
      radius: b.radius,
      turretAngle: -Math.PI / 2,
      turretOrbit: b.turretOrbit,
      turretRadius: b.turretRadius,
      hitFlash: 0,
    },
    bullets: [],
    nextBulletId: 1,
    stats: {
      shotsFired: 0,
      shotsHit: 0,
      damageDealt: 0,
      damageTaken: 0,
      hitsTaken: 0,
      dodges: 0,
      perfectDodges: 0,
      grazes: 0,
      bossBulletsSpawned: 0,
    },
  };
}

/**
 * Advance pure combat physics by dt seconds.
 *
 * - Movement is time-based and integrated with dt, so speed does not depend
 *   on frame rate.
 * - Attack input is independent of movement: while the attack button is
 *   held, the closest valid target in weapon range is selected and the weapon
 *   fires toward it whenever its cooldown is ready. Moving or rolling never
 *   blocks fire, and no target means no shot and no cooldown cost.
 * - A dodge roll travels a fixed analytic distance, grants i-frames and
 *   exposes a fake z height arc for the renderer. Hit tests stay on the floor.
 */
export function stepCombat(
  state: CombatState,
  controls: ControlState,
  dt: number,
  config: GameConfig,
  random: Rng = mathRandomRng,
): CombatStepResult {
  if (state.status !== "playing") {
    return { state, events: [] };
  }

  const step = Math.max(0, Math.min(dt, MAX_STEP));
  if (step <= 0) {
    return { state, events: [] };
  }

  const events: CombatEvent[] = [];
  const player: PlayerState = { ...state.player };
  const boss: BossState = { ...state.boss };
  const stats: CombatStats = { ...state.stats };
  const bullets: Bullet[] = [];
  let nextBulletId = state.nextBulletId;

  // Independent timers. Roll time and z height are handled with movement.
  player.iFrameTimer = Math.max(0, player.iFrameTimer - step);
  player.rollCooldown = Math.max(0, player.rollCooldown - step);
  player.hurtInvuln = Math.max(0, player.hurtInvuln - step);
  player.hitFlash = Math.max(0, player.hitFlash - step * 5);
  player.fireTimer = Math.max(0, player.fireTimer - step);
  boss.hitFlash = Math.max(0, boss.hitFlash - step * 6);

  // Roll start: a short, fast move with invulnerability frames.
  if (controls.rollDir && player.rollCooldown <= 0 && player.rollTimer <= 0) {
    const length = Math.hypot(controls.rollDir.x, controls.rollDir.y);
    const dx = length > 0.001 ? controls.rollDir.x / length : player.facingX;
    const dy = length > 0.001 ? controls.rollDir.y / length : player.facingY;
    const rollDuration = Math.max(0.05, config.player.rollDuration);

    player.rollDuration = rollDuration;
    player.rollElapsed = 0;
    player.rollTimer = rollDuration;
    player.iFrameTimer = Math.min(
      Math.max(0, config.player.iFrameDuration),
      rollDuration,
    );
    player.rollCooldown = Math.max(config.player.rollCooldown, 0.05);
    player.rollDirX = dx;
    player.rollDirY = dy;
    player.facingX = dx;
    player.facingY = dy;
    player.z = 0;
    player.rollId += 1;
    stats.dodges += 1;
    events.push({
      type: "dodge",
      x: player.x,
      y: player.y,
      dirX: dx,
      dirY: dy,
    });
  }

  const beforeX = player.x;
  const beforeY = player.y;

  // Movement.
  if (player.rollTimer > 0) {
    const duration = Math.max(0.05, player.rollDuration);
    const prevElapsed = Math.min(duration, player.rollElapsed);
    const nextElapsed = Math.min(duration, prevElapsed + step);
    const prevProgress = prevElapsed / duration;
    const progress = nextElapsed / duration;
    const stepDistance =
      rollTravel(progress, config.player.rollSpeed, duration, config.player.rollDistance) -
      rollTravel(prevProgress, config.player.rollSpeed, duration, config.player.rollDistance);
    const moved = slideInArena(
      player.x,
      player.y,
      (player.rollDirX * stepDistance) / step,
      (player.rollDirY * stepDistance) / step,
      step,
      config,
      player.radius,
    );

    player.x = moved.x;
    player.y = moved.y;
    player.rollElapsed = nextElapsed;
    player.rollTimer = nextElapsed >= duration ? 0 : duration - nextElapsed;

    // Fake Z height: a parabola that peaks at mid-roll and returns to 0.
    player.z =
      player.rollTimer > 0
        ? 4 * Math.max(0, config.player.rollZHeight) * progress * (1 - progress)
        : 0;
  } else {
    const length = Math.hypot(controls.moveX, controls.moveY);
    if (length > MOVE_DEADZONE) {
      const scale = (length > 1 ? 1 / length : 1) * config.player.speed;
      player.vx = controls.moveX * scale;
      player.vy = controls.moveY * scale;
      if (!controls.attack) {
        const velocityLength = Math.hypot(player.vx, player.vy) || 1;
        player.facingX = player.vx / velocityLength;
        player.facingY = player.vy / velocityLength;
      }
    } else {
      player.vx = 0;
      player.vy = 0;
    }

    const moved = slideInArena(
      player.x,
      player.y,
      player.vx,
      player.vy,
      step,
      config,
      player.radius,
    );
    player.x = moved.x;
    player.y = moved.y;
    player.z = 0;
  }

  // Actual velocity for renderers and feedback (includes wall clamping).
  player.vx = (player.x - beforeX) / step;
  player.vy = (player.y - beforeY) / step;

  // Boss body contact pushes the player and can hurt.
  const bossDx = player.x - boss.x;
  const bossDy = player.y - boss.y;
  const bossDist = Math.hypot(bossDx, bossDy);
  const minBossDist = boss.radius + player.radius + 1;
  if (bossDist < minBossDist) {
    const nx = bossDist > 0.001 ? bossDx / bossDist : player.facingX;
    const ny = bossDist > 0.001 ? bossDy / bossDist : player.facingY;
    player.x = boss.x + nx * minBossDist;
    player.y = boss.y + ny * minBossDist;

    if (player.iFrameTimer <= 0 && player.hurtInvuln <= 0) {
      const dealt = Math.min(player.hp, config.boss.contactDamage);
      player.hp -= dealt;
      player.hurtInvuln = config.player.hitInvulnerability;
      player.hitFlash = 1;
      stats.hitsTaken += 1;
      stats.damageTaken += dealt;
      events.push({
        type: "player-hit",
        x: player.x,
        y: player.y,
        damage: dealt,
        hpAfter: player.hp,
        source: "contact",
      });
    }
  }

  // Independent attack input: fire toward the closest valid target in range
  // only when the attack button is held and the weapon cooldown is ready.
  if (controls.attack && player.fireTimer <= 0) {
    const bossTarget =
      boss.hp > 0
        ? {
            id: -1,
            kind: "warden",
            x: boss.x,
            y: boss.y,
            radius: boss.radius,
            hp: boss.hp,
          }
        : null;
    const weapon = weaponFromConfig(config);
    const target = TargetingSystem.findClosestValidTarget(
      player,
      NO_ENEMIES,
      weapon.range,
      bossTarget,
    );
    const aim = target ? TargetingSystem.aimDirection(player, target) : null;
    if (aim) {
      const nx = aim.x;
      const ny = aim.y;

      bullets.push(
        createPlayerBolt(weapon, nextBulletId++, player, nx, ny, random, 2.2),
      );
      stats.shotsFired += 1;
      player.facingX = nx;
      player.facingY = ny;
      player.fireTimer = fireCooldown(weapon);
    }
  }

  // Move and collide projectiles. Hit tests use ground x/y; rolling i-frames
  // let the hero pass through shots and reward one perfect dodge per roll.
  let bossDefeated = false;
  let playerDefeated = false;

  for (const bullet of state.bullets) {
    const b = advanceBullet(bullet, step);

    let removed = b.ttl <= 0;
    if (!removed) {
      const fromCenter = Math.hypot(
        b.x - config.arena.cx,
        b.y - config.arena.cy,
      );
      if (fromCenter > config.arena.radius + 70) removed = true;
    }

    if (!removed && b.owner === "player") {
      if (bulletHitsCircle(b, boss.x, boss.y, boss.radius)) {
        removed = true;
        if (boss.hp > 0) {
          const hit = resolveDamage({
            base: b.damage,
            critChance: config.player.critChance,
            critMultiplier: config.player.critMultiplier,
            rng: random,
          });
          const dealt = Math.min(boss.hp, hit.amount);
          boss.hp -= dealt;
          boss.hitFlash = 1;
          stats.shotsHit += 1;
          stats.damageDealt += dealt;
          events.push({ type: "boss-hit", x: b.x, y: b.y, damage: dealt });
          if (boss.hp <= 0 && !bossDefeated) {
            bossDefeated = true;
            events.push({ type: "victory", x: boss.x, y: boss.y });
          }
        }
      }
    } else if (!removed && b.owner === "boss" && !playerDefeated) {
      const dx = b.x - player.x;
      const dy = b.y - player.y;
      const dist = Math.hypot(dx, dy);
      const hitRadius = player.radius + b.radius;

      if (dist <= hitRadius) {
        if (player.iFrameTimer > 0) {
          // The roll carries the player through the shot.
          if (player.perfectRollId !== player.rollId) {
            player.perfectRollId = player.rollId;
            stats.perfectDodges += 1;
            events.push({ type: "perfect-dodge", x: player.x, y: player.y });
          }
          b.grazed = true;
        } else if (player.hurtInvuln <= 0) {
          const dealt = Math.min(player.hp, b.damage);
          player.hp -= dealt;
          player.hurtInvuln = config.player.hitInvulnerability;
          player.hitFlash = 1;
          stats.hitsTaken += 1;
          stats.damageTaken += dealt;
          removed = true;
          events.push({
            type: "player-hit",
            x: player.x,
            y: player.y,
            damage: dealt,
            hpAfter: player.hp,
            source: b.kind === "ring" ? "ring" : "burst",
          });
          if (player.hp <= 0) playerDefeated = true;
        } else {
          // Still in post-hit protection: let the shot through without extra damage.
          b.grazed = true;
        }
      } else if (
        !b.grazed &&
        player.iFrameTimer <= 0 &&
        player.hurtInvuln <= 0 &&
        dist <= hitRadius + 16
      ) {
        b.grazed = true;
        stats.grazes += 1;
        events.push({
          type: "graze",
          x: (b.x + player.x) * 0.5,
          y: (b.y + player.y) * 0.5,
        });
      }
    }

    if (!removed) bullets.push(b);
  }

  player.hp = Math.max(0, player.hp);
  boss.hp = Math.max(0, boss.hp);

  let status: RunStatus = "playing";
  if (bossDefeated) {
    status = "victory";
  } else if (playerDefeated) {
    status = "defeat";
    events.push({ type: "defeat", x: player.x, y: player.y });
  }

  return {
    state: {
      status,
      elapsed: state.elapsed + step,
      player,
      boss,
      bullets,
      nextBulletId,
      stats,
    },
    events,
  };
}

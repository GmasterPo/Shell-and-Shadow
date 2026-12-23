import type {
  BossState,
  Bullet,
  BulletOwner,
  CombatStats,
  PlayerState,
  Rng,
  RunStatus,
} from "./combatSim";
import { rollTravel } from "./combatSim";
import type { GameConfig } from "./config";
import {
  ROOM_HEIGHT,
  ROOM_WIDTH,
  TileType,
  buildMovementSolids,
  buildWallRects,
  circleIntersectsRect,
  cloneRoom,
  doorArrivalPoint,
  generateDungeon,
  pointInRect,
  type DoorSide,
  type Prop,
  type PropKind,
  type Rect,
  type Room,
  type SeedInput,
  type Vec2,
} from "./roomGenerator";
import {
  applyKnockback,
  decayKnockback,
  resolveDamage,
  tickStatusEffects,
} from "./combat";
import {
  ENEMY_DEFS,
  type EnemyKind,
  type EnemyState,
  type EnemyTargetKind,
} from "./enemies";
import { stepEnemyAI } from "./enemyAI";
import {
  createLootDropEvent,
  dropTableForEnemy,
  LOOT_DROP_TABLES,
  type LootDropEvent,
} from "./lootEvents";
import { SpatialHash, moveCircleWithSolids } from "./physics";
import {
  advanceBullet,
  bulletHitsCircle,
  bulletHitsPointRect,
  bulletOutsideRoom,
  bulletOverlapsRect,
  createEnemyOrb,
  createPlayerBolt,
} from "./projectiles";
import { mathRandomRng } from "./rng";
import { instantiateWave, planRoomWave } from "./roomWaves";
import { TargetingSystem } from "./targeting";
import {
  fireCooldown,
  FiringPatternSystem,
  weaponFromConfig,
} from "./weapons";
import {
  createPatternState,
  stepTurretPatterns,
  type PatternEvent,
  type PatternState,
} from "./turretPatterns";

/**
 * Room combat simulation. Pure TypeScript: no DOM, Pixi or renderer imports.
 *
 * It drives the roomGenerator data: a 22x14 tile room with pits, 2.5D cover
 * props, edge doors, enemy waves and the Warden boss room. Every random
 * value arrives through the injected Rng, and the dungeon itself is built
 * from the run seed, so a seeded run replays identically.
 */

// Enemy catalog and state live in the pure enemies.ts module. Re-exported
// here so existing imports from roomSim keep working.
export { ENEMY_DEFS };
export type { EnemyKind, EnemyState, EnemyTargetKind };

export type RoomCombatStats = CombatStats & {
  enemiesDefeated: number;
  enemyBulletsSpawned: number;
  barrelsBroken: number;
  tablesFlipped: number;
  roomsCleared: number;
  roomTransitions: number;
};

export type RoomCombatState = {
  status: RunStatus;
  elapsed: number;
  /** Same shape as CombatState.player, so renderers and tuning stay shared. */
  player: PlayerState;
  /** The Warden. hp is 0 outside its boss room. */
  boss: BossState;
  bullets: Bullet[];
  nextBulletId: number;
  stats: RoomCombatStats;
  seed: string;
  rooms: Room[];
  currentRoomId: string;
  exitRoomId: string;
  enemies: EnemyState[];
  nextEnemyId: number;
  /** Current room id while the Warden is alive, otherwise null. */
  bossRoomId: string | null;
  /** Short pause after entering a room before doors can trigger again. */
  roomCooldown: number;
};

export type ControlState = {
  moveX: number;
  moveY: number;
  /** True while the attack button (or its keyboard fallback) is held. */
  attack: boolean;
  rollDir: Vec2 | null;
};

export type RoomCombatEvent =
  | { type: "dodge"; x: number; y: number; dirX: number; dirY: number }
  | { type: "graze"; x: number; y: number }
  | { type: "perfect-dodge"; x: number; y: number }
  | {
      type: "player-hit";
      x: number;
      y: number;
      damage: number;
      hpAfter: number;
      source: "contact" | "ring" | "burst" | "orb" | "blast";
    }
  | {
      type: "enemy-hit";
      x: number;
      y: number;
      damage: number;
      enemyId: number;
      kind: EnemyTargetKind;
      critical?: boolean;
    }
  | {
      type: "enemy-killed";
      x: number;
      y: number;
      enemyId: number;
      kind: EnemyTargetKind;
    }
  | {
      type: "boss-hit";
      x: number;
      y: number;
      damage: number;
      critical?: boolean;
    }
  | ({ type: "loot-drop" } & LootDropEvent)
  | { type: "prop-hit"; x: number; y: number; propId: string; kind: PropKind }
  | {
      type: "prop-destroyed";
      x: number;
      y: number;
      propId: string;
      kind: PropKind;
      barrel: boolean;
    }
  | {
      type: "table-flipped";
      x: number;
      y: number;
      propId: string;
      dirX: number;
      dirY: number;
    }
  | { type: "room-entered"; roomId: string; template: string; locked: boolean }
  | { type: "wave-spawned"; roomId: string; count: number; boss: boolean }
  | { type: "room-cleared"; roomId: string }
  | { type: "bullet-blocked"; x: number; y: number; owner: BulletOwner }
  | { type: "victory"; x: number; y: number }
  | { type: "defeat"; x: number; y: number };

export type RoomStepResult = {
  state: RoomCombatState;
  pattern: PatternState;
  events: RoomCombatEvent[];
  patternEvents: PatternEvent[];
};

const MOVE_DEADZONE = 0.08;
const MAX_STEP = 0.05;

/* ------------------------------------------------------------------ */
/* Initial state                                                       */
/* ------------------------------------------------------------------ */

export function createRoomCombatState(
  config: GameConfig,
  seed?: SeedInput,
  rng?: Rng,
): RoomCombatState {
  const dungeon = generateDungeon(seed, rng);
  const rooms = dungeon.rooms.map(cloneRoom);
  const start =
    rooms.find((room) => room.id === dungeon.startRoomId) ?? rooms[0];
  const p = config.player;
  const b = config.boss;

  return {
    status: "playing",
    elapsed: 0,
    player: {
      x: start.playerStart.x,
      y: start.playerStart.y,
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
      fireTimer: 0.2,
      hitFlash: 0,
    },
    boss: {
      x: start.playerStart.x,
      y: start.playerStart.y,
      hp: 0,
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
      enemiesDefeated: 0,
      enemyBulletsSpawned: 0,
      barrelsBroken: 0,
      tablesFlipped: 0,
      roomsCleared: 0,
      roomTransitions: 0,
    },
    seed: dungeon.seed,
    rooms,
    currentRoomId: start.id,
    exitRoomId: dungeon.exitRoomId,
    enemies: [],
    nextEnemyId: 1,
    bossRoomId: null,
    roomCooldown: 0,
  };
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export function roomById(
  state: RoomCombatState,
  roomId: string,
): Room | undefined {
  return state.rooms.find((room) => room.id === roomId);
}

export function currentRoom(state: RoomCombatState): Room {
  return roomById(state, state.currentRoomId) ?? state.rooms[0];
}

export function isBossActive(state: RoomCombatState, room: Room): boolean {
  return state.bossRoomId === room.id && state.boss.hp > 0;
}

function activeProps(room: Room): Prop[] {
  return room.props.filter((prop) => prop.solid && prop.state !== "destroyed");
}

function lockedDoorRects(room: Room): Rect[] {
  return room.doors.filter((door) => door.locked).map((door) => door.block);
}

function movementSolids(room: Room): Rect[] {
  return [
    ...buildMovementSolids(room),
    ...activeProps(room).map((prop) => prop.collision),
    ...lockedDoorRects(room),
  ];
}

/** Room-bounded wrapper around the independent physics collision module. */
function moveWithSolids(
  solids: Rect[],
  x: number,
  y: number,
  half: number,
  dx: number,
  dy: number,
): Vec2 {
  return moveCircleWithSolids(
    solids,
    x,
    y,
    half,
    dx,
    dy,
    ROOM_WIDTH,
    ROOM_HEIGHT,
  );
}

/**
 * Lock the room doors and spawn its wave from the room's spawn points.
 * Wave composition comes from the pure roomWaves module and the injected RNG.
 * Boss rooms also place the Warden at the boss spawn point.
 */
function spawnWave(
  state: RoomCombatState,
  room: Room,
  config: GameConfig,
  events: RoomCombatEvent[],
  rng: Rng,
): void {
  for (const door of room.doors) door.locked = true;
  if (room.spawnPoints.length === 0) return;

  const plan = planRoomWave(room, state.seed, rng);
  if (plan.boss && plan.bossSpawn) {
    const spawn = plan.bossSpawn;
    const b = config.boss;
    state.boss = {
      x: spawn.x,
      y: spawn.y,
      hp: b.maxHp,
      maxHp: b.maxHp,
      radius: b.radius,
      turretAngle: -Math.PI / 2,
      turretOrbit: b.turretOrbit,
      turretRadius: b.turretRadius,
      hitFlash: 0,
    };
    state.bossRoomId = room.id;
  }

  const built = instantiateWave(plan, state.nextEnemyId);
  state.nextEnemyId = built.nextEnemyId;
  state.enemies.push(...built.enemies);
  events.push({
    type: "wave-spawned",
    roomId: room.id,
    count: plan.count,
    boss: plan.boss,
  });
}

/** Central loot-drop event path for enemies, bosses and broken props. */
function pushLootDrop(
  events: RoomCombatEvent[],
  room: Room,
  sourceId: number | string,
  sourceType: LootDropEvent["sourceType"],
  sourceKind: string,
  x: number,
  y: number,
  dropTableId: string,
  random: Rng,
): void {
  const drop = createLootDropEvent({
    sourceId,
    sourceType,
    sourceKind,
    x,
    y,
    dropTableId,
    rng: random,
    context: {
      roomId: room.id,
      roomTemplate: room.template,
      roomRole: room.role,
    },
  });
  events.push({ type: "loot-drop", ...drop });
}

function separateEnemies(
  enemies: EnemyState[],
  solids: Rect[],
): void {
  for (let i = 0; i < enemies.length; i += 1) {
    const a = enemies[i];
    if (a.hp <= 0 || a.spawnDelay > 0) continue;
    for (let j = i + 1; j < enemies.length; j += 1) {
      const b = enemies[j];
      if (b.hp <= 0 || b.spawnDelay > 0) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const min = a.radius + b.radius + 1;
      if (dist >= min) continue;
      const push = (min - dist) / 2;
      const nx = dx / dist;
      const ny = dy / dist;
      const am = moveWithSolids(solids, a.x, a.y, a.radius, -nx * push, -ny * push);
      const bm = moveWithSolids(solids, b.x, b.y, b.radius, nx * push, ny * push);
      a.x = am.x;
      a.y = am.y;
      b.x = bm.x;
      b.y = bm.y;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Main step                                                           */
/* ------------------------------------------------------------------ */

/**
 * Advance room combat by dt seconds.
 *
 * - Movement is time-based with exact edge clamping, so it is frame-rate
 *   independent. Walls, pits, locked doors and the bottom-50% prop hitboxes
 *   all block the hero.
 * - Auto-aim attack: while the attack button is held, the closest valid
 *   target (enemy or Warden) in weapon range is selected and the weapon fires
 *   toward it whenever the cooldown is ready. Movement and attack are fully
 *   independent, so the hero can move, roll and fire at the same time.
 * - Rolling grants i-frames and a fake z arc; rolling into a table flips it.
 * - Entering an uncleared room locks its doors and spawns a wave. Clearing
 *   every enemy unlocks the doors again.
 */
export function stepRoomCombat(
  state: RoomCombatState,
  pattern: PatternState,
  controls: ControlState,
  dt: number,
  config: GameConfig,
  random: Rng = mathRandomRng,
): RoomStepResult {
  if (state.status !== "playing") {
    return { state, pattern, events: [], patternEvents: [] };
  }
  const step = Math.max(0, Math.min(dt, MAX_STEP));
  if (step <= 0) {
    return { state, pattern, events: [], patternEvents: [] };
  }

  const events: RoomCombatEvent[] = [];
  let patternNext = pattern;
  let patternEvents: PatternEvent[] = [];

  // Working copy: the previous state stays untouched.
  const next: RoomCombatState = {
    ...state,
    rooms: state.rooms.map(cloneRoom),
    player: { ...state.player },
    boss: { ...state.boss },
    bullets: state.bullets.map((bullet) => ({ ...bullet })),
    stats: { ...state.stats },
    enemies: state.enemies.map((enemy) => ({
      ...enemy,
      statuses: enemy.statuses.map((effect) => ({ ...effect })),
    })),
  };
  const player = next.player;
  const room = currentRoom(next);
  let nextBulletId = state.nextBulletId;

  // Independent timers.
  next.roomCooldown = Math.max(0, next.roomCooldown - step);
  player.iFrameTimer = Math.max(0, player.iFrameTimer - step);
  player.rollCooldown = Math.max(0, player.rollCooldown - step);
  player.hurtInvuln = Math.max(0, player.hurtInvuln - step);
  player.hitFlash = Math.max(0, player.hitFlash - step * 5);
  player.fireTimer = Math.max(0, player.fireTimer - step);
  next.boss.hitFlash = Math.max(0, next.boss.hitFlash - step * 6);

  // Roll start.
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
    next.stats.dodges += 1;
    events.push({ type: "dodge", x: player.x, y: player.y, dirX: dx, dirY: dy });
  }

  // Movement inside the room.
  const solids = movementSolids(room);
  const beforeX = player.x;
  const beforeY = player.y;
  const rollingThisStep = player.rollTimer > 0;

  if (player.rollTimer > 0) {
    const duration = Math.max(0.05, player.rollDuration);
    const prevElapsed = Math.min(duration, player.rollElapsed);
    const nextElapsed = Math.min(duration, prevElapsed + step);
    const prevProgress = prevElapsed / duration;
    const progress = nextElapsed / duration;
    const stepDistance =
      rollTravel(progress, config.player.rollSpeed, duration, config.player.rollDistance) -
      rollTravel(prevProgress, config.player.rollSpeed, duration, config.player.rollDistance);
    const moved = moveWithSolids(
      solids,
      player.x,
      player.y,
      player.radius,
      player.rollDirX * stepDistance,
      player.rollDirY * stepDistance,
    );

    player.x = moved.x;
    player.y = moved.y;
    player.rollElapsed = nextElapsed;
    player.rollTimer = nextElapsed >= duration ? 0 : duration - nextElapsed;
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

    const moved = moveWithSolids(
      solids,
      player.x,
      player.y,
      player.radius,
      player.vx * step,
      player.vy * step,
    );
    player.x = moved.x;
    player.y = moved.y;
    player.z = 0;
  }

  // Actual velocity for renderers and feedback (includes edge clamping).
  player.vx = (player.x - beforeX) / step;
  player.vy = (player.y - beforeY) / step;

  // Flip-able tables tip over when the rolling hero bumps into them.
  if (rollingThisStep) {
    for (const prop of room.props) {
      if (prop.state !== "intact" || !prop.flipable) continue;
      if (
        !circleIntersectsRect(
          player.x,
          player.y,
          player.radius + 2,
          prop.collision,
        )
      ) {
        continue;
      }
      prop.state = "flipped";
      prop.flippedDirX = player.rollDirX;
      prop.flippedDirY = player.rollDirY;
      next.stats.tablesFlipped += 1;
      events.push({
        type: "table-flipped",
        x: prop.x,
        y: prop.y - prop.depth / 2,
        propId: prop.id,
        dirX: player.rollDirX,
        dirY: player.rollDirY,
      });
    }
  }

  // Boss body contact pushes the hero and can hurt.
  const bossActiveNow = isBossActive(next, room);
  if (bossActiveNow) {
    const bossDx = player.x - next.boss.x;
    const bossDy = player.y - next.boss.y;
    const bossDist = Math.hypot(bossDx, bossDy);
    const minBossDist = next.boss.radius + player.radius + 1;
    if (bossDist < minBossDist) {
      const nx = bossDist > 0.001 ? bossDx / bossDist : player.facingX;
      const ny = bossDist > 0.001 ? bossDy / bossDist : player.facingY;
      player.x = Math.max(
        player.radius,
        Math.min(ROOM_WIDTH - player.radius, next.boss.x + nx * minBossDist),
      );
      player.y = Math.max(
        player.radius,
        Math.min(ROOM_HEIGHT - player.radius, next.boss.y + ny * minBossDist),
      );

      if (player.iFrameTimer <= 0 && player.hurtInvuln <= 0) {
        const dealt = Math.min(player.hp, config.boss.contactDamage);
        player.hp -= dealt;
        player.hurtInvuln = config.player.hitInvulnerability;
        player.hitFlash = 1;
        next.stats.hitsTaken += 1;
        next.stats.damageTaken += dealt;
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
  }

  // Independent attack input: holding the attack button fires at the closest
  // valid target in weapon range whenever the cooldown is ready. Moving or
  // rolling never blocks fire. No target means no shot and no cooldown cost;
  // target selection only runs when an attack can actually happen.
  if (controls.attack && player.fireTimer <= 0) {
    const bossTarget = isBossActive(next, room)
      ? {
          id: -1,
          kind: "warden",
          x: next.boss.x,
          y: next.boss.y,
          radius: next.boss.radius,
          hp: next.boss.hp,
        }
      : null;
    const weapon = weaponFromConfig(config);
    const target = TargetingSystem.findClosestValidTarget(
      player,
      next.enemies,
      weapon.range,
      bossTarget,
    );
    const aim = target ? TargetingSystem.aimDirection(player, target) : null;
    if (aim) {
      const nx = aim.x;
      const ny = aim.y;

      const pattern = FiringPatternSystem.resolve(weapon.firingPattern);
      for (const shot of pattern.shots) {
        const dir = FiringPatternSystem.rotate(nx, ny, shot.angleOffset);
        next.bullets.push(
          createPlayerBolt(
            weapon,
            nextBulletId,
            player,
            dir.x,
            dir.y,
            random,
            weapon.projectileTtl,
            shot.damageScale,
            shot.speedScale,
          ),
        );
        nextBulletId += 1;
      }
      next.stats.shotsFired += 1;
      player.facingX = nx;
      player.facingY = ny;
      player.fireTimer = fireCooldown(weapon);
    }
  }

  // Enemy status effects, data-driven AI, movement and contact damage.
  for (const enemy of next.enemies) {
    if (enemy.hp <= 0) continue;
    if (enemy.spawnDelay > 0) {
      enemy.spawnDelay = Math.max(0, enemy.spawnDelay - step);
      enemy.aiState = "idle";
      continue;
    }
    enemy.hitFlash = Math.max(0, enemy.hitFlash - step * 5);

    const def = ENEMY_DEFS[enemy.kind];
    if (!def) continue;

    // Shared status module: damage over time, slow and freeze.
    const statusTick = tickStatusEffects(enemy.statuses, step, {
      ccImmune: enemy.ccImmune,
    });
    if (statusTick.damage > 0) {
      enemy.hp -= Math.min(enemy.hp, statusTick.damage);
      if (enemy.hp <= 0) {
        enemy.aiState = "dead";
        next.stats.enemiesDefeated += 1;
        events.push({
          type: "enemy-killed",
          x: enemy.x,
          y: enemy.y,
          enemyId: enemy.id,
          kind: enemy.kind,
        });
        pushLootDrop(
          events,
          room,
          enemy.id,
          "enemy",
          enemy.kind,
          enemy.x,
          enemy.y,
          dropTableForEnemy(enemy.kind),
          random,
        );
        continue;
      }
    }

    const ai = stepEnemyAI(enemy, def, {
      dt: step,
      elapsed: next.elapsed,
      playerX: player.x,
      playerY: player.y,
      playerRadius: player.radius,
      frozen: statusTick.frozen,
      speedMultiplier: statusTick.speedMultiplier,
      rng: random,
    });

    if (ai.orb) {
      next.bullets.push(
        createEnemyOrb(
          def,
          nextBulletId,
          enemy,
          ai.orbDirX,
          ai.orbDirY,
          random,
        ),
      );
      nextBulletId += 1;
      next.stats.enemyBulletsSpawned += 1;
    }

    const moveLen = Math.hypot(ai.dirX, ai.dirY);
    let moveX = ai.dirX;
    let moveY = ai.dirY;
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }
    const moved = moveWithSolids(
      solids,
      enemy.x,
      enemy.y,
      enemy.radius,
      moveX * ai.speed * step + enemy.knockX * step,
      moveY * ai.speed * step + enemy.knockY * step,
    );
    enemy.vx = (moved.x - enemy.x) / step;
    enemy.vy = (moved.y - enemy.y) / step;
    enemy.x = moved.x;
    enemy.y = moved.y;
    decayKnockback(enemy, step);

    if (ai.contactDamage > 0) {
      const distAfter = Math.hypot(player.x - enemy.x, player.y - enemy.y);
      if (
        distAfter < enemy.radius + player.radius + 1 &&
        player.iFrameTimer <= 0 &&
        player.hurtInvuln <= 0
      ) {
        const dealt = Math.min(player.hp, ai.contactDamage);
        player.hp -= dealt;
        player.hurtInvuln = config.player.hitInvulnerability;
        player.hitFlash = 1;
        next.stats.hitsTaken += 1;
        next.stats.damageTaken += dealt;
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

    // Bloater fuse finished: die and hurt the hero if still in the blast.
    if (ai.explode && enemy.hp > 0) {
      enemy.hp = 0;
      enemy.aiState = "dead";
      next.stats.enemiesDefeated += 1;
      events.push({
        type: "enemy-killed",
        x: enemy.x,
        y: enemy.y,
        enemyId: enemy.id,
        kind: enemy.kind,
      });
      pushLootDrop(
        events,
        room,
        enemy.id,
        "enemy",
        enemy.kind,
        enemy.x,
        enemy.y,
        dropTableForEnemy(enemy.kind),
        random,
      );
      const blastDist = Math.hypot(player.x - enemy.x, player.y - enemy.y);
      if (
        blastDist <= ai.blastRadius &&
        player.iFrameTimer <= 0 &&
        player.hurtInvuln <= 0
      ) {
        const dealt = Math.min(player.hp, ai.blastDamage);
        player.hp -= dealt;
        player.hurtInvuln = config.player.hitInvulnerability;
        player.hitFlash = 1;
        next.stats.hitsTaken += 1;
        next.stats.damageTaken += dealt;
        events.push({
          type: "player-hit",
          x: player.x,
          y: player.y,
          damage: dealt,
          hpAfter: player.hp,
          source: "blast",
        });
      }
    }
  }
  separateEnemies(next.enemies, solids);

  // Warden turret patterns reuse the existing pure pattern module.
  next.nextBulletId = nextBulletId;
  if (isBossActive(next, room)) {
    const patResult = stepTurretPatterns(next, patternNext, step, config, random);
    const patState = patResult.state as RoomCombatState;
    next.bullets = patState.bullets;
    next.nextBulletId = patState.nextBulletId;
    next.boss = patState.boss;
    next.stats = patState.stats as RoomCombatStats;
    nextBulletId = patState.nextBulletId;
    patternNext = patResult.pattern;
    patternEvents = patResult.events;
  }

  // Move projectiles and resolve hits. Shots fly over pits and stop at
  // walls, locked gates and the bottom-50% cover hitboxes.
  const wallRects = buildWallRects(room);
  const gateRects = lockedDoorRects(room);
  const propHits = activeProps(room).map((prop) => ({
    prop,
    rect: prop.collision,
  }));
  // Spatial hash broadphase for projectile versus enemy queries.
  type EnemyHitBody = {
    x: number;
    y: number;
    radius: number;
    enemy: EnemyState;
    order: number;
  };
  const enemyHash = new SpatialHash<EnemyHitBody>(32);
  for (let i = 0; i < next.enemies.length; i += 1) {
    const enemy = next.enemies[i];
    if (enemy.hp <= 0 || enemy.spawnDelay > 0) continue;
    enemyHash.insert({
      x: enemy.x,
      y: enemy.y,
      radius: enemy.radius,
      enemy,
      order: i,
    });
  }
  const surviving: Bullet[] = [];

  for (const bullet of next.bullets) {
    const b = advanceBullet(bullet, step);

    let removed = b.ttl <= 0;
    let blocked = false;

    if (!removed && bulletOutsideRoom(b, ROOM_WIDTH, ROOM_HEIGHT)) {
      removed = true;
    }

    if (!removed && bulletHitsPointRect(b, wallRects)) {
      removed = true;
      blocked = true;
    }
    if (!removed && !blocked && bulletHitsPointRect(b, gateRects)) {
      removed = true;
      blocked = true;
    }
    if (!removed) {
      for (const entry of propHits) {
        const prop = entry.prop;
        if (prop.state === "destroyed") continue;
        if (!bulletOverlapsRect(b, entry.rect)) continue;
        removed = true;
        blocked = true;
        if (prop.destructible) {
          prop.hp = Math.max(0, prop.hp - Math.max(1, b.damage));
          events.push({
            type: "prop-hit",
            x: b.x,
            y: b.y,
            propId: prop.id,
            kind: prop.kind,
          });
          if (prop.hp <= 0) {
            prop.state = "destroyed";
            next.stats.barrelsBroken += 1;
            events.push({
              type: "prop-destroyed",
              x: prop.x,
              y: prop.y - prop.depth / 2,
              propId: prop.id,
              kind: prop.kind,
              barrel: prop.kind === "barrel",
            });
            pushLootDrop(
              events,
              room,
              prop.id,
              "prop",
              prop.kind,
              prop.x,
              prop.y - prop.depth / 2,
              LOOT_DROP_TABLES.breakableProp,
              random,
            );
          }
        }
        break;
      }
    }

    if (removed) {
      if (blocked && b.owner === "player") {
        events.push({ type: "bullet-blocked", x: b.x, y: b.y, owner: b.owner });
      }
      continue;
    }

    if (b.owner === "player") {
      let hitEnemy = false;
      let pierceLeft = b.penetration ?? 0;
      const candidates = enemyHash.query(b.x, b.y, b.radius);
      candidates.sort((a, c) => a.order - c.order);
      for (const candidate of candidates) {
        const enemy = candidate.enemy;
        if (enemy.hp <= 0 || enemy.spawnDelay > 0) continue;
        if (!bulletHitsCircle(b, enemy.x, enemy.y, enemy.radius)) continue;
        hitEnemy = true;
        const hit = resolveDamage({
          base: b.damage,
          critChance: config.player.critChance,
          critMultiplier: config.player.critMultiplier,
          rng: random,
        });
        const dealt = Math.min(enemy.hp, hit.amount);
        enemy.hp -= dealt;
        enemy.hitFlash = 1;
        enemy.aiState = enemy.hp <= 0 ? "dead" : "taking_damage";
        applyKnockback(enemy, b.vx, b.vy, config.player.knockback);
        next.stats.shotsHit += 1;
        next.stats.damageDealt += dealt;
        events.push({
          type: "enemy-hit",
          x: b.x,
          y: b.y,
          damage: dealt,
          enemyId: enemy.id,
          kind: enemy.kind,
          critical: hit.critical,
        });
        if (enemy.hp <= 0) {
          next.stats.enemiesDefeated += 1;
          events.push({
            type: "enemy-killed",
            x: enemy.x,
            y: enemy.y,
            enemyId: enemy.id,
            kind: enemy.kind,
          });
          pushLootDrop(
            events,
            room,
            enemy.id,
            "enemy",
            enemy.kind,
            enemy.x,
            enemy.y,
            dropTableForEnemy(enemy.kind),
            random,
          );
        }
        if (pierceLeft > 0) {
          pierceLeft -= 1;
        } else {
          removed = true;
          break;
        }
      }

      if (
        !hitEnemy &&
        isBossActive(next, room) &&
        bulletHitsCircle(b, next.boss.x, next.boss.y, next.boss.radius)
      ) {
        removed = true;
        const bossHit = resolveDamage({
          base: b.damage,
          critChance: config.player.critChance,
          critMultiplier: config.player.critMultiplier,
          rng: random,
        });
        const dealt = Math.min(next.boss.hp, bossHit.amount);
        next.boss.hp -= dealt;
        next.boss.hitFlash = 1;
        next.stats.shotsHit += 1;
        next.stats.damageDealt += dealt;
        events.push({
          type: "boss-hit",
          x: b.x,
          y: b.y,
          damage: dealt,
          critical: bossHit.critical,
        });
        if (next.boss.hp <= 0) {
          next.stats.enemiesDefeated += 1;
          events.push({
            type: "enemy-killed",
            x: next.boss.x,
            y: next.boss.y,
            enemyId: -1,
            kind: "warden",
          });
          pushLootDrop(
            events,
            room,
            -1,
            "boss",
            "warden",
            next.boss.x,
            next.boss.y,
            dropTableForEnemy("warden"),
            random,
          );
          next.bossRoomId = null;
        }
      }
    } else {
      // Enemy orb or Warden shot vs the hero.
      const dx = b.x - player.x;
      const dy = b.y - player.y;
      const dist = Math.hypot(dx, dy);
      const hitRadius = player.radius + b.radius;

      if (dist <= hitRadius) {
        if (player.iFrameTimer > 0) {
          if (player.perfectRollId !== player.rollId) {
            player.perfectRollId = player.rollId;
            next.stats.perfectDodges += 1;
            events.push({ type: "perfect-dodge", x: player.x, y: player.y });
          }
          b.grazed = true;
        } else if (player.hurtInvuln <= 0) {
          const dealt = Math.min(player.hp, b.damage);
          player.hp -= dealt;
          player.hurtInvuln = config.player.hitInvulnerability;
          player.hitFlash = 1;
          next.stats.hitsTaken += 1;
          next.stats.damageTaken += dealt;
          removed = true;
          const source: "ring" | "burst" | "orb" =
            b.owner === "enemy" ? "orb" : b.kind === "ring" ? "ring" : "burst";
          events.push({
            type: "player-hit",
            x: player.x,
            y: player.y,
            damage: dealt,
            hpAfter: player.hp,
            source,
          });
        } else {
          b.grazed = true;
        }
      } else if (
        !b.grazed &&
        player.iFrameTimer <= 0 &&
        player.hurtInvuln <= 0 &&
        dist <= hitRadius + 12
      ) {
        b.grazed = true;
        next.stats.grazes += 1;
        events.push({
          type: "graze",
          x: (b.x + player.x) * 0.5,
          y: (b.y + player.y) * 0.5,
        });
      }
    }

    if (!removed) surviving.push(b);
  }

  next.bullets = surviving;
  next.nextBulletId = nextBulletId;
  next.enemies = next.enemies.filter((enemy) => enemy.hp > 0);
  player.hp = Math.max(0, player.hp);
  next.boss.hp = Math.max(0, next.boss.hp);

  // Run end and room clear checks.
  if (player.hp <= 0) {
    next.status = "defeat";
    events.push({ type: "defeat", x: player.x, y: player.y });
  } else if (!room.cleared) {
    const bossAlive = isBossActive(next, room);
    if (!bossAlive && next.enemies.length === 0) {
      room.cleared = true;
      for (const door of room.doors) door.locked = false;
      next.stats.roomsCleared += 1;
      next.roomCooldown = Math.max(next.roomCooldown, 0.15);
      events.push({ type: "room-cleared", roomId: room.id });
      if (room.id === next.exitRoomId) {
        next.status = "victory";
        events.push({
          type: "victory",
          x: next.boss.x,
          y: next.boss.y,
        });
      }
    }
  }

  // Door transition: only unlocked doors with a linked neighbour trigger.
  if (next.status === "playing" && next.roomCooldown <= 0) {
    for (const door of room.doors) {
      if (door.locked || !door.targetRoomId) continue;
      if (!pointInRect(door.trigger, player.x, player.y)) continue;
      const target = roomById(next, door.targetRoomId);
      if (!target) continue;

      const arrival = doorArrivalPoint(
        door.targetSide as DoorSide,
        player.radius,
      );
      next.currentRoomId = target.id;
      player.x = arrival.x;
      player.y = arrival.y;
      player.vx = 0;
      player.vy = 0;
      player.z = 0;
      player.rollTimer = 0;
      player.rollElapsed = 0;
      player.iFrameTimer = 0;
      player.rollCooldown = 0;
      player.fireTimer = 0.3;
      next.bullets = [];
      next.enemies = [];
      next.boss = { ...next.boss, hp: 0, hitFlash: 0 };
      next.bossRoomId = null;
      next.roomCooldown = 0.45;
      next.stats.roomTransitions += 1;
      patternNext = createPatternState(config);

      const locked = !target.cleared;
      events.push({
        type: "room-entered",
        roomId: target.id,
        template: target.template,
        locked,
      });
      if (locked) spawnWave(next, target, config, events, random);
      break;
    }
  }

  next.elapsed = state.elapsed + step;
  return { state: next, pattern: patternNext, events, patternEvents };
}

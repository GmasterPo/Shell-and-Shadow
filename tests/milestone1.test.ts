import { DEFAULT_CONFIG, type GameConfig } from "../src/game/config";
import {
  ENEMY_DEFS,
  WAVE_PLANS,
  createEnemyState,
  wavePlanFor,
  type EnemyKind,
  type EnemyState,
} from "../src/game/enemies";
import { stepEnemyAI } from "../src/game/enemyAI";
import {
  circleIntersectsRect,
  circlesOverlap,
  moveCircleWithSolids,
  pointInRect,
} from "../src/game/physics";
import { ProceduralAssets } from "../src/game/pixelArt";
import { createModeRng, createSeededRng } from "../src/game/rng";
import {
  DUNGEON_START_ID,
  ROOM_COLS,
  ROOM_ROWS,
  TEMPLATE_IDS,
  TileType,
  buildMovementSolids,
  generateDungeon,
  generateRoom,
  isWalkableTile,
  tileAt,
  type Room,
} from "../src/game/roomGenerator";
import {
  createRoomCombatState,
  currentRoom,
  stepRoomCombat,
  type RoomCombatState,
} from "../src/game/roomSim";
import { TargetingSystem } from "../src/game/targeting";
import { createPatternState } from "../src/game/turretPatterns";
import { approx, check, section } from "./harness";

const baseRng = () => createModeRng("story", { seed: "m1-test" }).rng;

function step(
  state: RoomCombatState,
  controls: { moveX: number; moveY: number; attack: boolean; rollDir: null },
  rng = baseRng(),
  cfg: GameConfig = DEFAULT_CONFIG,
) {
  return stepRoomCombat(
    state,
    createPatternState(cfg),
    controls,
    1 / 60,
    cfg,
    rng,
  );
}

/* ------------------------------------------------------------------ */
/* Config and core systems                                             */
/* ------------------------------------------------------------------ */

section("milestone 1 config and core systems");

{
  const p = DEFAULT_CONFIG.player;
  check("player base health 100", p.maxHp === 100);
  check("player base speed 140", p.speed === 140);
  check("weapon base damage 10", p.boltDamage === 10);
  check("weapon fire interval 0.35", approx(p.fireInterval, 0.35));
  check("projectile velocity 320", p.boltSpeed === 320);
  check("weapon range 350", p.boltRange === 350);
  check(
    "targeting system interface",
    typeof TargetingSystem.findClosestValidTarget === "function" &&
      typeof TargetingSystem.aimDirection === "function" &&
      typeof TargetingSystem.isTargetValid === "function",
  );
  check(
    "procedural assets system",
    typeof ProceduralAssets.build === "function",
  );
}

{
  // TargetingSystem: nearest valid target, reacquire on death, range cutoff.
  const player = { x: 100, y: 100 };
  const near = createEnemyState(1, "grunt", { x: 140, y: 100 }, 0);
  const far = createEnemyState(2, "spitter", { x: 220, y: 100 }, 0);
  const first = TargetingSystem.findClosestValidTarget(
    player,
    [far, near],
    350,
    null,
  );
  check("targeting picks nearest valid enemy", first === near);
  near.hp = 0;
  const switched = TargetingSystem.findClosestValidTarget(
    player,
    [far, near],
    350,
    null,
  );
  check("targeting reacquires after death", switched === far);
  const outOfRange = TargetingSystem.findClosestValidTarget(
    player,
    [createEnemyState(3, "grunt", { x: 500, y: 100 }, 0)],
    350,
    null,
  );
  check("targeting ignores out-of-range enemies", outOfRange === null);
  const empty = TargetingSystem.findClosestValidTarget(player, [], 350, null);
  check("targeting returns null with no target", empty === null);
  const aim = TargetingSystem.aimDirection(player, near);
  check(
    "aim direction normalized",
    !!aim && approx(Math.hypot(aim.x, aim.y), 1) && approx(aim.x, 1),
  );
  const spawning = createEnemyState(4, "grunt", { x: 130, y: 100 }, 0.3);
  check(
    "target validation helper",
    TargetingSystem.isTargetValid(far) === true &&
      TargetingSystem.isTargetValid(near) === false &&
      TargetingSystem.isTargetValid(spawning) === false,
  );
}

{
  // Physics and collision helpers are independent and shared.
  const rect = { x: 50, y: 40, width: 20, height: 20 };
  check("physics point in rect", pointInRect(rect, 55, 45));
  check(
    "physics circle rect",
    circleIntersectsRect(48, 50, 3, rect) &&
      !circleIntersectsRect(40, 50, 3, rect),
  );
  check(
    "physics circle overlap",
    circlesOverlap(0, 0, 5, 8, 0, 4) && !circlesOverlap(0, 0, 5, 12, 0, 4),
  );
  const blocked = moveCircleWithSolids([rect], 30, 50, 5, 20, 0, 352, 224);
  check(
    "physics movement stops at solid",
    approx(blocked.x, 45) && approx(blocked.y, 50),
  );
  const clamped = moveCircleWithSolids([], 10, 10, 9, -50, -50, 352, 224);
  check(
    "physics movement clamps to bounds",
    clamped.x === 9 && clamped.y === 9,
  );
  const open = moveCircleWithSolids([rect], 100, 50, 5, 10, 0, 352, 224);
  check("physics movement free path", open.x === 110 && open.y === 50);
}

/* ------------------------------------------------------------------ */
/* Enemy archetypes and spawning                                       */
/* ------------------------------------------------------------------ */

section("milestone 1 enemy archetypes and injected spawn rng");

{
  const archetypes: EnemyKind[] = [
    "grunt",
    "fast_grunt",
    "spitter",
    "heavy_grunt",
  ];
  check(
    "four initial grunt archetypes defined",
    archetypes.every((kind) => kind in ENEMY_DEFS),
  );
  check(
    "archetype names",
    ENEMY_DEFS.grunt.name === "Basic Grunt" &&
      ENEMY_DEFS.fast_grunt.name === "Fast Grunt" &&
      ENEMY_DEFS.spitter.name === "Ranged Grunt" &&
      ENEMY_DEFS.heavy_grunt.name === "Heavy Grunt",
  );
  check(
    "archetype behaviors",
    ENEMY_DEFS.grunt.behavior === "chase" &&
      ENEMY_DEFS.fast_grunt.behavior === "evasive" &&
      ENEMY_DEFS.spitter.behavior === "ranged" &&
      ENEMY_DEFS.heavy_grunt.behavior === "charger",
  );
  check(
    "wave plans cover all four archetypes",
    archetypes.every((kind) => WAVE_PLANS.some((plan) => plan.includes(kind))),
  );
  check(
    "wave plans use known enemies",
    WAVE_PLANS.every((plan) => plan.every((kind) => kind in ENEMY_DEFS)),
  );

  const low = wavePlanFor("seed", "room", () => 0);
  const high = wavePlanFor("seed", "room", () => 0.999999);
  check(
    "wave plan drawn from injected rng",
    JSON.stringify(low) === JSON.stringify(WAVE_PLANS[0]) &&
      JSON.stringify(high) === JSON.stringify(WAVE_PLANS[WAVE_PLANS.length - 1]),
  );
  const seededA = wavePlanFor("s", "r", createSeededRng("plan-seed"));
  const seededB = wavePlanFor("s", "r", createSeededRng("plan-seed"));
  check(
    "wave plan deterministic with seeded rng",
    JSON.stringify(seededA) === JSON.stringify(seededB),
  );
  check(
    "wave plan fallback deterministic without rng",
    JSON.stringify(wavePlanFor("seed-1", "ne")) ===
      JSON.stringify(wavePlanFor("seed-1", "ne")),
  );

  // Fast Grunt weaves sideways while approaching; Basic Grunt goes straight.
  const fast = createEnemyState(1, "fast_grunt", { x: 100, y: 100 }, 0);
  const basic = createEnemyState(2, "grunt", { x: 100, y: 100 }, 0);
  let maxLateral = 0;
  let fastSpeed = 0;
  let fastForward = 0;
  for (let i = 0; i < 60; i += 1) {
    const res = stepEnemyAI(fast, ENEMY_DEFS.fast_grunt, {
      dt: 1 / 60,
      elapsed: i / 60,
      playerX: 200,
      playerY: 100,
      playerRadius: 9,
      frozen: false,
      speedMultiplier: 1,
      rng: baseRng(),
    });
    maxLateral = Math.max(maxLateral, Math.abs(res.dirY));
    fastSpeed = res.speed;
    fastForward = res.dirX;
  }
  const basicRes = stepEnemyAI(basic, ENEMY_DEFS.grunt, {
    dt: 1 / 60,
    elapsed: 0.2,
    playerX: 200,
    playerY: 100,
    playerRadius: 9,
    frozen: false,
    speedMultiplier: 1,
    rng: baseRng(),
  });
  check(
    "fast grunt evasive approach",
    maxLateral > 0.2 && fastForward > 0.2 && fastSpeed === ENEMY_DEFS.fast_grunt.speed,
  );
  check(
    "basic grunt straight chase",
    approx(basicRes.dirX, 1) && approx(basicRes.dirY, 0),
  );

  // Ranged and Heavy archetypes act through the shared AI behaviors.
  const spitter = createEnemyState(3, "spitter", { x: 100, y: 100 }, 0);
  spitter.fireTimer = 0;
  const orb = stepEnemyAI(spitter, ENEMY_DEFS.spitter, {
    dt: 1 / 60,
    elapsed: 0,
    playerX: 180,
    playerY: 100,
    playerRadius: 9,
    frozen: false,
    speedMultiplier: 1,
    rng: baseRng(),
  });
  check("ranged grunt fires orb", !!orb.orb);
  const heavy = createEnemyState(4, "heavy_grunt", { x: 100, y: 100 }, 0);
  let heavyWindup = false;
  let heavyDash = false;
  for (let i = 0; i < 120; i += 1) {
    const res = stepEnemyAI(heavy, ENEMY_DEFS.heavy_grunt, {
      dt: 1 / 60,
      elapsed: i / 60,
      playerX: 150,
      playerY: 100,
      playerRadius: 9,
      frozen: false,
      speedMultiplier: 1,
      rng: baseRng(),
    });
    if (heavy.aiPhase === "windup") heavyWindup = true;
    if (heavy.aiPhase === "dash" && res.speed > 100) heavyDash = true;
  }
  check("heavy grunt charges", heavyWindup && heavyDash);
}

{
  // Room waves are selected with the injected RNG passed to stepRoomCombat.
  const cfg = DEFAULT_CONFIG;
  const build = (rngValue: number) => {
    const state = createRoomCombatState(cfg, "inject-wave-seed", () => rngValue);
    state.player.hp = 100000;
    state.player.maxHp = 100000;
    const room = currentRoom(state);
    const door = room.doors.find(
      (d) =>
        d.targetRoomId &&
        d.targetRoomId !== state.exitRoomId &&
        state.rooms.some((r) => r.id === d.targetRoomId && !r.cleared && r.role !== "boss"),
    );
    if (!door) throw new Error("no test door");
    state.roomCooldown = 0;
    state.player.x = door.trigger.x + door.trigger.width / 2;
    state.player.y = door.trigger.y + door.trigger.height / 2;
    const res = step(
      state,
      { moveX: 0, moveY: 0, attack: false, rollDir: null },
      () => rngValue,
      cfg,
    );
    return res.state.enemies.map((enemy) => enemy.kind);
  };
  const lowWave = build(0);
  const highWave = build(0.999999);
  check(
    "room wave spawned via injected rng",
    JSON.stringify(lowWave) === JSON.stringify([...WAVE_PLANS[0]]) &&
      JSON.stringify(highWave) === JSON.stringify([...WAVE_PLANS[WAVE_PLANS.length - 1]]),
  );
}

/* ------------------------------------------------------------------ */
/* Navigation and room generation                                      */
/* ------------------------------------------------------------------ */

section("milestone 1 room navigation");

function reachableTiles(room: Room): boolean[] {
  const solids = buildMovementSolids(room);
  const propSolids = room.props
    .filter((prop) => prop.solid && prop.state !== "destroyed")
    .map((prop) => prop.collision);
  const all = [...solids, ...propSolids];
  const free = new Array<boolean>(ROOM_COLS * ROOM_ROWS).fill(false);
  for (let ty = 0; ty < ROOM_ROWS; ty += 1) {
    for (let tx = 0; tx < ROOM_COLS; tx += 1) {
      if (!isWalkableTile(tileAt(room, tx, ty))) continue;
      const cx = tx * 16 + 8;
      const cy = ty * 16 + 8;
      if (all.some((rect) => pointInRect(rect, cx, cy))) continue;
      free[ty * ROOM_COLS + tx] = true;
    }
  }
  const seen = new Array<boolean>(ROOM_COLS * ROOM_ROWS).fill(false);
  const sx = Math.floor(room.playerStart.x / 16);
  const sy = Math.floor(room.playerStart.y / 16);
  const startIndex = sy * ROOM_COLS + sx;
  if (!free[startIndex]) return seen;
  const queue: number[] = [startIndex];
  seen[startIndex] = true;
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const tx = index % ROOM_COLS;
    const ty = Math.floor(index / ROOM_COLS);
    const neighbors = [
      [tx + 1, ty],
      [tx - 1, ty],
      [tx, ty + 1],
      [tx, ty - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx >= ROOM_COLS || ny >= ROOM_ROWS) continue;
      const ni = ny * ROOM_COLS + nx;
      if (!free[ni] || seen[ni]) continue;
      seen[ni] = true;
      queue.push(ni);
    }
  }
  return seen;
}

function tileReachable(seen: boolean[], x: number, y: number): boolean {
  const tx = Math.floor(x / 16);
  const ty = Math.floor(y / 16);
  if (tx < 0 || ty < 0 || tx >= ROOM_COLS || ty >= ROOM_ROWS) return false;
  return seen[ty * ROOM_COLS + tx];
}

{
  const allNavigable = (room: Room) => {
    const seen = reachableTiles(room);
    if (!seen.some(Boolean)) return false;
    const activeSolids = room.props
      .filter((prop) => prop.solid && prop.state !== "destroyed")
      .map((prop) => prop.collision);
    const spawnOk = room.spawnPoints.every((point) => {
      if (!tileReachable(seen, point.x, point.y)) return false;
      if (
        activeSolids.some((rect) =>
          circleIntersectsRect(point.x, point.y, 4, rect),
        )
      ) {
        return false;
      }
      const tx = Math.floor(point.x / 16);
      const ty = Math.floor(point.y / 16);
      return isWalkableTile(tileAt(room, tx, ty));
    });
    const startOk =
      tileReachable(seen, room.playerStart.x, room.playerStart.y) &&
      !activeSolids.some((rect) =>
        circleIntersectsRect(room.playerStart.x, room.playerStart.y, 6, rect),
      );
    const doorsOk = room.doors.every((door) => {
      let hasTriggerTile = false;
      for (let ty = 0; ty < ROOM_ROWS && !hasTriggerTile; ty += 1) {
        for (let tx = 0; tx < ROOM_COLS; tx += 1) {
          const cx = tx * 16 + 8;
          const cy = ty * 16 + 8;
          if (
            pointInRect(door.trigger, cx, cy) &&
            seen[ty * ROOM_COLS + tx]
          ) {
            hasTriggerTile = true;
            break;
          }
        }
      }
      return hasTriggerTile;
    });
    return startOk && spawnOk && doorsOk;
  };

  for (const template of TEMPLATE_IDS) {
    let ok = true;
    for (let i = 0; i < 8 && ok; i += 1) {
      const room = generateRoom({ seed: `nav-${template}-${i}`, template });
      if (!allNavigable(room)) ok = false;
    }
    check(`room ${template} navigable: start, spawns, doors`, ok);
  }

  const dungeon = generateDungeon("nav-dungeon");
  check(
    "dungeon rooms navigable",
    dungeon.rooms.every((room) => allNavigable(room)),
  );
  check(
    "dungeon start id present",
    dungeon.rooms.some((room) => room.id === DUNGEON_START_ID),
  );
  const anyPit = TEMPLATE_IDS.some(
    (id) => generateRoom({ seed: "pit-check", template: id }).tiles.includes(TileType.PIT),
  );
  check("pit template generates pits", anyPit);
}

/* ------------------------------------------------------------------ */
/* Gameplay loop: lock, clear, unlock, transition, death, restart      */
/* ------------------------------------------------------------------ */

section("milestone 1 room loop and restart");

{
  const cfg = DEFAULT_CONFIG;
  const rng = baseRng();
  let state = createRoomCombatState(cfg, "loop-seed", rng);
  const startRoom = currentRoom(state);
  check(
    "fresh run starts in cleared start room",
    state.status === "playing" &&
      state.player.hp === cfg.player.maxHp &&
      startRoom.id === DUNGEON_START_ID &&
      startRoom.cleared &&
      state.enemies.length === 0,
  );

  const door = startRoom.doors.find(
    (d) =>
      d.targetRoomId &&
      d.targetRoomId !== state.exitRoomId &&
      state.rooms.some(
        (r) => r.id === d.targetRoomId && !r.cleared && r.role !== "boss",
      ),
  );
  if (!door || !door.targetRoomId) throw new Error("no door to test");
  const targetId = door.targetRoomId;
  state.roomCooldown = 0;
  state.player.x = door.trigger.x + door.trigger.width / 2;
  state.player.y = door.trigger.y + door.trigger.height / 2;
  const enter = step(
    state,
    { moveX: 0, moveY: 0, attack: false, rollDir: null },
    rng,
    cfg,
  );
  state = enter.state;
  const targetRoom = state.rooms.find((r) => r.id === targetId);
  if (!targetRoom) throw new Error("target room missing");
  const entered = enter.events.find((e) => e.type === "room-entered");
  const wave = enter.events.find((e) => e.type === "wave-spawned");
  check(
    "enter room locks doors and spawns wave",
    state.currentRoomId === targetId &&
      state.stats.roomTransitions === 1 &&
      !!entered &&
      entered.type === "room-entered" &&
      entered.locked === true &&
      !!wave &&
      wave.type === "wave-spawned" &&
      wave.count === state.enemies.length &&
      state.enemies.length > 0 &&
      targetRoom.doors.every((d) => d.locked) &&
      !targetRoom.cleared,
  );

  // Defeat the wave: room clears and doors unlock.
  for (const enemy of state.enemies) enemy.hp = 0;
  const clearedStep = step(
    state,
    { moveX: 0, moveY: 0, attack: false, rollDir: null },
    rng,
    cfg,
  );
  state = clearedStep.state;
  const clearedRoom = state.rooms.find((r) => r.id === targetId);
  if (!clearedRoom) throw new Error("cleared room missing");
  check(
    "cleared room unlocks doors",
    clearedStep.events.some(
      (e) => e.type === "room-cleared" && e.roomId === targetId,
    ) &&
      clearedRoom.cleared &&
      clearedRoom.doors.every((d) => !d.locked) &&
      state.stats.roomsCleared === 1 &&
      state.roomCooldown > 0,
  );

  // Walk back through the unlocked door: transition without a new wave.
  const backDoor = clearedRoom.doors.find(
    (d) =>
      d.targetRoomId &&
      d.targetRoomId !== state.exitRoomId &&
      d.targetRoomId !== targetId &&
      state.rooms.some((r) => r.id === d.targetRoomId),
  );
  if (!backDoor || !backDoor.targetRoomId) throw new Error("no return door");
  const backTargetId = backDoor.targetRoomId;
  state.roomCooldown = 0;
  state.player.x = backDoor.trigger.x + backDoor.trigger.width / 2;
  state.player.y = backDoor.trigger.y + backDoor.trigger.height / 2;
  const backStep = step(
    state,
    { moveX: 0, moveY: 0, attack: false, rollDir: null },
    rng,
    cfg,
  );
  state = backStep.state;
  const backEntered = backStep.events.find((e) => e.type === "room-entered");
  check(
    "unlocked door transitions to next room",
    state.currentRoomId === backTargetId &&
      state.stats.roomTransitions === 2 &&
      !!backEntered &&
      backEntered.type === "room-entered" &&
      backEntered.locked === false &&
      !backStep.events.some((e) => e.type === "wave-spawned"),
  );

  // Destructible prop: a player bolt breaks a barrel/crate.
  const propRoom = currentRoom(state);
  const breakable = propRoom.props.find(
    (prop) => prop.destructible && prop.state !== "destroyed",
  );
  if (breakable) {
    breakable.hp = 1;
    state.bullets = [
      {
        id: 999,
        owner: "player",
        kind: "bolt",
        x: breakable.collision.x - 3,
        y: breakable.collision.y + breakable.collision.height / 2,
        vx: cfg.player.boltSpeed,
        vy: 0,
        radius: cfg.player.boltRadius,
        damage: cfg.player.boltDamage,
        ttl: 2,
        age: 0,
        grazed: true,
        seed: 0.5,
      },
    ];
    const propStep = step(
      state,
      { moveX: 0, moveY: 0, attack: false, rollDir: null },
      rng,
      cfg,
    );
    state = propStep.state;
    const brokenAfter = currentRoom(state).props.find(
      (prop) => prop.id === breakable.id,
    );
    check(
      "bolt destroys environmental prop",
      brokenAfter?.state === "destroyed" &&
        propStep.events.some(
          (e) => e.type === "prop-destroyed" && e.propId === breakable.id,
        ),
    );
  } else {
    check("bolt destroys environmental prop", false, "no destructible prop");
  }

  // Death: enemy contact defeats the hero; a new run restarts cleanly.
  let deathState = createRoomCombatState(cfg, "death-seed", rng);
  deathState.player.hp = 5;
  const killer = createEnemyState(
    1,
    "grunt",
    { x: deathState.player.x, y: deathState.player.y },
    0,
  );
  killer.hp = 1000;
  killer.maxHp = 1000;
  deathState.enemies = [killer];
  let defeatSeen = false;
  for (let i = 0; i < 120 && deathState.status === "playing"; i += 1) {
    const res = step(
      deathState,
      { moveX: 0, moveY: 0, attack: false, rollDir: null },
      rng,
      cfg,
    );
    deathState = res.state;
    if (res.events.some((e) => e.type === "defeat")) defeatSeen = true;
  }
  check(
    "player death ends run with defeat",
    deathState.status === "defeat" && defeatSeen && deathState.player.hp === 0,
  );

  const restarted = createRoomCombatState(cfg, "death-seed", rng);
  check(
    "restart creates fresh run",
    restarted.status === "playing" &&
      restarted.player.hp === cfg.player.maxHp &&
      restarted.enemies.length === 0 &&
      restarted.stats.roomsCleared === 0 &&
      restarted.stats.roomTransitions === 0 &&
      restarted.elapsed === 0 &&
      currentRoom(restarted).id === DUNGEON_START_ID,
  );
}

{
  // Room generated for a seeded run stays the same for the same seed input.
  const d1 = generateDungeon("same-seed");
  const d2 = generateDungeon("same-seed");
  check(
    "dungeon deterministic for same seed",
    JSON.stringify(d1) === JSON.stringify(d2),
  );
}

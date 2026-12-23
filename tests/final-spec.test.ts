import { AnimationManager } from "../src/game/AnimationManager";
import { AudioManager } from "../src/game/audio";
import { Camera } from "../src/game/Camera";
import {
  createCombatTelemetry,
  recordCombatTelemetry,
  snapshotCombatTelemetry,
  syncTelemetryStats,
} from "../src/game/combatTelemetry";
import { DEFAULT_CONFIG } from "../src/game/config";
import {
  buildDebugSnapshot,
  isDebugEnabled,
} from "../src/game/debugTools";
import {
  addDamageNumber,
  createEffects,
  updateEffects,
} from "../src/game/effects";
import { EffectsManager } from "../src/game/EffectsManager";
import {
  applyEnemyModifiers,
  createEnemyState,
  ENEMY_DEFS,
} from "../src/game/enemies";
import { stepEnemyAI } from "../src/game/enemyAI";
import {
  createLootDropEvent,
  LOOT_DROP_TABLES,
} from "../src/game/lootEvents";
import {
  CollisionSystem,
  PhysicsSystem,
  SpatialHash,
} from "../src/game/physics";
import { ProceduralAssets } from "../src/game/ProceduralAssets";
import { createSeededRNG, createSeededRng } from "../src/game/rng";
import { deriveRoomState, RoomManager } from "../src/game/roomManager";
import {
  generateRoom,
  TEMPLATE_IDS,
  TileType,
  validateRoom,
} from "../src/game/roomGenerator";
import {
  createRoomCombatState,
  currentRoom,
  stepRoomCombat,
  type RoomCombatEvent,
  type RoomCombatState,
} from "../src/game/roomSim";
import { RunManager } from "../src/game/runManager";
import { createPatternState } from "../src/game/turretPatterns";
import {
  FIRING_PATTERNS,
  FiringPatternSystem,
  fireCooldown,
  WeaponController,
  WeaponDefinitions,
  WeaponSystem,
  weaponFromConfig,
} from "../src/game/weapons";
import { approx, check, section } from "./harness";

const baseRng = () => createSeededRng("final-spec-test");

function step(
  state: RoomCombatState,
  controls: { moveX: number; moveY: number; attack: boolean; rollDir: null },
  rng = baseRng(),
) {
  return stepRoomCombat(
    state,
    createPatternState(DEFAULT_CONFIG),
    controls,
    1 / 60,
    DEFAULT_CONFIG,
    rng,
  );
}

/* ------------------------------------------------------------------ */
/* Tuning and enemy roster                                             */
/* ------------------------------------------------------------------ */

section("final spec: tuning, roster and RNG");

{
  const p = DEFAULT_CONFIG.player;
  check(
    "player and firearm base values",
    p.maxHp === 100 &&
      p.speed === 140 &&
      p.radius === 7 &&
      approx(p.hitInvulnerability, 0.75) &&
      p.boltDamage === 10 &&
      approx(p.fireInterval, 0.35) &&
      p.boltSpeed === 320 &&
      p.boltRange === 350 &&
      approx(p.boltRadius, 4),
  );
  const w = weaponFromConfig(DEFAULT_CONFIG);
  check(
    "basic firearm definition",
    w.damage === 10 &&
      approx(w.fireInterval, 0.35) &&
      w.projectileSpeed === 320 &&
      approx(w.projectileTtl, 1.5) &&
      w.range === 350 &&
      w.projectileSize === 8 &&
      w.penetration === 0 &&
      approx(w.critChance, 0) &&
      w.firingPattern.kind === "single" &&
      approx(fireCooldown(w), 0.35),
  );
  check(
    "four archetype stats match spec",
    ENEMY_DEFS.grunt.hp === 30 &&
      ENEMY_DEFS.grunt.contactDamage === 5 &&
      ENEMY_DEFS.grunt.speed === 65 &&
      ENEMY_DEFS.fast_grunt.hp === 20 &&
      ENEMY_DEFS.fast_grunt.contactDamage === 4 &&
      ENEMY_DEFS.fast_grunt.speed === 105 &&
      ENEMY_DEFS.spitter.hp === 25 &&
      ENEMY_DEFS.spitter.contactDamage === 6 &&
      ENEMY_DEFS.spitter.speed === 40 &&
      ENEMY_DEFS.heavy_grunt.hp === 80 &&
      ENEMY_DEFS.heavy_grunt.contactDamage === 12 &&
      ENEMY_DEFS.heavy_grunt.speed === 35 &&
      ENEMY_DEFS.heavy_grunt.chargeWindup > 0,
  );
  const a = createSeededRNG("spec-seed");
  const b = createSeededRng("spec-seed");
  check(
    "createSeededRNG alias is deterministic",
    a() === b() && createSeededRNG("spec-seed")() === createSeededRng("spec-seed")(),
  );
}

/* ------------------------------------------------------------------ */
/* Weapon architecture and firing patterns                             */
/* ------------------------------------------------------------------ */

section("final spec: weapon system and firing patterns");

{
  const single = FiringPatternSystem.resolve(FIRING_PATTERNS.single());
  check(
    "single pattern fires one centered shot",
    single.kind === "single" &&
      single.shots.length === 1 &&
      single.shots[0].angleOffset === 0 &&
      single.shots[0].delay === 0 &&
      single.shots[0].damageScale === 1 &&
      !single.requiresCharge &&
      !single.continuous,
  );
  const burst = FiringPatternSystem.resolve(FIRING_PATTERNS.burst(3, 0.1));
  check(
    "burst pattern delays sequential shots",
    burst.shots.length === 3 &&
      approx(burst.shots[0].delay, 0) &&
      approx(burst.shots[1].delay, 0.1) &&
      approx(burst.shots[2].delay, 0.2) &&
      burst.shots.every((shot) => shot.angleOffset === 0),
  );
  const spread = FiringPatternSystem.resolve(FIRING_PATTERNS.spread(5, 0.8));
  check(
    "spread pattern fans shots evenly",
    spread.shots.length === 5 &&
      approx(spread.shots[0].angleOffset, -0.4) &&
      approx(spread.shots[2].angleOffset, 0) &&
      approx(spread.shots[4].angleOffset, 0.4),
  );
  const radial = FiringPatternSystem.resolve(FIRING_PATTERNS.radial(8));
  check(
    "radial pattern covers full circle",
    radial.shots.length === 8 &&
      approx(radial.shots[1].angleOffset, Math.PI / 4) &&
      approx(radial.shots[7].angleOffset, (Math.PI * 2 * 7) / 8),
  );
  const multi = FiringPatternSystem.resolve(FIRING_PATTERNS.multi(2, 0.2));
  check(
    "multi projectile pattern splits shots",
    multi.shots.length === 2 &&
      approx(multi.shots[0].angleOffset, -0.1) &&
      approx(multi.shots[1].angleOffset, 0.1),
  );
  const charge = FiringPatternSystem.resolve(FIRING_PATTERNS.charge(0.7, 2.5));
  check(
    "charge pattern metadata",
    charge.requiresCharge &&
      approx(charge.chargeTime, 0.7) &&
      charge.shots.length === 1 &&
      approx(charge.shots[0].damageScale, 2.5),
  );
  const beam = FiringPatternSystem.resolve(FIRING_PATTERNS.beam(0.4));
  check(
    "beam pattern metadata",
    beam.continuous && approx(beam.beamDuration, 0.4) && beam.shots.length === 1,
  );
  const rotated = FiringPatternSystem.rotate(1, 0, Math.PI / 2);
  check(
    "pattern rotate turns aim vector",
    approx(rotated.x, 0, 0.0001) && approx(rotated.y, 1, 0.0001),
  );

  const controller = new WeaponController(weaponFromConfig(DEFAULT_CONFIG));
  const first = controller.fire();
  check(
    "weapon controller fires when ready",
    !!first && first.kind === "single" && !controller.ready && approx(controller.cooldownRemaining, 0.35),
  );
  check("weapon controller blocks during cooldown", controller.fire() === null);
  controller.tick(0.35);
  check("weapon controller ready after interval", controller.ready && !!controller.fire());
  controller.reset();
  check("weapon controller reset", controller.ready);

  const systemController = WeaponSystem.create(DEFAULT_CONFIG);
  check(
    "weapon system factory and catalog",
    systemController.weapon.id === "bolt-caster" &&
      !!WeaponSystem.fire(systemController) &&
      "bolt-caster" in WeaponDefinitions,
  );
}

/* ------------------------------------------------------------------ */
/* Damage, modifiers, physics broadphase                              */
/* ------------------------------------------------------------------ */

section("final spec: modifiers, AI states, spatial hash");

{
  const modded = applyEnemyModifiers(ENEMY_DEFS.grunt, [
    { id: "elite-hp", hpMul: 2, speedMul: 1.5, armor: 3, resistance: 0.8, specialAbilities: ["summon"] },
    { id: "elite-dmg", damageMul: 1.2, attackSpeedMul: 2 },
  ]);
  check(
    "enemy modifiers scale stats without mutation",
    modded.hp === 60 &&
      approx(modded.speed, 65 * 1.5) &&
      approx(modded.contactDamage, 6) &&
      modded.armor === 3 &&
      approx(modded.resistance ?? 1, 0.8) &&
      modded.specialAbilities?.includes("summon") === true &&
      ENEMY_DEFS.grunt.hp === 30,
  );
  check(
    "modifiers scale ranged attack speed and damage",
    (() => {
      const ranged = applyEnemyModifiers(ENEMY_DEFS.spitter, [
        { id: "r", damageMul: 2, attackSpeedMul: 2 },
      ]);
      return (
        approx(ranged.fireInterval, ENEMY_DEFS.spitter.fireInterval / 2) &&
        approx(ranged.bulletDamage, 12)
      );
    })(),
  );

  const frozen = createEnemyState(1, "grunt", { x: 100, y: 100 }, 0);
  stepEnemyAI(frozen, ENEMY_DEFS.grunt, {
    dt: 1 / 60,
    elapsed: 0,
    playerX: 150,
    playerY: 100,
    playerRadius: 7,
    frozen: true,
    speedMultiplier: 0,
    rng: baseRng(),
  });
  check("frozen enemy enters stunned AI state", frozen.aiState === "stunned");
  const chasing = createEnemyState(2, "grunt", { x: 100, y: 100 }, 0);
  stepEnemyAI(chasing, ENEMY_DEFS.grunt, {
    dt: 1 / 60,
    elapsed: 0,
    playerX: 180,
    playerY: 100,
    playerRadius: 7,
    frozen: false,
    speedMultiplier: 1,
    rng: baseRng(),
  });
  check("chasing enemy enters pursuing AI state", chasing.aiState === "pursuing");
  const fastSurround = createEnemyState(3, "fast_grunt", { x: 110, y: 100 }, 0);
  const surroundRes = stepEnemyAI(fastSurround, ENEMY_DEFS.fast_grunt, {
    dt: 1 / 60,
    elapsed: 0.2,
    playerX: 100,
    playerY: 100,
    playerRadius: 7,
    frozen: false,
    speedMultiplier: 1,
    rng: baseRng(),
  });
  check(
    "fast grunt circles at contact range",
    fastSurround.aiState === "attacking" && approx(Math.abs(surroundRes.dirY), 1, 0.01),
  );
  const ranged = createEnemyState(4, "spitter", { x: 100, y: 100 }, 0);
  stepEnemyAI(ranged, ENEMY_DEFS.spitter, {
    dt: 1 / 60,
    elapsed: 0,
    playerX: 110,
    playerY: 100,
    playerRadius: 7,
    frozen: false,
    speedMultiplier: 1,
    rng: baseRng(),
  });
  check("ranged grunt repositions when approached", ranged.aiState === "repositioning");

  const hash = new SpatialHash<{ x: number; y: number; radius: number; id: string }>(32);
  hash.insert({ x: 10, y: 10, radius: 5, id: "a" });
  hash.insert({ x: 200, y: 150, radius: 5, id: "b" });
  hash.insert({ x: 300, y: 100, radius: 20, id: "big" });
  const near = hash.query(14, 12, 4);
  check(
    "spatial hash finds nearby bodies only",
    near.some((b) => b.id === "a") && !near.some((b) => b.id === "b"),
  );
  const wide = hash.query(290, 100, 10);
  check(
    "spatial hash dedupes multi-cell bodies",
    wide.filter((b) => b.id === "big").length === 1,
  );
  hash.clear();
  check("spatial hash clear", hash.query(0, 0, 1000).length === 0);
  check(
    "physics and collision systems exported",
    typeof PhysicsSystem.moveCircleWithSolids === "function" &&
      typeof CollisionSystem.queryCircle === "function" &&
      CollisionSystem.queryCircle(hash, { x: 0, y: 0, radius: 1 }).length === 0,
  );

  // Bullet penetration: one bolt with penetration 1 hits two lined-up enemies.
  const state = createRoomCombatState(DEFAULT_CONFIG, "penetration-seed", baseRng());
  const room = currentRoom(state);
  room.props = [];
  for (let i = 0; i < room.tiles.length; i += 1) {
    if (room.tiles[i] === TileType.PIT) room.tiles[i] = TileType.FLOOR;
  }
  const e1 = createEnemyState(1, "grunt", { x: 160, y: 112 }, 0);
  const e2 = createEnemyState(2, "grunt", { x: 165, y: 112 }, 0);
  e1.x = 160;
  e1.y = 112;
  e2.x = 164;
  e2.y = 112;
  e1.hp = 100;
  e1.maxHp = 100;
  e2.hp = 100;
  e2.maxHp = 100;
  state.enemies.push(e1, e2);
  state.bullets = [
    {
      id: 50,
      owner: "player",
      kind: "bolt",
      x: 158,
      y: 112,
      vx: 320,
      vy: 0,
      radius: 4,
      damage: 10,
      ttl: 1.5,
      age: 0,
      grazed: true,
      penetration: 1,
      seed: 0.5,
    },
  ];
  const result = step(state, { moveX: 0, moveY: 0, attack: false, rollDir: null });
  const firstEnemy = result.state.enemies.find((e) => e.id === 1);
  const secondEnemy = result.state.enemies.find((e) => e.id === 2);
  const hits = result.events.filter(
    (event): event is Extract<RoomCombatEvent, { type: "enemy-hit" }> =>
      event.type === "enemy-hit",
  );
  check(
    "penetrating bolt hits two enemies",
    hits.length === 2 &&
      !!firstEnemy &&
      !!secondEnemy &&
      firstEnemy.hp < 100 &&
      secondEnemy.hp < 100,
  );
}

/* ------------------------------------------------------------------ */
/* Room metadata, validation, props, loot events                      */
/* ------------------------------------------------------------------ */

section("final spec: room metadata, validation, props, loot events");

{
  for (const id of TEMPLATE_IDS) {
    const room = generateRoom({ seed: `meta-${id}`, template: id });
    const m = room.metadata;
    check(
      `room ${id} metadata and validation`,
      m.roomId === room.id &&
        m.roomType === room.role &&
        m.difficultyRating >= 1 &&
        m.width === 352 &&
        m.height === 224 &&
        m.doorLocations.length === room.doors.length &&
        m.enemySpawnLocations.length === room.spawnPoints.length &&
        m.propLocations.length === room.props.length &&
        m.encounter.enemySlots === room.spawnPoints.length &&
        m.secretRoom.compatible &&
        Array.isArray(m.secretRoom.hiddenDoors) &&
        Array.isArray(m.secretRoom.destructibleWalls) &&
        m.hazards.compatible.includes("pit") &&
        m.loot.tableId.length > 0 &&
        m.connectivity.links.length === room.doors.length &&
        validateRoom(room).valid,
    );
  }
  check(
    "crates and barrels are destructible props",
    TEMPLATE_IDS.every((id) => {
      const room = generateRoom({ seed: `props-${id}`, template: id });
      const crates = room.props.filter((p) => p.kind === "crate");
      const barrels = room.props.filter((p) => p.kind === "barrel");
      return (
        crates.every((p) => p.destructible && p.hp > 0) &&
        barrels.every((p) => p.destructible && p.hp > 0)
      );
    }),
  );

  // Corrupt a room: move a spawn into a wall. Validation must reject it.
  const broken = generateRoom({ seed: "broken-room", template: "open-arena" });
  broken.spawnPoints[0] = { x: 4, y: 4 };
  const validation = validateRoom(broken);
  check(
    "room validation rejects wall spawn",
    !validation.valid && validation.errors.some((err) => err.includes("spawn")),
  );

  const openState = createRoomCombatState(DEFAULT_CONFIG, "loot-seed", baseRng());
  const lootRoom = currentRoom(openState);
  lootRoom.props = [];
  for (let i = 0; i < lootRoom.tiles.length; i += 1) {
    if (lootRoom.tiles[i] === TileType.PIT) lootRoom.tiles[i] = TileType.FLOOR;
  }
  const victim = createEnemyState(1, "grunt", { x: lootRoom.playerStart.x + 40, y: lootRoom.playerStart.y }, 0);
  victim.hp = 1;
  openState.enemies.push(victim);
  openState.bullets = [
    {
      id: 1,
      owner: "player",
      kind: "bolt",
      x: victim.x - 6,
      y: victim.y,
      vx: 320,
      vy: 0,
      radius: 4,
      damage: 10,
      ttl: 1.5,
      age: 0,
      grazed: true,
      seed: 0.5,
    },
  ];
  const killStep = step(openState, { moveX: 0, moveY: 0, attack: false, rollDir: null });
  const loot = killStep.events.find(
    (event): event is Extract<RoomCombatEvent, { type: "loot-drop" }> =>
      event.type === "loot-drop",
  );
  check(
    "enemy death emits loot-drop event",
    !!loot &&
      loot.sourceType === "enemy" &&
      loot.sourceKind === "grunt" &&
      loot.dropTableId === LOOT_DROP_TABLES.enemy &&
      loot.context.roomId === lootRoom.id &&
      typeof loot.seed === "number",
  );
  const seededDrop = createLootDropEvent({
    sourceId: "p1",
    sourceType: "prop",
    sourceKind: "crate",
    x: 1,
    y: 2,
    dropTableId: LOOT_DROP_TABLES.breakableProp,
    rng: () => 0.25,
    context: { roomId: "r", roomTemplate: "open-arena", roomRole: "combat" },
  });
  check("loot event helper draws injected seed", seededDrop.seed === 0.25 && seededDrop.sourceType === "prop");

  // Destructible crate emits a prop loot-drop event when broken.
  const crateState = createRoomCombatState(DEFAULT_CONFIG, "crate-seed", baseRng());
  const crateRoom = currentRoom(crateState);
  crateRoom.props = [];
  for (let i = 0; i < crateRoom.tiles.length; i += 1) {
    if (crateRoom.tiles[i] === TileType.PIT) crateRoom.tiles[i] = TileType.FLOOR;
  }
  const crateRoomData = generateRoom({ seed: "crate-room", template: "staggered-crates" });
  const crate = crateRoomData.props.find((p) => p.kind === "crate");
  if (!crate) throw new Error("no crate generated");
  crate.hp = 1;
  crate.x = crateRoom.playerStart.x + 40;
  crate.y = crateRoom.playerStart.y;
  crate.collision = { x: crate.x - 7, y: crate.y - 4, width: 14, height: 7 };
  crateRoom.props.push(crate);
  crateState.bullets = [
    {
      id: 2,
      owner: "player",
      kind: "bolt",
      x: crate.collision.x - 3,
      y: crate.collision.y + crate.collision.height / 2,
      vx: 320,
      vy: 0,
      radius: 4,
      damage: 10,
      ttl: 1.5,
      age: 0,
      grazed: true,
      seed: 0.5,
    },
  ];
  const crateStep = step(crateState, { moveX: 0, moveY: 0, attack: false, rollDir: null });
  const propLoot = crateStep.events.find(
    (event): event is Extract<RoomCombatEvent, { type: "loot-drop" }> =>
      event.type === "loot-drop",
  );
  check(
    "broken crate emits prop loot-drop and debris events",
    crateStep.events.some(
      (event) => event.type === "prop-destroyed" && event.kind === "crate" && !event.barrel,
    ) &&
      !!propLoot &&
      propLoot.sourceType === "prop" &&
      propLoot.dropTableId === LOOT_DROP_TABLES.breakableProp,
  );
}

/* ------------------------------------------------------------------ */
/* Telemetry, room/run managers, audio, debug, rendering helpers      */
/* ------------------------------------------------------------------ */

section("final spec: telemetry, managers, audio, debug, helpers");

{
  const telemetry = createCombatTelemetry();
  syncTelemetryStats(telemetry, { shotsFired: 5, shotsHit: 4 });
  recordCombatTelemetry(telemetry, { type: "enemy-hit", x: 0, y: 0, damage: 10, enemyId: 1, kind: "grunt" }, 1);
  recordCombatTelemetry(telemetry, { type: "boss-hit", x: 0, y: 0, damage: 20 }, 1);
  recordCombatTelemetry(telemetry, { type: "player-hit", x: 0, y: 0, damage: 5, hpAfter: 95, source: "contact" }, 1);
  recordCombatTelemetry(telemetry, { type: "dodge", x: 0, y: 0, dirX: 1, dirY: 0 }, 1);
  recordCombatTelemetry(telemetry, { type: "enemy-killed", x: 0, y: 0, enemyId: 1, kind: "grunt" }, 2);
  recordCombatTelemetry(telemetry, { type: "prop-destroyed", x: 0, y: 0, propId: "p", kind: "barrel", barrel: true }, 2);
  recordCombatTelemetry(telemetry, { type: "room-entered", roomId: "nw", template: "open-arena", locked: false }, 10);
  recordCombatTelemetry(telemetry, { type: "room-cleared", roomId: "nw" }, 14);
  recordCombatTelemetry(telemetry, { type: "defeat", x: 0, y: 0 }, 15);
  recordCombatTelemetry(
    telemetry,
    {
      type: "loot-drop",
      sourceId: 1,
      sourceType: "enemy",
      sourceKind: "grunt",
      x: 0,
      y: 0,
      dropTableId: LOOT_DROP_TABLES.enemy,
      seed: 0.1,
      context: { roomId: "nw", roomTemplate: "open-arena", roomRole: "start" },
    },
    15,
  );
  const snap = snapshotCombatTelemetry(telemetry);
  check(
    "combat telemetry counters",
    snap.damageDealt === 30 &&
      snap.damageReceived === 5 &&
      snap.shotsFired === 5 &&
      snap.shotsHit === 4 &&
      approx(snap.accuracy, 0.8) &&
      snap.enemiesDefeated === 1 &&
      snap.damageByWeapon["bolt-caster"] === 30 &&
      approx(snap.averageRoomClearTime, 4) &&
      snap.dodgeUsage === 1 &&
      snap.playerDeaths === 1 &&
      snap.propsDestroyed === 1 &&
      snap.roomsCleared === 1 &&
      snap.lootEvents === 1,
  );

  const room = generateRoom({ seed: "rm-state", template: "open-arena", role: "combat" });
  check(
    "room manager states",
    deriveRoomState({ room, currentRoomId: "other", enemiesAlive: 2, bossActive: false }) === "inactive" &&
      deriveRoomState({ room, currentRoomId: room.id, enemiesAlive: 2, bossActive: false }) === "locked" &&
      deriveRoomState({ room, currentRoomId: room.id, enemiesAlive: 0, bossActive: false, entering: true }) === "entering" &&
      deriveRoomState({ room, currentRoomId: room.id, enemiesAlive: 0, bossActive: false, clearing: true }) === "clearing" &&
      deriveRoomState({ room: { ...room, cleared: true }, currentRoomId: room.id, enemiesAlive: 0, bossActive: false }) === "cleared" &&
      RoomManager.canExit("cleared") &&
      !RoomManager.canExit("locked") &&
      RoomManager.doorsLocked("locked") &&
      RoomManager.isCombatActive("locked"),
  );

  const runs = new RunManager();
  const started = runs.start("seed-a", 100);
  const finished = runs.finish("defeat", 200);
  let freshBuilds = 0;
  const restarted = runs.restart(
    (seed) => {
      freshBuilds += 1;
      return createRoomCombatState(DEFAULT_CONFIG, seed ?? "x", baseRng());
    },
    "seed-a",
    300,
  );
  check(
    "run manager start, finish and clean restart",
    started.phase === "playing" &&
      finished.phase === "defeat" &&
      restarted.descriptor.phase === "playing" &&
      restarted.descriptor.restarts === 1 &&
      restarted.descriptor.runId > started.runId &&
      freshBuilds === 1 &&
      restarted.state.status === "playing" &&
      restarted.state.player.hp === 100 &&
      restarted.state.stats.shotsFired === 0,
  );

  const audio = new AudioManager();
  audio.play("weapon-fire", 0);
  audio.play("enemy-hit", 100);
  audio.setMuted(true);
  audio.play("enemy-death", 200);
  check(
    "audio manager safe without WebAudio",
    audio.played === 3 && audio.lastEvent === "enemy-death",
  );
  let startedOsc = 0;
  const fakeParam = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} };
  const fakeContext = {
    currentTime: 0,
    state: "running",
    destination: {},
    createGain: () => ({ gain: fakeParam, connect() {} }),
    createOscillator: () => ({
      type: "sine",
      frequency: fakeParam,
      connect() {},
      start() { startedOsc += 1; },
      stop() {},
    }),
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
  const audio2 = new AudioManager(() => fakeContext as unknown as AudioContext);
  audio2.play("room-clear", 0);
  check("audio manager schedules synthesized tone", startedOsc === 1);

  const state = createRoomCombatState(DEFAULT_CONFIG, "debug-seed", baseRng());
  const debug = buildDebugSnapshot({ state, config: DEFAULT_CONFIG, fps: 59.94, telemetry });
  check(
    "debug snapshot exposes dev data",
    debug.fps === 59.9 &&
      debug.activeEnemies === 0 &&
      debug.activeProjectiles === 0 &&
      debug.room.id === state.currentRoomId &&
      debug.player.x === state.player.x &&
      debug.collisionRects.length > 0 &&
      Array.isArray(debug.aiStates) &&
      debug.targeting.targetId === null &&
      debug.telemetry.damageDealt === 30,
  );
  check(
    "debug gated out of production and default play",
    !isDebugEnabled("?debug=1", true) &&
      !isDebugEnabled("", false) &&
      isDebugEnabled("?debug=1", false),
  );

  const fx = EffectsManager.create();
  addDamageNumber(fx, 10, 20, 10, true);
  updateEffects(fx, 0.3);
  check(
    "floating damage number rises and expires",
    fx.numbers.length === 1 && fx.numbers[0].y < 20 && fx.numbers[0].critical,
  );
  updateEffects(fx, 0.3);
  check("floating damage number expires", fx.numbers.length === 0);
  check(
    "procedural assets entry module",
    typeof ProceduralAssets.build === "function" &&
      typeof EffectsManager.addGlow === "function" &&
      typeof EffectsManager.update === "function",
  );

  const manager = new AnimationManager();
  const f1 = manager.advance("enemy-1", "enemy", 0.25, 4, 10);
  const f2 = manager.advance("enemy-1", "enemy", 0.05, 4, 10);
  check(
    "animation manager advances frames",
    f1 === 2 && f2 === 3 && AnimationManager.frameFor(0.25, 10, 4) === 2 && AnimationManager.flipFor(-1) === -1,
  );
  check(
    "camera helpers",
    Camera.shakeOffset(0, 0).x === 0 &&
      Number.isInteger(Camera.shakeOffset(6, 123.4).x) &&
      Camera.integerScale(960, 540, 1) === 2 &&
      Camera.integerScale(480, 270, 1) === 1 &&
      Camera.centerOffset(960, 540, 2).x === 0,
  );
}

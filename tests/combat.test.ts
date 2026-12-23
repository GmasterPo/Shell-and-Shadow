import {
  applyKnockback,
  applyStatusEffect,
  decayKnockback,
  resolveDamage,
  tickStatusEffects,
  type StatusEffectState,
} from "../src/game/combat";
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
import { createModeRng } from "../src/game/rng";
import {
  createRoomCombatState,
  stepRoomCombat,
  type RoomCombatEvent,
  type RoomCombatState,
} from "../src/game/roomSim";
import { createPatternState } from "../src/game/turretPatterns";
import { TileType } from "../src/game/roomGenerator";
import { approx, check, section } from "./harness";

section("damage, crits, knockback, status");

{
  const never = () => {
    throw new Error("rng should not be drawn");
  };
  const plain = resolveDamage({ base: 10, critChance: 0, rng: never });
  check("damage no crit skips rng", plain.amount === 10 && !plain.critical);
  const crit = resolveDamage({
    base: 10,
    critChance: 1,
    critMultiplier: 2,
    modifiers: [1.5, 2],
    rng: () => 0,
  });
  check("damage crit and modifiers", crit.amount === 60 && crit.critical);
  const noCrit = resolveDamage({
    base: 10,
    critChance: 0.5,
    critMultiplier: 2,
    rng: () => 0.9,
  });
  check("damage crit miss", noCrit.amount === 10 && !noCrit.critical);

  const target = { statuses: [] as StatusEffectState[], ccImmune: false };
  check("apply burn", applyStatusEffect(target, "burn", 1, 8));
  const tickHalf = tickStatusEffects(target.statuses, 0.5);
  check("burn damage over time", approx(tickHalf.damage, 4) && !tickHalf.frozen);
  check("burn remains", target.statuses.length === 1);
  const tickEnd = tickStatusEffects(target.statuses, 0.6);
  check("burn expires", tickEnd.damage > 0 && target.statuses.length === 0);

  const shockTarget = { statuses: [] as StatusEffectState[] };
  applyStatusEffect(shockTarget, "shock", 1, 0.4);
  check("shock slows", approx(tickStatusEffects(shockTarget.statuses, 0.1).speedMultiplier, 0.6));

  const freezeTarget = { statuses: [] as StatusEffectState[] };
  applyStatusEffect(freezeTarget, "freeze", 0.5, 0);
  const frozen = tickStatusEffects(freezeTarget.statuses, 0.1);
  check("freeze stops movement", frozen.frozen && frozen.speedMultiplier === 0 && frozen.controlMultiplier === 0);

  const immune = { statuses: [] as StatusEffectState[], ccImmune: true };
  check("freeze respects cc immunity", !applyStatusEffect(immune, "freeze", 1, 0));
  check("dot allowed on cc immune", applyStatusEffect(immune, "poison", 1, 4));
  tickStatusEffects(freezeTarget.statuses, 0.6);
  check("freeze expires", freezeTarget.statuses.length === 0);

  const refreshed = { statuses: [] as StatusEffectState[] };
  applyStatusEffect(refreshed, "burn", 1, 3);
  applyStatusEffect(refreshed, "burn", 2, 5);
  check("status refresh keeps strongest", refreshed.statuses[0].remaining === 2 && refreshed.statuses[0].magnitude === 5);

  const knock = { knockX: 0, knockY: 0 };
  applyKnockback(knock, 3, 4, 50);
  check("knockback impulse normalized", approx(knock.knockX, 30) && approx(knock.knockY, 40));
  for (let i = 0; i < 120; i += 1) decayKnockback(knock, 1 / 60);
  check("knockback decays to zero", knock.knockX === 0 && knock.knockY === 0);
}

section("enemy catalog and AI");

{
  const kinds = Object.keys(ENEMY_DEFS) as EnemyKind[];
  check("enemy kinds configured", kinds.length >= 4);
  check("behaviors are data-driven", kinds.every((kind) => typeof ENEMY_DEFS[kind].behavior === "string"));
  check("enemy behaviors cover chase/ranged/charger/area", [
    "chase",
    "ranged",
    "charger",
    "area",
  ].every((b) => kinds.some((kind) => ENEMY_DEFS[kind].behavior === b)));

  check("wave plans deterministic", JSON.stringify(wavePlanFor("seed-1", "ne")) === JSON.stringify(wavePlanFor("seed-1", "ne")));
  const allValid = kinds.length > 0 && WAVE_PLANS.every((plan) => plan.every((kind) => kind in ENEMY_DEFS));
  check("wave plans use known enemies", allValid);
  const plans = new Set<string>();
  for (let i = 0; i < 60; i += 1) plans.add(wavePlanFor(`seed-${i}`, "ne").join(","));
  check("wave plans vary by seed", plans.size >= 2, [...plans].join(" | "));

  const rng = createSeededRngForAI();
  // Charger: windup -> dash -> recover.
  const charger = createEnemyState(1, "charger", { x: 100, y: 100 }, 0);
  const chargerDef = ENEMY_DEFS.charger;
  let sawWindup = false;
  let sawDash = false;
  let sawRecover = false;
  let chargeDamageSeen = 0;
  for (let i = 0; i < 120; i += 1) {
    const res = stepEnemyAI(charger, chargerDef, {
      dt: 1 / 60,
      elapsed: i / 60,
      playerX: 150,
      playerY: 100,
      playerRadius: 9,
      frozen: false,
      speedMultiplier: 1,
      rng,
    });
    if (charger.aiPhase === "windup") sawWindup = true;
    if (charger.aiPhase === "dash") {
      sawDash = true;
      if (res.speed > 100) chargeDamageSeen = res.contactDamage;
    }
    if (charger.aiPhase === "recover") sawRecover = true;
  }
  check("charger phases", sawWindup && sawDash && sawRecover);
  check("charger dash deals charge damage", chargeDamageSeen === chargerDef.chargeDamage);

  // Bloater: fuse then explode.
  const bloater = createEnemyState(2, "bloater", { x: 100, y: 100 }, 0);
  const bloaterDef = ENEMY_DEFS.bloater;
  let exploded = false;
  let sawFuse = false;
  for (let i = 0; i < 90; i += 1) {
    const res = stepEnemyAI(bloater, bloaterDef, {
      dt: 1 / 60,
      elapsed: i / 60,
      playerX: 130,
      playerY: 100,
      playerRadius: 9,
      frozen: false,
      speedMultiplier: 1,
      rng,
    });
    if (bloater.aiPhase === "fuse") sawFuse = true;
    if (res.explode) {
      exploded = true;
      break;
    }
  }
  check("bloater fuses and explodes", sawFuse && exploded);

  // Frozen enemies do not act or advance timers.
  const frozenCharger = createEnemyState(3, "charger", { x: 100, y: 100 }, 0);
  frozenCharger.aiPhase = "windup";
  frozenCharger.aiTimer = 0.4;
  const frozenRes = stepEnemyAI(frozenCharger, chargerDef, {
    dt: 0.2,
    elapsed: 0,
    playerX: 150,
    playerY: 100,
    playerRadius: 9,
    frozen: true,
    speedMultiplier: 0,
    rng,
  });
  check("frozen AI pauses", frozenRes.speed === 0 && frozenCharger.aiPhase === "windup" && approx(frozenCharger.aiTimer, 0.4));

  // Ranged enemy fires an orb when in range.
  const spitter = createEnemyState(4, "spitter", { x: 100, y: 100 }, 0);
  spitter.fireTimer = 0;
  const orb = stepEnemyAI(spitter, ENEMY_DEFS.spitter, {
    dt: 1 / 60,
    elapsed: 0,
    playerX: 180,
    playerY: 100,
    playerRadius: 9,
    frozen: false,
    speedMultiplier: 1,
    rng,
  });
  check("ranged enemy fires orb", orb.orb && orb.orbDirX > 0.99 && spitter.fireTimer > 0);
}

function createSeededRngForAI() {
  return createModeRng("story", { seed: "ai-test" }).rng;
}

section("room combat integration");

const baseRng = () => createModeRng("story", { seed: "room-test" }).rng;

function run(
  state: RoomCombatState,
  cfg: GameConfig,
  frames: number,
  attack = false,
  rng = baseRng(),
) {
  let s = state;
  const events = [];
  for (let i = 0; i < frames; i += 1) {
    const res = stepRoomCombat(
      s,
      createPatternState(cfg),
      { moveX: 0, moveY: 0, attack, rollDir: null },
      1 / 60,
      cfg,
      rng,
    );
    s = res.state;
    events.push(...res.events);
    if (s.status !== "playing") break;
  }
  return { state: s, events };
}

/** Open the current room so isolated combat checks never spawn inside props. */
function openRoom(state: RoomCombatState): RoomCombatState {
  const room =
    state.rooms.find((entry) => entry.id === state.currentRoomId) ??
    state.rooms[0];
  room.props = [];
  for (let i = 0; i < room.tiles.length; i += 1) {
    if (room.tiles[i] === TileType.PIT) room.tiles[i] = TileType.FLOOR;
  }
  return state;
}

function placeEnemy(state: RoomCombatState, kind: EnemyKind, dx: number, dy = 0, id = 1): EnemyState {
  const px = state.player.x;
  const py = state.player.y;
  const x = Math.max(24, Math.min(328, px + dx));
  const y = Math.max(40, Math.min(200, py + dy));
  const enemy = createEnemyState(id, kind, { x, y }, 0);
  state.enemies.push(enemy);
  return enemy;
}

{
  // Crit roll and knockback through the room simulation.
  const critCfg: GameConfig = {
    ...DEFAULT_CONFIG,
    player: { ...DEFAULT_CONFIG.player, critChance: 1, critMultiplier: 2, knockback: 120 },
  };
  let state = openRoom(createRoomCombatState(critCfg, "crit-seed", baseRng()));
  state.player.fireTimer = 0;
  const dir = state.player.x > 176 ? -1 : 1;
  const critEnemy = createEnemyState(1, "grunt", { x: Math.max(24, Math.min(328, state.player.x + dir * 45)), y: state.player.y }, 0);
  critEnemy.hp = 1000;
  critEnemy.maxHp = 1000;
  state.enemies.push(critEnemy);
  const critRun = run(state, critCfg, 40, true);
  const hit = critRun.events.find((e) => e.type === "enemy-hit");
  const hitEnemy = critRun.state.enemies.find((e) => e.id === 1);
  check("room hit rolls critical", !!hit && hit.type === "enemy-hit" && hit.critical === true && approx(hit.damage, DEFAULT_CONFIG.player.boltDamage * 2));
  check("room hit applies knockback", !!hitEnemy && hitEnemy.knockX * dir >= 0 && critRun.state.stats.shotsHit > 0);

  // No crit chance: plain damage matches the bolt config.
  const plainCfg: GameConfig = {
    ...DEFAULT_CONFIG,
    player: { ...DEFAULT_CONFIG.player, critChance: 0 },
  };
  state = openRoom(createRoomCombatState(plainCfg, "plain-seed", baseRng()));
  state.player.fireTimer = 0;
  const dir2 = state.player.x > 176 ? -1 : 1;
  const plainEnemy = createEnemyState(1, "grunt", { x: Math.max(24, Math.min(328, state.player.x + dir2 * 45)), y: state.player.y }, 0);
  plainEnemy.hp = 1000;
  plainEnemy.maxHp = 1000;
  state.enemies.push(plainEnemy);
  const plainRun = run(state, plainCfg, 40, true);
  const plainHit = plainRun.events.find((e) => e.type === "enemy-hit");
  check("room plain hit damage", !!plainHit && plainHit.type === "enemy-hit" && plainHit.damage === DEFAULT_CONFIG.player.boltDamage && !plainHit.critical);

  // Status damage-over-time ticks on an enemy.
  state = openRoom(createRoomCombatState(DEFAULT_CONFIG, "dot-seed", baseRng()));
  const dotEnemy = placeEnemy(state, "spitter", 180, 0);
  dotEnemy.statuses.push({ kind: "burn", remaining: 1, magnitude: 12 });
  const hpBefore = dotEnemy.hp;
  const dotRun = run(state, DEFAULT_CONFIG, 1, false);
  const dotAfter = dotRun.state.enemies.find((e) => e.id === 1);
  check("room enemy takes burn damage", !!dotAfter && dotAfter.hp < hpBefore && approx(dotAfter.hp, hpBefore - 12 / 60, 0.01));

  // Bloater blast hurts a nearby hero and removes the enemy.
  state = openRoom(createRoomCombatState(DEFAULT_CONFIG, "blast-seed", baseRng()));
  state.player.x = 176;
  state.player.y = 120;
  placeEnemy(state, "bloater", 40, 0);
  const blastRun = run(state, DEFAULT_CONFIG, 90, false);
  const blastHit = blastRun.events.find(
    (e): e is Extract<RoomCombatEvent, { type: "player-hit" }> =>
      e.type === "player-hit" && e.source === "blast",
  );
  check("bloater explosion damages player", !!blastHit && blastHit.damage === ENEMY_DEFS.bloater.blastDamage);
  check("bloater dies after blast", blastRun.state.enemies.length === 0 && blastRun.state.stats.enemiesDefeated >= 1);

  // Charger hurts the player on its dash.
  state = openRoom(createRoomCombatState(DEFAULT_CONFIG, "charge-seed", baseRng()));
  state.player.x = 176;
  state.player.y = 120;
  state.player.hp = 100;
  placeEnemy(state, "charger", 32, 0);
  const chargeRun = run(state, DEFAULT_CONFIG, 120, false);
  check("charger damages player", chargeRun.events.some((e) => e.type === "player-hit" && e.source === "contact"));

  // Holding attack while moving keeps firing (continuous-fire smoke test).
  state = openRoom(createRoomCombatState(DEFAULT_CONFIG, "hold-seed", baseRng()));
  state.player.hp = 100000;
  state.player.maxHp = 100000;
  state.player.fireTimer = 0;
  const target = placeEnemy(state, "grunt", 45, 0);
  target.hp = 100000;
  target.maxHp = 100000;
  let shots = state.stats.shotsFired;
  let s = state;
  let moved = 0;
  const rng = baseRng();
  for (let i = 0; i < 120; i += 1) {
    const beforeX = s.player.x;
    const res = stepRoomCombat(
      s,
      createPatternState(DEFAULT_CONFIG),
      { moveX: 1, moveY: 0, attack: true, rollDir: null },
      1 / 60,
      DEFAULT_CONFIG,
      rng,
    );
    s = res.state;
    moved += Math.abs(s.player.x - beforeX);
  }
  // 2 seconds of holding attack at the configured interval: shots at t=0,
  // 0.35, 0.70, ... so the count matches floor(duration / interval).
  const minShots = Math.floor(2 / DEFAULT_CONFIG.player.fireInterval);
  check("continuous fire while moving", s.stats.shotsFired - shots >= minShots, `shots=${s.stats.shotsFired - shots}`);
  check("fire rate respects weapon interval", s.stats.shotsFired - shots <= minShots + 1, `shots=${s.stats.shotsFired - shots}`);
  check("movement continues while firing", moved > 20);
  shots = s.stats.shotsFired;
  const stopped = run(s, DEFAULT_CONFIG, 30, false, rng);
  check("release stops firing", stopped.state.stats.shotsFired === shots);
}

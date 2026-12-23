import { resolveDamage } from "../src/game/combat";
import { DEFAULT_CONFIG, type GameConfig } from "../src/game/config";
import { ENEMY_DEFS, WAVE_PLANS } from "../src/game/enemies";
import {
  advanceBullet,
  bulletHitsCircle,
  bulletHitsPointRect,
  bulletOutsideRoom,
  bulletOverlapsRect,
  createEnemyOrb,
  createPlayerBolt,
} from "../src/game/projectiles";
import { instantiateWave, planRoomWave } from "../src/game/roomWaves";
import { generateRoom } from "../src/game/roomGenerator";
import { createSeededRng } from "../src/game/rng";
import { fireCooldown, weaponFromConfig } from "../src/game/weapons";
import { approx, check, section } from "./harness";

section("amendment: weapons and projectiles");

{
  const weapon = weaponFromConfig(DEFAULT_CONFIG);
  check(
    "weapon derives Milestone 1 stats from config",
    weapon.damage === 10 &&
      approx(weapon.fireInterval, 0.35) &&
      weapon.projectileSpeed === 320 &&
      approx(weapon.projectileRadius, DEFAULT_CONFIG.player.boltRadius) &&
      weapon.range === 350 &&
      approx(weapon.projectileTtl, 1.5) &&
      weapon.penetration === 0 &&
      approx(weapon.critChance, 0) &&
      weapon.projectileSize === 8,
  );
  check(
    "weapon carries crit and knockback config",
    approx(weapon.critChance, DEFAULT_CONFIG.player.critChance) &&
      approx(weapon.critMultiplier, 1.6) &&
      weapon.knockback === DEFAULT_CONFIG.player.knockback,
  );
  check("fire cooldown floor", fireCooldown({ ...weapon, fireInterval: 0 }) === 0.04);

  const custom: GameConfig = {
    ...DEFAULT_CONFIG,
    player: {
      ...DEFAULT_CONFIG.player,
      boltDamage: 17,
      boltSpeed: 410,
      fireInterval: 0.2,
      boltRange: 280,
    },
  };
  const tuned = weaponFromConfig(custom);
  check(
    "weapon follows config overrides",
    tuned.damage === 17 &&
      tuned.projectileSpeed === 410 &&
      approx(tuned.fireInterval, 0.2) &&
      tuned.range === 280 &&
      approx(fireCooldown(tuned), 0.2),
  );

  const origin = { x: 100, y: 100, radius: 9 };
  let draws = 0;
  const rng = () => {
    draws += 1;
    return 0.42;
  };
  const bolt = createPlayerBolt(weapon, 7, origin, 3, 4, rng);
  check(
    "player bolt spawns at muzzle with normalized velocity",
    bolt.id === 7 &&
      bolt.owner === "player" &&
      bolt.kind === "bolt" &&
      approx(bolt.x, 100 + (3 / 5) * 11) &&
      approx(bolt.y, 100 + (4 / 5) * 11) &&
      approx(bolt.vx, (3 / 5) * 320) &&
      approx(bolt.vy, (4 / 5) * 320) &&
      bolt.damage === 10 &&
      approx(bolt.ttl, 1.5) &&
      bolt.penetration === 0 &&
      bolt.age === 0 &&
      approx(bolt.seed, 0.42) &&
      draws === 1,
  );

  const orb = createEnemyOrb(
    ENEMY_DEFS.spitter,
    9,
    { x: 50, y: 60, radius: 8 },
    1,
    0,
    () => 0.7,
  );
  check(
    "enemy orb uses enemy definition",
    orb.id === 9 &&
      orb.owner === "enemy" &&
      orb.kind === "orb" &&
      approx(orb.x, 60) &&
      approx(orb.y, 60) &&
      approx(orb.vx, ENEMY_DEFS.spitter.bulletSpeed) &&
      orb.damage === ENEMY_DEFS.spitter.bulletDamage &&
      approx(orb.ttl, ENEMY_DEFS.spitter.bulletTtl) &&
      approx(orb.seed, 0.7),
  );

  const moved = advanceBullet(bolt, 0.5);
  check(
    "advance bullet moves and ages copy",
    moved !== bolt &&
      approx(moved.x, bolt.x + bolt.vx * 0.5) &&
      approx(moved.y, bolt.y + bolt.vy * 0.5) &&
      approx(moved.ttl, bolt.ttl - 0.5) &&
      approx(moved.age, 0.5) &&
      bolt.age === 0,
  );

  check(
    "outside room bounds",
    !bulletOutsideRoom(moved, 352, 224) &&
      bulletOutsideRoom({ ...moved, x: 400 }, 352, 224) &&
      bulletOutsideRoom({ ...moved, y: -30 }, 352, 224),
  );
  const rects = [{ x: 10, y: 10, width: 20, height: 20 }];
  check(
    "bullet point rect test",
    bulletHitsPointRect({ ...moved, x: 15, y: 15 }, rects) &&
      !bulletHitsPointRect({ ...moved, x: 5, y: 15 }, rects),
  );
  check(
    "bullet circle and rect overlap tests",
    bulletHitsCircle({ ...moved, x: 20, y: 15, radius: 3 }, 24, 15, 2) &&
      !bulletHitsCircle({ ...moved, x: 20, y: 15, radius: 3 }, 30, 15, 2) &&
      bulletOverlapsRect({ ...moved, x: 8, y: 15, radius: 3 }, rects[0]) &&
      !bulletOverlapsRect({ ...moved, x: 2, y: 15, radius: 3 }, rects[0]),
  );

  // Shared damage path still works through the damage module.
  const hit = resolveDamage({ base: bolt.damage, critChance: 0, rng: () => 0 });
  check("projectile damage feeds centralized damage", hit.amount === 10);
}

section("amendment: pure room wave planning");

{
  const open = generateRoom({ seed: "wave-open", template: "open-arena" });
  const low = planRoomWave(open, "wave-seed", () => 0);
  const high = planRoomWave(open, "wave-seed", () => 0.999999);
  check(
    "wave planner uses injected rng",
    JSON.stringify(low.spawns.map((s) => s.kind)) ===
      JSON.stringify([...WAVE_PLANS[0]]) &&
      JSON.stringify(high.spawns.map((s) => s.kind)) ===
      JSON.stringify([...WAVE_PLANS[WAVE_PLANS.length - 1]]) &&
      low.count === low.spawns.length &&
      !low.boss,
  );
  check(
    "wave spawn delays and points follow room data",
    low.spawns.every((spawn, i) => {
      const point = open.spawnPoints[i % open.spawnPoints.length];
      return (
        approx(spawn.delay, i * 0.24) &&
        spawn.x === point.x &&
        spawn.y === point.y
      );
    }),
  );

  const built = instantiateWave(low, 10);
  check(
    "wave instantiation uses sequential ids",
    built.enemies.length === low.spawns.length &&
      built.nextEnemyId === 10 + low.spawns.length &&
      built.enemies.every(
        (enemy, i) =>
          enemy.id === 10 + i &&
          enemy.kind === low.spawns[i].kind &&
          approx(enemy.spawnDelay, low.spawns[i].delay),
      ),
  );

  const bossRoom = generateRoom({
    seed: "wave-boss",
    template: "open-arena",
    role: "boss",
  });
  const bossPlan = planRoomWave(bossRoom, "wave-seed", () => 0);
  const bossAt = bossRoom.bossSpawn ?? bossRoom.playerStart;
  check(
    "boss wave places Warden and two escorts",
    bossPlan.boss &&
      !!bossPlan.bossSpawn &&
      bossPlan.bossSpawn.x === bossAt.x &&
      bossPlan.bossSpawn.y === bossAt.y &&
      bossPlan.spawns.length === 2 &&
      bossPlan.spawns.every((s) => s.kind === "grunt") &&
      approx(bossPlan.spawns[0].delay, 0.3) &&
      approx(bossPlan.spawns[1].delay, 0.6) &&
      bossPlan.count === 3,
  );

  const noSpawns = { ...open, spawnPoints: [] };
  const empty = planRoomWave(noSpawns, "wave-seed", createSeededRng("empty"));
  check(
    "empty spawn points give empty plan",
    empty.spawns.length === 0 && empty.count === 0 && !empty.boss,
  );
}

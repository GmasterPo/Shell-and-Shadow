import {
  createEnemyState,
  wavePlanFor,
  type EnemyKind,
  type EnemyState,
} from "./enemies";
import type { Rng } from "./rng";
import type { Room } from "./roomGenerator";

/**
 * Pure room wave planning. No DOM, Pixi or simulation state imports.
 *
 * The plan is drawn from the injected RNG (seeded for practice/Weekly runs,
 * Math.random for Story/Endless). `roomSim.ts` applies the plan to state and
 * emits the wave event. Boss rooms add the Warden position plus two escorts.
 */

export type WaveSpawn = {
  kind: EnemyKind;
  x: number;
  y: number;
  delay: number;
};

export type RoomWavePlan = {
  boss: boolean;
  bossSpawn: { x: number; y: number } | null;
  spawns: WaveSpawn[];
  count: number;
};

export function planRoomWave(
  room: Room,
  seed: string,
  rng: Rng,
): RoomWavePlan {
  const points = room.spawnPoints;
  if (points.length === 0) {
    return { boss: false, bossSpawn: null, spawns: [], count: 0 };
  }

  if (room.role === "boss") {
    const spawn = room.bossSpawn ?? room.playerStart;
    const spawns: WaveSpawn[] = [];
    const escorts = Math.min(2, points.length);
    for (let i = 0; i < escorts; i += 1) {
      spawns.push({
        kind: "grunt",
        x: points[i].x,
        y: points[i].y,
        delay: 0.3 + i * 0.3,
      });
    }
    return {
      boss: true,
      bossSpawn: { x: spawn.x, y: spawn.y },
      spawns,
      count: spawns.length + 1,
    };
  }

  const kinds = wavePlanFor(seed, room.id, rng);
  const spawns: WaveSpawn[] = [];
  for (let i = 0; i < kinds.length; i += 1) {
    const point = points[i % points.length];
    spawns.push({
      kind: kinds[i],
      x: point.x,
      y: point.y,
      delay: i * 0.24,
    });
  }
  return { boss: false, bossSpawn: null, spawns, count: spawns.length };
}

/** Build EnemyState objects for a plan, using sequential ids from `nextId`. */
export function instantiateWave(
  plan: RoomWavePlan,
  nextId: number,
): { enemies: EnemyState[]; nextEnemyId: number } {
  const enemies: EnemyState[] = [];
  let id = nextId;
  for (let i = 0; i < plan.spawns.length; i += 1) {
    const spawn = plan.spawns[i];
    enemies.push(
      createEnemyState(id, spawn.kind, { x: spawn.x, y: spawn.y }, spawn.delay),
    );
    id += 1;
  }
  return { enemies, nextEnemyId: id };
}

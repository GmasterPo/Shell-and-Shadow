import { buildMovementSolids, type Rect, type Room } from "./roomGenerator";
import { currentRoom } from "./roomSim";
import type { RoomCombatState } from "./roomSim";
import type { PatternState } from "./turretPatterns";
import type { CombatTelemetry } from "./combatTelemetry";
import { snapshotCombatTelemetry } from "./combatTelemetry";
import { TargetingSystem } from "./targeting";
import { weaponFromConfig } from "./weapons";
import type { GameConfig } from "./config";

/**
 * Developer debug snapshot and gating. Pure data builder: GameCanvas can
 * show it, tests can assert it. Debug is only enabled outside production
 * builds and only with ?debug=1, so normal gameplay has no debug interface.
 */

export type DebugSnapshot = {
  fps: number;
  activeEnemies: number;
  activeProjectiles: number;
  room: {
    id: string;
    template: string;
    role: string;
    locked: boolean;
    enemiesRemaining: number;
  };
  player: { x: number; y: number; hp: number; maxHp: number };
  collisionRects: Rect[];
  aiStates: Array<{ id: number; kind: string; state: string }>;
  targeting: { targetId: number | null; kind: string | null; range: number };
  combatStats: RoomCombatState["stats"];
  telemetry: ReturnType<typeof snapshotCombatTelemetry>;
};

export function isDebugEnabled(search: string, production: boolean): boolean {
  if (production) return false;
  try {
    return new URLSearchParams(search).get("debug") === "1";
  } catch {
    return false;
  }
}

function roomCollisionRects(state: RoomCombatState, room: Room): Rect[] {
  const rects: Rect[] = [...buildMovementSolids(room)];
  for (const prop of room.props) {
    if (prop.solid && prop.state !== "destroyed") rects.push(prop.collision);
  }
  for (const door of room.doors) {
    if (door.locked) rects.push(door.block);
  }
  return rects;
}

export function buildDebugSnapshot(params: {
  state: RoomCombatState;
  pattern?: PatternState;
  config: GameConfig;
  fps: number;
  telemetry?: CombatTelemetry;
}): DebugSnapshot {
  const { state, config, fps, telemetry } = params;
  const room = currentRoom(state);
  const weapon = weaponFromConfig(config);
  const bossActive =
    state.bossRoomId === room.id && state.boss.hp > 0
      ? {
          id: -1,
          kind: "warden",
          x: state.boss.x,
          y: state.boss.y,
          radius: state.boss.radius,
          hp: state.boss.hp,
        }
      : null;
  const target = TargetingSystem.findClosestValidTarget(
    state.player,
    state.enemies,
    weapon.range,
    bossActive,
  );
  const telemetrySnapshot = telemetry
    ? snapshotCombatTelemetry(telemetry)
    : snapshotCombatTelemetry({
        damageDealt: state.stats.damageDealt,
        damageReceived: state.stats.damageTaken,
        shotsFired: state.stats.shotsFired,
        shotsHit: state.stats.shotsHit,
        enemiesDefeated: state.stats.enemiesDefeated,
        damageByWeapon: {},
        roomEnteredAt: {},
        roomClearTimes: [],
        dodgeUsage: state.stats.dodges,
        playerDeaths: state.status === "defeat" ? 1 : 0,
        propsDestroyed: state.stats.barrelsBroken,
        roomsCleared: state.stats.roomsCleared,
        lootEvents: 0,
      });
  return {
    fps: Math.round(fps * 10) / 10,
    activeEnemies: state.enemies.filter((enemy) => enemy.hp > 0).length,
    activeProjectiles: state.bullets.length,
    room: {
      id: room.id,
      template: room.template,
      role: room.role,
      locked: room.doors.some((door) => door.locked),
      enemiesRemaining: state.enemies.filter((enemy) => enemy.hp > 0).length,
    },
    player: {
      x: Math.round(state.player.x * 10) / 10,
      y: Math.round(state.player.y * 10) / 10,
      hp: state.player.hp,
      maxHp: state.player.maxHp,
    },
    collisionRects: roomCollisionRects(state, room),
    aiStates: state.enemies.map((enemy) => ({
      id: enemy.id,
      kind: enemy.kind,
      state: enemy.aiState,
    })),
    targeting: {
      targetId: target ? target.id : null,
      kind: target ? target.kind : null,
      range: weapon.range,
    },
    combatStats: { ...state.stats },
    telemetry: telemetrySnapshot,
  };
}

import type { RoomCombatEvent, RoomCombatStats } from "./roomSim";
import { DEFAULT_WEAPON_ID } from "./weapons";

/**
 * Lightweight local combat telemetry. Pure data, no network or analytics.
 * GameCanvas and debug tools can read it; nothing is transmitted.
 */
export type CombatTelemetry = {
  damageDealt: number;
  damageReceived: number;
  shotsFired: number;
  shotsHit: number;
  enemiesDefeated: number;
  damageByWeapon: Record<string, number>;
  roomEnteredAt: Record<string, number>;
  roomClearTimes: Array<{ roomId: string; seconds: number }>;
  dodgeUsage: number;
  playerDeaths: number;
  propsDestroyed: number;
  roomsCleared: number;
  lootEvents: number;
};

export type CombatTelemetrySnapshot = {
  damageDealt: number;
  damageReceived: number;
  shotsFired: number;
  shotsHit: number;
  accuracy: number;
  enemiesDefeated: number;
  damageByWeapon: Record<string, number>;
  averageRoomClearTime: number;
  dodgeUsage: number;
  playerDeaths: number;
  propsDestroyed: number;
  roomsCleared: number;
  lootEvents: number;
};

export function createCombatTelemetry(): CombatTelemetry {
  return {
    damageDealt: 0,
    damageReceived: 0,
    shotsFired: 0,
    shotsHit: 0,
    enemiesDefeated: 0,
    damageByWeapon: {},
    roomEnteredAt: {},
    roomClearTimes: [],
    dodgeUsage: 0,
    playerDeaths: 0,
    propsDestroyed: 0,
    roomsCleared: 0,
    lootEvents: 0,
  };
}

/** Copy counters from the authoritative simulation stats (shots, accuracy). */
export function syncTelemetryStats(
  telemetry: CombatTelemetry,
  stats: Pick<RoomCombatStats, "shotsFired" | "shotsHit">,
): void {
  telemetry.shotsFired = stats.shotsFired;
  telemetry.shotsHit = stats.shotsHit;
}

export function recordCombatTelemetry(
  telemetry: CombatTelemetry,
  event: RoomCombatEvent,
  elapsed: number,
  weaponId: string = DEFAULT_WEAPON_ID,
): void {
  switch (event.type) {
    case "enemy-hit": {
      telemetry.damageDealt += event.damage;
      telemetry.damageByWeapon[weaponId] =
        (telemetry.damageByWeapon[weaponId] ?? 0) + event.damage;
      break;
    }
    case "boss-hit": {
      telemetry.damageDealt += event.damage;
      telemetry.damageByWeapon[weaponId] =
        (telemetry.damageByWeapon[weaponId] ?? 0) + event.damage;
      break;
    }
    case "player-hit": {
      telemetry.damageReceived += event.damage;
      break;
    }
    case "enemy-killed": {
      telemetry.enemiesDefeated += 1;
      break;
    }
    case "prop-destroyed": {
      telemetry.propsDestroyed += 1;
      break;
    }
    case "dodge": {
      telemetry.dodgeUsage += 1;
      break;
    }
    case "defeat": {
      telemetry.playerDeaths += 1;
      break;
    }
    case "room-entered": {
      telemetry.roomEnteredAt[event.roomId] = elapsed;
      break;
    }
    case "room-cleared": {
      const started = telemetry.roomEnteredAt[event.roomId] ?? 0;
      telemetry.roomClearTimes.push({
        roomId: event.roomId,
        seconds: Math.max(0, elapsed - started),
      });
      telemetry.roomsCleared += 1;
      break;
    }
    case "loot-drop": {
      telemetry.lootEvents += 1;
      break;
    }
    default:
      break;
  }
}

export function snapshotCombatTelemetry(
  telemetry: CombatTelemetry,
): CombatTelemetrySnapshot {
  const clears = telemetry.roomClearTimes;
  const totalClear = clears.reduce((sum, entry) => sum + entry.seconds, 0);
  return {
    damageDealt: telemetry.damageDealt,
    damageReceived: telemetry.damageReceived,
    shotsFired: telemetry.shotsFired,
    shotsHit: telemetry.shotsHit,
    accuracy:
      telemetry.shotsFired > 0 ? telemetry.shotsHit / telemetry.shotsFired : 0,
    enemiesDefeated: telemetry.enemiesDefeated,
    damageByWeapon: { ...telemetry.damageByWeapon },
    averageRoomClearTime: clears.length > 0 ? totalClear / clears.length : 0,
    dodgeUsage: telemetry.dodgeUsage,
    playerDeaths: telemetry.playerDeaths,
    propsDestroyed: telemetry.propsDestroyed,
    roomsCleared: telemetry.roomsCleared,
    lootEvents: telemetry.lootEvents,
  };
}

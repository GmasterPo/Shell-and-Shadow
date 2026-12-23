import type { Room } from "./roomGenerator";

/**
 * RoomManager: pure room lifecycle states used alongside roomSim's combat
 * step. roomSim owns movement, waves and doors; this module gives a single
 * readable state for HUD, debug tools and future reward/difficulty systems.
 */

export type RoomState =
  | "inactive"
  | "entering"
  | "active"
  | "locked"
  | "clearing"
  | "cleared";

export type RoomStateInput = {
  room: Room;
  currentRoomId: string;
  enemiesAlive: number;
  bossActive: boolean;
  /** True during the short entry pause right after a transition. */
  entering?: boolean;
  /** True while the clear check has not finished yet. */
  clearing?: boolean;
};

export function deriveRoomState(input: RoomStateInput): RoomState {
  const { room, currentRoomId, enemiesAlive, bossActive } = input;
  if (room.id !== currentRoomId) return "inactive";
  if (room.cleared) return "cleared";
  if (input.entering) return "entering";
  if (enemiesAlive > 0 || bossActive) return "locked";
  if (input.clearing) return "clearing";
  return "active";
}

export const RoomManager = {
  derive: deriveRoomState,
  canExit(state: RoomState): boolean {
    return state === "cleared";
  },
  isCombatActive(state: RoomState): boolean {
    return state === "locked" || state === "clearing";
  },
  doorsLocked(state: RoomState): boolean {
    return state === "entering" || state === "locked" || state === "clearing";
  },
} as const;

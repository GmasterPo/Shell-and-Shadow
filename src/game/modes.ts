/**
 * Game modes. Pure data shared by RNG, loot, progression and services.
 *
 * - story: the four-room run against the Warden. Plain Math.random().
 * - endless: climb procedural floors until the hero falls. Plain Math.random().
 * - tower: Weekly Tower Climb. One seeded Mulberry32 stream from the weekly
 *   seed, the same for every player.
 */

export type GameMode = "story" | "endless" | "tower";

export const GAME_MODES: GameMode[] = ["story", "endless", "tower"];

export type ModeInfo = {
  label: string;
  shortLabel: string;
  blurb: string;
  startLabel: string;
  usesWeeklySeed: boolean;
  ranked: boolean;
};

export const MODE_INFO: Record<GameMode, ModeInfo> = {
  story: {
    label: "Story",
    shortLabel: "Story",
    blurb: "Four chambers. End the Warden.",
    startLabel: "Enter the chambers",
    usesWeeklySeed: false,
    ranked: false,
  },
  endless: {
    label: "Endless",
    shortLabel: "Endless",
    blurb: "Floor after floor until you fall.",
    startLabel: "Begin the endless climb",
    usesWeeklySeed: false,
    ranked: false,
  },
  tower: {
    label: "Weekly Tower Climb",
    shortLabel: "Tower",
    blurb: "One seed for every player. Ranked.",
    startLabel: "Climb the weekly tower",
    usesWeeklySeed: true,
    ranked: true,
  },
};

export function isGameMode(value: unknown): value is GameMode {
  return value === "story" || value === "endless" || value === "tower";
}

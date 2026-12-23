import { hashSeed } from "./rng";

/**
 * Pure helpers for the Weekly Tower Climb: UTC ISO week keys, fallback seeds
 * for offline play, and the per-floor validation log the leaderboard RPC
 * checks on the server. No DOM, Supabase or renderer imports.
 *
 * Keep this file and supabase/schema.sql in sync:
 * weeklyStageChecksum() must match public.weekly_stage_checksum().
 */

export const DEFAULT_WEEKLY_FLOOR_COUNT = 8;
/** A cleared tower floor takes at least this long (plausibility floor). */
export const WEEKLY_MIN_STAGE_MS = 4000;
/** Hard cap for one weekly run: 6 hours. */
export const WEEKLY_MAX_RUN_MS = 6 * 60 * 60 * 1000;

export type WeeklyStageEntry = {
  floor: number;
  elapsedMs: number;
  checksum: string;
};

export type WeeklyRunLog = WeeklyStageEntry[];

export type WeeklyValidation = {
  mode: "tower";
  seed: string;
  floors: WeeklyStageEntry[];
};

/** UTC ISO week key such as "2026-W52". */
export function isoWeekKey(date: Date = new Date()): string {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Monday 00:00 UTC to next Monday 00:00 UTC for the week of `date`. */
export function isoWeekRange(date: Date = new Date()): {
  weekKey: string;
  startsAt: string;
  endsAt: string;
} {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const dayNum = d.getUTCDay() || 7;
  const monday = new Date(d.getTime() - (dayNum - 1) * 86400000);
  const nextMonday = new Date(monday.getTime() + 7 * 86400000);
  return {
    weekKey: isoWeekKey(date),
    startsAt: monday.toISOString(),
    endsAt: nextMonday.toISOString(),
  };
}

/**
 * Offline fallback seed. It is deterministic per week so offline players can
 * play the same climb, but only the seed stored in weekly_challenges counts
 * for the leaderboard.
 */
export function weeklyFallbackSeed(weekKey: string): string {
  return `offline-${hashSeed(`tower-week:${weekKey}`).toString(16)}`;
}

/** FNV-1a 32-bit checksum as 8 hex chars. Mirrored in SQL. */
export function weeklyStageChecksum(
  seed: string,
  floor: number,
  elapsedMs: number,
): string {
  const text = `${seed}:${Math.floor(floor)}:${Math.round(elapsedMs)}`;
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Append one cleared floor to the run log. Returns a new array. */
export function appendWeeklyStage(
  log: WeeklyRunLog,
  seed: string,
  floor: number,
  elapsedMs: number,
): WeeklyRunLog {
  const ms = Math.max(0, Math.round(elapsedMs));
  const entry: WeeklyStageEntry = {
    floor: Math.floor(floor),
    elapsedMs: ms,
    checksum: weeklyStageChecksum(seed, floor, ms),
  };
  return [...log, entry];
}

/** Validation payload sent to the submit_weekly_score RPC. */
export function buildWeeklyValidation(
  seed: string,
  log: WeeklyRunLog,
): WeeklyValidation {
  return {
    mode: "tower",
    seed,
    floors: log.map((entry) => ({ ...entry })),
  };
}

export type LocalWeeklyCheck = {
  weekKey: string;
  seed: string;
  floorReached: number;
  durationMs: number;
  floorCount: number;
  minStageMs?: number;
};

/**
 * Client-side mirror of the server rules. Used as a preflight and in tests;
 * the server RPC repeats every check and is the source of truth.
 */
export function validateWeeklyRunLocally(
  check: LocalWeeklyCheck,
  log: WeeklyRunLog,
): { ok: true } | { ok: false; reason: string } {
  const floor = Math.floor(check.floorReached);
  const duration = Math.round(check.durationMs);
  const minStage = check.minStageMs ?? WEEKLY_MIN_STAGE_MS;
  if (!Number.isFinite(floor) || floor < 0 || floor > check.floorCount) {
    return { ok: false, reason: "floor_out_of_range" };
  }
  if (!Number.isFinite(duration) || duration < 0 || duration > WEEKLY_MAX_RUN_MS) {
    return { ok: false, reason: "duration_out_of_range" };
  }
  if (log.length !== floor) {
    return { ok: false, reason: "floor_log_mismatch" };
  }
  let previous = 0;
  for (let i = 0; i < log.length; i += 1) {
    const entry = log[i];
    if (entry.floor !== i + 1) return { ok: false, reason: "floor_sequence" };
    if (!Number.isFinite(entry.elapsedMs)) {
      return { ok: false, reason: "bad_elapsed" };
    }
    if (entry.elapsedMs - previous < minStage) {
      return { ok: false, reason: "floor_too_fast" };
    }
    if (entry.elapsedMs > duration) {
      return { ok: false, reason: "elapsed_after_duration" };
    }
    if (
      entry.checksum !==
      weeklyStageChecksum(check.seed, entry.floor, entry.elapsedMs)
    ) {
      return { ok: false, reason: "bad_checksum" };
    }
    previous = entry.elapsedMs;
  }
  if (floor * minStage > duration) {
    return { ok: false, reason: "duration_too_short" };
  }
  return { ok: true };
}

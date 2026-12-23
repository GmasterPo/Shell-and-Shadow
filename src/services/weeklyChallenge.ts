import {
  DEFAULT_WEEKLY_ARTIFACT_POOL,
  DEFAULT_WEEKLY_ITEM_POOL,
} from "@/game/items";
import {
  DEFAULT_WEEKLY_FLOOR_COUNT,
  WEEKLY_MIN_STAGE_MS,
  isoWeekKey,
  isoWeekRange,
  weeklyFallbackSeed,
} from "@/game/weekly";
import { supabase } from "./supabaseClient";

/**
 * Active Weekly Tower Climb challenge.
 *
 * The seed and item pool live in public.weekly_challenges and are read from
 * the get_weekly_challenge RPC (which creates the current week's row when it
 * is missing). The last challenge is cached in localStorage so Android
 * devices can start the same climb offline. A deterministic offline fallback
 * keeps the mode playable, but only the seed stored in the table is accepted
 * by the leaderboard RPC.
 */

export type WeeklyChallengeSource = "remote" | "cache" | "fallback";

export type WeeklyChallenge = {
  weekKey: string;
  seed: string;
  itemPool: string[];
  artifactPool: string[];
  floorCount: number;
  minStageMs: number;
  startsAt: string;
  endsAt: string;
  source: WeeklyChallengeSource;
  fetchedAt: number;
};

const CACHE_KEY = "shell-and-shadow:weekly-challenge:v1";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function toStringArray(value: unknown): string[] {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((entry): entry is string => typeof entry === "string");
}

function parseWeeklyRow(
  raw: unknown,
  source: WeeklyChallengeSource,
  fetchedAt: number,
): WeeklyChallenge | null {
  const row = asRecord(raw);
  if (!row) return null;
  const weekKey = row.week_key ?? row.weekKey;
  const seed = row.seed;
  if (typeof weekKey !== "string" || weekKey.length === 0) return null;
  if (typeof seed !== "string" || seed.length === 0) return null;

  const pool = toStringArray(row.item_pool ?? row.itemPool);
  const artifacts = toStringArray(row.artifact_pool ?? row.artifactPool);
  const floorCountRaw = Number(row.floor_count ?? row.floorCount);
  const minStageRaw = Number(row.min_stage_ms ?? row.minStageMs);
  const range = isoWeekRange(new Date(fetchedAt));

  return {
    weekKey,
    seed,
    itemPool: pool.length > 0 ? pool : [...DEFAULT_WEEKLY_ITEM_POOL],
    artifactPool:
      artifacts.length > 0 ? artifacts : [...DEFAULT_WEEKLY_ARTIFACT_POOL],
    floorCount:
      Number.isFinite(floorCountRaw) && floorCountRaw >= 1
        ? Math.min(50, Math.floor(floorCountRaw))
        : DEFAULT_WEEKLY_FLOOR_COUNT,
    minStageMs:
      Number.isFinite(minStageRaw) && minStageRaw >= 0
        ? Math.floor(minStageRaw)
        : WEEKLY_MIN_STAGE_MS,
    startsAt:
      typeof row.starts_at === "string"
        ? row.starts_at
        : typeof row.startsAt === "string"
          ? row.startsAt
          : range.startsAt,
    endsAt:
      typeof row.ends_at === "string"
        ? row.ends_at
        : typeof row.endsAt === "string"
          ? row.endsAt
          : range.endsAt,
    source,
    fetchedAt,
  };
}

/** Deterministic offline challenge for the current week. */
export function localWeeklyChallenge(now: Date = new Date()): WeeklyChallenge {
  const range = isoWeekRange(now);
  return {
    weekKey: range.weekKey,
    seed: weeklyFallbackSeed(range.weekKey),
    itemPool: [...DEFAULT_WEEKLY_ITEM_POOL],
    artifactPool: [...DEFAULT_WEEKLY_ARTIFACT_POOL],
    floorCount: DEFAULT_WEEKLY_FLOOR_COUNT,
    minStageMs: WEEKLY_MIN_STAGE_MS,
    startsAt: range.startsAt,
    endsAt: range.endsAt,
    source: "fallback",
    fetchedAt: now.getTime(),
  };
}

function readCacheRaw(): Record<string, unknown> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCache(challenge: WeeklyChallenge): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(challenge));
  } catch {
    // Ignore quota and private-mode failures.
  }
}

/** Cached challenge for the current week, or null when absent/stale. */
export function getCachedWeeklyChallenge(
  now: Date = new Date(),
): WeeklyChallenge | null {
  const raw = readCacheRaw();
  if (!raw) return null;
  const parsed = parseWeeklyRow(raw, "cache", now.getTime());
  if (!parsed) return null;
  if (parsed.weekKey !== isoWeekKey(now)) return null;
  return parsed;
}

/** Read the live weekly challenge, falling back to cache, then local seed. */
export async function fetchWeeklyChallenge(
  now: Date = new Date(),
): Promise<WeeklyChallenge> {
  const fallback = getCachedWeeklyChallenge(now) ?? localWeeklyChallenge(now);
  if (!supabase) return fallback;

  try {
    const { data, error } = await supabase.rpc("get_weekly_challenge");
    if (!error && data) {
      const raw = Array.isArray(data) ? data[0] : data;
      const parsed = parseWeeklyRow(raw, "remote", now.getTime());
      if (parsed && parsed.weekKey === isoWeekKey(now)) {
        writeCache(parsed);
        return parsed;
      }
    }
  } catch {
    // Fall through to the table read.
  }

  try {
    const range = isoWeekRange(now);
    const { data, error } = await supabase
      .from("weekly_challenges")
      .select(
        "week_key, seed, item_pool, artifact_pool, floor_count, min_stage_ms, starts_at, ends_at",
      )
      .eq("week_key", range.weekKey)
      .eq("active", true)
      .maybeSingle();
    if (!error && data) {
      const parsed = parseWeeklyRow(data, "remote", now.getTime());
      if (parsed) {
        writeCache(parsed);
        return parsed;
      }
    }
  } catch {
    // Offline or backend not ready: use cache or fallback.
  }

  return fallback;
}

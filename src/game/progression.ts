import type { GameConfig } from "./config";
import {
  getArtifact,
  getItem,
  sortArtifactIds,
  sortItemIds,
  STARTER_ITEMS,
} from "./items";
import type { GameMode } from "./modes";

/**
 * Player progression: pure data and pure functions. No DOM, Supabase or
 * renderer imports, so the same rules run in the game loop, the save service
 * and node-based checks.
 *
 * The save keeps shared unlocks (weapons/equipment and artifacts) apart from
 * mode-specific meta. Story, Tower and Endless meta never mix, and
 * getModeBonuses() only reads the meta of the active mode. Tower Climb gets
 * no stat bonuses at all, so the ranked climb stays fair.
 */

export const PLAYER_SAVE_SCHEMA_VERSION = 2;

export type StoryUpgradeId = "vitality" | "edge" | "swift";
export type EndlessPerkId = "vigor" | "fury" | "haste";
export type UpgradeId = StoryUpgradeId | EndlessPerkId;

export type UpgradeDef = {
  id: UpgradeId;
  mode: "story" | "endless";
  label: string;
  blurb: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
};

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  vitality: {
    id: "vitality",
    mode: "story",
    label: "Vitality",
    blurb: "+8 max HP",
    maxLevel: 10,
    baseCost: 20,
    costStep: 15,
  },
  edge: {
    id: "edge",
    mode: "story",
    label: "Edge",
    blurb: "+4% bolt damage",
    maxLevel: 10,
    baseCost: 25,
    costStep: 20,
  },
  swift: {
    id: "swift",
    mode: "story",
    label: "Swift",
    blurb: "+3% move speed",
    maxLevel: 8,
    baseCost: 20,
    costStep: 15,
  },
  vigor: {
    id: "vigor",
    mode: "endless",
    label: "Vigor",
    blurb: "+8 max HP",
    maxLevel: 10,
    baseCost: 20,
    costStep: 15,
  },
  fury: {
    id: "fury",
    mode: "endless",
    label: "Fury",
    blurb: "+5% bolt damage",
    maxLevel: 10,
    baseCost: 25,
    costStep: 20,
  },
  haste: {
    id: "haste",
    mode: "endless",
    label: "Haste",
    blurb: "+3% move speed",
    maxLevel: 8,
    baseCost: 20,
    costStep: 15,
  },
};

export const STORY_UPGRADE_IDS: StoryUpgradeId[] = ["vitality", "edge", "swift"];
export const ENDLESS_PERK_IDS: EndlessPerkId[] = ["vigor", "fury", "haste"];

export type StoryMeta = {
  currency: number;
  upgrades: Record<StoryUpgradeId, number>;
  runsCompleted: number;
  bestTimeMs: number | null;
};

export type TowerRecord = { floor: number; durationMs: number };

export type TowerMeta = {
  tokens: number;
  bestFloor: number;
  bestDurationMs: number | null;
  bestWeekKey: string | null;
  records: Record<string, TowerRecord>;
  runs: number;
};

export type EndlessMeta = {
  currency: number;
  perks: Record<EndlessPerkId, number>;
  bestFloor: number;
  totalFloors: number;
  runs: number;
};

export type PlayerSaveCategory =
  | "unlocked_items"
  | "discovered_artifacts"
  | "story_meta"
  | "tower_meta"
  | "endless_meta";

export const SAVE_CATEGORIES: PlayerSaveCategory[] = [
  "unlocked_items",
  "discovered_artifacts",
  "story_meta",
  "tower_meta",
  "endless_meta",
];

export type PlayerSave = {
  schemaVersion: typeof PLAYER_SAVE_SCHEMA_VERSION;
  /** Globally unlocked weapons and equipment (shared by eligible modes). */
  unlocked_items: string[];
  /** Globally discovered artifacts (shared by eligible modes). */
  discovered_artifacts: string[];
  /** Story-only upgrades and currency. */
  story_meta: StoryMeta;
  /** Tower-only progress, records and tokens. */
  tower_meta: TowerMeta;
  /** Endless-only progress, currency and perks. */
  endless_meta: EndlessMeta;
  /** Monotonic local revision for sync conflict checks. */
  revision: number;
  /** ISO time of the last local change. */
  updatedAt: string;
  /** Last change time for each category, used when merging devices. */
  categoryUpdatedAt: Record<PlayerSaveCategory, string>;
};

export type ModeBonuses = {
  maxHpBonus: number;
  damageMultiplier: number;
  speedMultiplier: number;
  rollCooldownMultiplier: number;
};

export const ZERO_BONUSES: ModeBonuses = {
  maxHpBonus: 0,
  damageMultiplier: 1,
  speedMultiplier: 1,
  rollCooldownMultiplier: 1,
};

/* ------------------------------------------------------------------ */
/* Defaults, migration and normalization                               */
/* ------------------------------------------------------------------ */

export function createDefaultPlayerSave(now: Date = new Date()): PlayerSave {
  const iso = now.toISOString();
  return {
    schemaVersion: PLAYER_SAVE_SCHEMA_VERSION,
    unlocked_items: sortItemIds(STARTER_ITEMS),
    discovered_artifacts: [],
    story_meta: {
      currency: 0,
      upgrades: { vitality: 0, edge: 0, swift: 0 },
      runsCompleted: 0,
      bestTimeMs: null,
    },
    tower_meta: {
      tokens: 0,
      bestFloor: 0,
      bestDurationMs: null,
      bestWeekKey: null,
      records: {},
      runs: 0,
    },
    endless_meta: {
      currency: 0,
      perks: { vigor: 0, fury: 0, haste: 0 },
      bestFloor: 0,
      totalFloors: 0,
      runs: 0,
    },
    revision: 0,
    updatedAt: iso,
    categoryUpdatedAt: {
      unlocked_items: iso,
      discovered_artifacts: iso,
      story_meta: iso,
      tower_meta: iso,
      endless_meta: iso,
    },
  };
}

type Obj = Record<string, unknown>;

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Obj | null {
  const parsed = parseMaybeJson(value);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  return parsed as Obj;
}

function toIso(value: unknown, fallback: string): string {
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return fallback;
}

function toNonNegInt(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function toNonNegNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

function toNullableMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function toStringArray(value: unknown): string[] {
  const parsed = parseMaybeJson(value);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((entry): entry is string => typeof entry === "string");
}

function clampLevel(value: unknown, max: number): number {
  return Math.min(max, toNonNegInt(value, 0));
}

/**
 * Accept a save from any older shape and return a complete, valid save.
 *
 * Supported inputs:
 * - v2 saves (all five categories plus timestamps)
 * - partial v2 saves (missing fields get defaults)
 * - legacy flat v1 saves: { unlockedItems, artifacts, storyCurrency, currency,
 *   towerTokens, endlessCurrency, upgrades, perks, bestFloor, ... }
 * - JSON strings of any of the above (jsonb text fallback)
 */
export function normalizePlayerSave(
  rawInput: unknown,
  now: Date = new Date(),
): PlayerSave {
  const fallbackIso = now.toISOString();
  const base = createDefaultPlayerSave(now);
  const raw = asRecord(rawInput);
  if (!raw) return base;

  const updatedAt = toIso(
    raw.updatedAt ?? raw.client_updated_at ?? raw.updated_at,
    fallbackIso,
  );
  const revision = toNonNegInt(raw.revision, 0);

  const catRaw = asRecord(raw.categoryUpdatedAt ?? raw.category_updated_at);
  const catTime = (category: PlayerSaveCategory): string =>
    toIso(catRaw?.[category], updatedAt);

  // Shared unlocks. Legacy v1 used camelCase keys.
  const unlocked = sortItemIds([
    ...toStringArray(raw.unlocked_items ?? raw.unlockedItems),
    ...STARTER_ITEMS,
  ]);
  const artifacts = sortArtifactIds(
    toStringArray(
      raw.discovered_artifacts ??
        raw.discoveredArtifacts ??
        raw.artifacts,
    ),
  );

  // Story meta.
  const storyRaw = asRecord(raw.story_meta) ?? {};
  const legacyStoryUpgrades = asRecord(raw.upgrades) ?? {};
  const storyUpgradesRaw = asRecord(storyRaw.upgrades) ?? legacyStoryUpgrades;
  const story_meta: StoryMeta = {
    currency: toNonNegInt(
      storyRaw.currency ?? raw.storyCurrency ?? raw.currency,
      0,
    ),
    upgrades: {
      vitality: clampLevel(storyUpgradesRaw.vitality, UPGRADES.vitality.maxLevel),
      edge: clampLevel(storyUpgradesRaw.edge, UPGRADES.edge.maxLevel),
      swift: clampLevel(storyUpgradesRaw.swift, UPGRADES.swift.maxLevel),
    },
    runsCompleted: toNonNegInt(
      storyRaw.runsCompleted ?? raw.runsCompleted,
      0,
    ),
    bestTimeMs: toNullableMs(storyRaw.bestTimeMs ?? raw.bestTimeMs),
  };

  // Tower meta.
  const towerRaw = asRecord(raw.tower_meta) ?? {};
  const recordsRaw = asRecord(towerRaw.records) ?? {};
  const records: Record<string, TowerRecord> = {};
  for (const key of Object.keys(recordsRaw)) {
    const entry = asRecord(recordsRaw[key]);
    if (!entry) continue;
    records[key] = {
      floor: toNonNegInt(entry.floor, 0),
      durationMs: toNonNegInt(entry.durationMs, 0),
    };
  }
  const tower_meta: TowerMeta = {
    tokens: toNonNegInt(towerRaw.tokens ?? raw.towerTokens, 0),
    bestFloor: toNonNegInt(
      towerRaw.bestFloor ?? raw.towerBestFloor ?? raw.bestFloor,
      0,
    ),
    bestDurationMs: toNullableMs(towerRaw.bestDurationMs),
    bestWeekKey:
      typeof towerRaw.bestWeekKey === "string" ? towerRaw.bestWeekKey : null,
    records,
    runs: toNonNegInt(towerRaw.runs ?? raw.towerRuns, 0),
  };

  // Endless meta.
  const endlessRaw = asRecord(raw.endless_meta) ?? {};
  const legacyPerks = asRecord(raw.perks) ?? {};
  const perksRaw = asRecord(endlessRaw.perks) ?? legacyPerks;
  const endless_meta: EndlessMeta = {
    currency: toNonNegInt(
      endlessRaw.currency ?? raw.endlessCurrency,
      0,
    ),
    perks: {
      vigor: clampLevel(perksRaw.vigor, UPGRADES.vigor.maxLevel),
      fury: clampLevel(perksRaw.fury, UPGRADES.fury.maxLevel),
      haste: clampLevel(perksRaw.haste, UPGRADES.haste.maxLevel),
    },
    bestFloor: toNonNegInt(
      endlessRaw.bestFloor ?? raw.endlessBestFloor,
      0,
    ),
    totalFloors: toNonNegInt(endlessRaw.totalFloors, 0),
    runs: toNonNegInt(endlessRaw.runs ?? raw.endlessRuns, 0),
  };

  return {
    schemaVersion: PLAYER_SAVE_SCHEMA_VERSION,
    unlocked_items: unlocked,
    discovered_artifacts: artifacts,
    story_meta,
    tower_meta,
    endless_meta,
    revision,
    updatedAt,
    categoryUpdatedAt: {
      unlocked_items: catTime("unlocked_items"),
      discovered_artifacts: catTime("discovered_artifacts"),
      story_meta: catTime("story_meta"),
      tower_meta: catTime("tower_meta"),
      endless_meta: catTime("endless_meta"),
    },
  };
}

export function clonePlayerSave(save: PlayerSave): PlayerSave {
  return JSON.parse(JSON.stringify(save)) as PlayerSave;
}

export function saveEquals(a: PlayerSave, b: PlayerSave): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function categoryValue(save: PlayerSave, category: PlayerSaveCategory): unknown {
  switch (category) {
    case "unlocked_items":
      return save.unlocked_items;
    case "discovered_artifacts":
      return save.discovered_artifacts;
    case "story_meta":
      return save.story_meta;
    case "tower_meta":
      return save.tower_meta;
    case "endless_meta":
      return save.endless_meta;
  }
}

/**
 * Stamp changed categories and bump the revision. Returns `prev` when nothing
 * changed, so callers can skip a write and a sync.
 */
export function commitSave(
  prev: PlayerSave,
  next: PlayerSave,
  now: Date = new Date(),
): PlayerSave {
  const iso = now.toISOString();
  const categoryUpdatedAt = { ...prev.categoryUpdatedAt };
  let changed = false;
  for (const category of SAVE_CATEGORIES) {
    if (
      JSON.stringify(categoryValue(prev, category)) !==
      JSON.stringify(categoryValue(next, category))
    ) {
      categoryUpdatedAt[category] = iso;
      changed = true;
    }
  }
  if (!changed) return prev;
  return {
    ...next,
    schemaVersion: PLAYER_SAVE_SCHEMA_VERSION,
    revision: prev.revision + 1,
    updatedAt: iso,
    categoryUpdatedAt,
  };
}

/** Run a pure mutation and commit it with fresh timestamps. */
export function updatePlayerSave(
  save: PlayerSave,
  mutator: (draft: PlayerSave) => PlayerSave,
  now: Date = new Date(),
): PlayerSave {
  const mutated = mutator(clonePlayerSave(save));
  return commitSave(save, mutated, now);
}

function timeOf(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Merge two saves without overwriting newer progression.
 * - Each category takes the side with the newer category timestamp.
 * - Unlock and artifact lists are always unioned, so no unlock is lost.
 * - Ties go to the local save (with array union).
 */
export function mergePlayerSaves(
  localInput: PlayerSave,
  remoteInput: PlayerSave,
  now: Date = new Date(),
): PlayerSave {
  const local = normalizePlayerSave(localInput, now);
  const remote = normalizePlayerSave(remoteInput, now);

  const pickNewer = <T>(category: PlayerSaveCategory, localValue: T, remoteValue: T): T => {
    const localTime = timeOf(local.categoryUpdatedAt[category]);
    const remoteTime = timeOf(remote.categoryUpdatedAt[category]);
    return remoteTime > localTime ? remoteValue : localValue;
  };
  const maxIso = (a: string, b: string): string =>
    timeOf(a) >= timeOf(b) ? a : b;

  const categoryUpdatedAt: Record<PlayerSaveCategory, string> = {
    unlocked_items: maxIso(
      local.categoryUpdatedAt.unlocked_items,
      remote.categoryUpdatedAt.unlocked_items,
    ),
    discovered_artifacts: maxIso(
      local.categoryUpdatedAt.discovered_artifacts,
      remote.categoryUpdatedAt.discovered_artifacts,
    ),
    story_meta: maxIso(
      local.categoryUpdatedAt.story_meta,
      remote.categoryUpdatedAt.story_meta,
    ),
    tower_meta: maxIso(
      local.categoryUpdatedAt.tower_meta,
      remote.categoryUpdatedAt.tower_meta,
    ),
    endless_meta: maxIso(
      local.categoryUpdatedAt.endless_meta,
      remote.categoryUpdatedAt.endless_meta,
    ),
  };

  const merged: PlayerSave = {
    schemaVersion: PLAYER_SAVE_SCHEMA_VERSION,
    unlocked_items: sortItemIds([
      ...local.unlocked_items,
      ...remote.unlocked_items,
    ]),
    discovered_artifacts: sortArtifactIds([
      ...local.discovered_artifacts,
      ...remote.discovered_artifacts,
    ]),
    story_meta: pickNewer(
      "story_meta",
      clonePlayerSave(local).story_meta,
      clonePlayerSave(remote).story_meta,
    ),
    tower_meta: pickNewer(
      "tower_meta",
      clonePlayerSave(local).tower_meta,
      clonePlayerSave(remote).tower_meta,
    ),
    endless_meta: pickNewer(
      "endless_meta",
      clonePlayerSave(local).endless_meta,
      clonePlayerSave(remote).endless_meta,
    ),
    revision: Math.max(local.revision, remote.revision),
    updatedAt: maxIso(local.updatedAt, remote.updatedAt),
    categoryUpdatedAt,
  };
  return normalizePlayerSave(merged, now);
}

/* ------------------------------------------------------------------ */
/* Progression mutations (pure, return the next save)                  */
/* ------------------------------------------------------------------ */

export function unlockItem(save: PlayerSave, itemId: string): PlayerSave {
  if (!getItem(itemId) || save.unlocked_items.includes(itemId)) return save;
  return {
    ...save,
    unlocked_items: sortItemIds([...save.unlocked_items, itemId]),
  };
}

export function discoverArtifact(
  save: PlayerSave,
  artifactId: string,
): PlayerSave {
  if (
    !getArtifact(artifactId) ||
    save.discovered_artifacts.includes(artifactId)
  ) {
    return save;
  }
  return {
    ...save,
    discovered_artifacts: sortArtifactIds([
      ...save.discovered_artifacts,
      artifactId,
    ]),
  };
}

/** Add currency or tokens to one mode only. */
export function addModeCurrency(
  save: PlayerSave,
  mode: GameMode,
  amount: number,
): PlayerSave {
  const gain = Math.max(0, Math.floor(amount));
  if (gain <= 0) return save;
  if (mode === "story") {
    return {
      ...save,
      story_meta: {
        ...save.story_meta,
        currency: save.story_meta.currency + gain,
      },
    };
  }
  if (mode === "endless") {
    return {
      ...save,
      endless_meta: {
        ...save.endless_meta,
        currency: save.endless_meta.currency + gain,
      },
    };
  }
  return {
    ...save,
    tower_meta: { ...save.tower_meta, tokens: save.tower_meta.tokens + gain },
  };
}

export type RunResult = {
  completed: boolean;
  /** Floors cleared. For Story, 1 when the Warden falls. */
  floorReached: number;
  durationMs: number;
  weekKey?: string | null;
};

/** Record a finished run in the meta of its own mode only. */
export function recordRunFinished(
  save: PlayerSave,
  mode: GameMode,
  result: RunResult,
): PlayerSave {
  const floor = Math.max(0, Math.floor(result.floorReached));
  const duration = Math.max(0, Math.round(result.durationMs));

  if (mode === "story") {
    const completed = result.completed;
    const prevBest = save.story_meta.bestTimeMs;
    return {
      ...save,
      story_meta: {
        ...save.story_meta,
        runsCompleted: save.story_meta.runsCompleted + (completed ? 1 : 0),
        bestTimeMs:
          completed && (prevBest === null || duration < prevBest)
            ? duration
            : prevBest,
      },
    };
  }

  if (mode === "endless") {
    return {
      ...save,
      endless_meta: {
        ...save.endless_meta,
        bestFloor: Math.max(save.endless_meta.bestFloor, floor),
        totalFloors: save.endless_meta.totalFloors + floor,
        runs: save.endless_meta.runs + 1,
      },
    };
  }

  // Weekly Tower Climb: per-week records, bests and tokens stay in tower_meta.
  const weekKey = result.weekKey ?? "";
  const prevRecord = weekKey ? save.tower_meta.records[weekKey] : undefined;
  const betterRecord =
    !prevRecord ||
    floor > prevRecord.floor ||
    (floor === prevRecord.floor && duration < prevRecord.durationMs);
  const records = { ...save.tower_meta.records };
  if (weekKey && betterRecord) {
    records[weekKey] = { floor, durationMs: duration };
  }
  const bestFloor = Math.max(save.tower_meta.bestFloor, floor);
  const bestDurationMs =
    save.tower_meta.bestDurationMs === null || duration < save.tower_meta.bestDurationMs
      ? duration
      : save.tower_meta.bestDurationMs;
  return {
    ...save,
    tower_meta: {
      ...save.tower_meta,
      records,
      bestFloor,
      bestDurationMs,
      bestWeekKey:
        floor > 0
          ? weekKey || save.tower_meta.bestWeekKey
          : save.tower_meta.bestWeekKey,
      runs: save.tower_meta.runs + 1,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Upgrades and mode bonuses                                           */
/* ------------------------------------------------------------------ */

export function upgradeLevel(save: PlayerSave, id: UpgradeId): number {
  const def = UPGRADES[id];
  return def.mode === "story"
    ? save.story_meta.upgrades[id as StoryUpgradeId]
    : save.endless_meta.perks[id as EndlessPerkId];
}

export function upgradeCost(id: UpgradeId, level: number): number {
  const def = UPGRADES[id];
  return def.baseCost + def.costStep * Math.max(0, level);
}

export function listUpgrades(mode: GameMode): UpgradeDef[] {
  if (mode === "story") return STORY_UPGRADE_IDS.map((id) => UPGRADES[id]);
  if (mode === "endless") return ENDLESS_PERK_IDS.map((id) => UPGRADES[id]);
  return [];
}

/** Spend currency from the active mode only. Tower has no stat upgrades. */
export function purchaseUpgrade(
  save: PlayerSave,
  mode: GameMode,
  id: UpgradeId,
): { save: PlayerSave; ok: boolean; reason?: string } {
  const def = UPGRADES[id];
  if (!def) return { save, ok: false, reason: "unknown_upgrade" };
  if (def.mode !== mode) return { save, ok: false, reason: "mode_locked" };

  const level = upgradeLevel(save, id);
  if (level >= def.maxLevel) return { save, ok: false, reason: "max_level" };
  const cost = upgradeCost(id, level);
  const currency =
    mode === "story"
      ? save.story_meta.currency
      : save.endless_meta.currency;
  if (currency < cost) return { save, ok: false, reason: "not_enough" };

  if (mode === "story") {
    const storyId = id as StoryUpgradeId;
    return {
      ok: true,
      save: {
        ...save,
        story_meta: {
          ...save.story_meta,
          currency: currency - cost,
          upgrades: {
            ...save.story_meta.upgrades,
            [storyId]: level + 1,
          },
        },
      },
    };
  }

  const perkId = id as EndlessPerkId;
  return {
    ok: true,
    save: {
      ...save,
      endless_meta: {
        ...save.endless_meta,
        currency: currency - cost,
        perks: { ...save.endless_meta.perks, [perkId]: level + 1 },
      },
    },
  };
}

/**
 * Stat bonuses for the active mode. Each mode reads only its own meta.
 * Weekly Tower Climb is ranked and returns no bonuses at all.
 */
export function getModeBonuses(save: PlayerSave, mode: GameMode): ModeBonuses {
  if (mode === "tower") return { ...ZERO_BONUSES };

  if (mode === "story") {
    const u = save.story_meta.upgrades;
    return {
      maxHpBonus: u.vitality * 8,
      damageMultiplier: 1 + u.edge * 0.04,
      speedMultiplier: 1 + u.swift * 0.03,
      rollCooldownMultiplier: 1,
    };
  }

  const p = save.endless_meta.perks;
  return {
    maxHpBonus: p.vigor * 8,
    damageMultiplier: 1 + p.fury * 0.05,
    speedMultiplier: 1 + p.haste * 0.03,
    rollCooldownMultiplier: 1,
  };
}

/** Apply mode bonuses to a copy of the base config. No bonuses in, same object out. */
export function applyModeBonuses(
  config: GameConfig,
  bonuses: ModeBonuses,
): GameConfig {
  if (
    bonuses.maxHpBonus === 0 &&
    bonuses.damageMultiplier === 1 &&
    bonuses.speedMultiplier === 1 &&
    bonuses.rollCooldownMultiplier === 1
  ) {
    return config;
  }
  return {
    ...config,
    player: {
      ...config.player,
      maxHp: Math.max(1, Math.round(config.player.maxHp + bonuses.maxHpBonus)),
      boltDamage:
        Math.round(config.player.boltDamage * bonuses.damageMultiplier * 10) / 10,
      speed: Math.round(config.player.speed * bonuses.speedMultiplier),
      rollCooldown:
        Math.round(
          config.player.rollCooldown * bonuses.rollCooldownMultiplier * 1000,
        ) / 1000,
    },
  };
}

import {
  ARTIFACTS,
  DEFAULT_WEEKLY_ARTIFACT_POOL,
  DEFAULT_WEEKLY_ITEM_POOL,
  ITEMS,
  TIER_RANK,
  getArtifact,
  getItem,
  permittedInMode,
  type ArtifactDef,
  type ItemDef,
  type ItemSlot,
  type ItemTier,
} from "./items";
import type { GameMode } from "./modes";
import {
  addModeCurrency,
  discoverArtifact,
  unlockItem,
  type PlayerSave,
} from "./progression";
import { createStream, type Rng, type RngStream } from "./rng";

/**
 * Loot, chest rewards and weekly substitution. Pure functions: every random
 * value comes from the Rng passed in by the caller. This module never calls
 * Math.random().
 *
 * Rules enforced before any loot or upgrade offer is built:
 * 1. Items must be globally unlocked, unless the run uses the curated weekly
 *    Tower pool (those items are loaned for the climb).
 * 2. The item must be permitted in the active game mode.
 * 3. Mode meta never touches loot; bonuses are applied by progression.ts.
 *
 * Weekly Tower fairness: candidates come from the fixed weekly pool, never
 * from the player's unlock list. Substituting a forbidden pool item uses an
 * equivalent item of the same tier and slot in catalog order and draws no
 * extra random values, so the RNG sequence is identical for every player.
 */

export type WeeklyLootPool = {
  weekKey: string;
  seed: string;
  itemPool: string[];
  artifactPool?: string[];
};

export type LootContext = {
  mode: GameMode;
  rng: Rng;
  save: PlayerSave;
  floor: number;
  weekly?: WeeklyLootPool | null;
};

export type LootOffer = {
  source: "weekly-pool" | "unlocked";
  items: ItemDef[];
};

export type ChestReward =
  | {
      type: "unlock-item";
      itemId: string;
      name: string;
      tier: ItemTier;
      slot: ItemSlot;
    }
  | { type: "discover-artifact"; artifactId: string; name: string }
  | { type: "story-currency"; amount: number }
  | { type: "endless-currency"; amount: number }
  | {
      type: "tower-tokens";
      amount: number;
      itemId?: string;
      itemName?: string;
      artifactId?: string;
      artifactName?: string;
    };

/* ------------------------------------------------------------------ */
/* Weekly pool                                                         */
/* ------------------------------------------------------------------ */

/**
 * Equivalent replacement: same tier, same slot, permitted in the mode.
 * Prefers ids from the fixed weekly pool, then catalog order. Deterministic.
 */
export function substituteEquivalentItem(
  item: ItemDef,
  mode: GameMode,
  preferredIds: readonly string[] = [],
): ItemDef {
  const matches = (candidate: ItemDef): boolean =>
    candidate.id !== item.id &&
    candidate.tier === item.tier &&
    candidate.slot === item.slot &&
    permittedInMode(candidate, mode);

  for (const id of preferredIds) {
    const candidate = getItem(id);
    if (candidate && matches(candidate)) return candidate;
  }
  for (const candidate of ITEMS) {
    if (matches(candidate)) return candidate;
  }
  return item;
}

/** Fixed weekly item order with deterministic mode/tier substitution. */
export function weeklyItemPoolItems(weekly?: WeeklyLootPool | null): ItemDef[] {
  const ids =
    weekly?.itemPool && weekly.itemPool.length > 0
      ? weekly.itemPool
      : DEFAULT_WEEKLY_ITEM_POOL;
  const out: ItemDef[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    let item = getItem(id);
    if (!item) continue;
    if (!permittedInMode(item, "tower")) {
      item = substituteEquivalentItem(item, "tower", ids);
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** Fixed weekly artifact pool (never filtered by player unlocks). */
export function weeklyArtifactPoolItems(
  weekly?: WeeklyLootPool | null,
): ArtifactDef[] {
  const ids =
    weekly?.artifactPool && weekly.artifactPool.length > 0
      ? weekly.artifactPool
      : DEFAULT_WEEKLY_ARTIFACT_POOL;
  const out: ArtifactDef[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const artifact = getArtifact(id);
    if (!artifact || !permittedInMode(artifact, "tower")) continue;
    if (seen.has(artifact.id)) continue;
    seen.add(artifact.id);
    out.push(artifact);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Loot offers                                                         */
/* ------------------------------------------------------------------ */

/**
 * Candidate items for loot or upgrade offers in the active mode.
 * Tower uses the fixed weekly pool (unlock check skipped). Other modes only
 * offer globally unlocked items that are permitted in the mode.
 */
export function getLootCandidates(
  mode: GameMode,
  save: PlayerSave,
  weekly?: WeeklyLootPool | null,
): ItemDef[] {
  if (mode === "tower") {
    return weeklyItemPoolItems(weekly);
  }
  return ITEMS.filter(
    (item) =>
      permittedInMode(item, mode) && save.unlocked_items.includes(item.id),
  );
}

/**
 * Offer up to `count` unique items. The candidate list is fixed for Tower
 * (weekly pool) and derived from unlocks only for Story/Endless.
 */
export function rollLootOffer(ctx: LootContext, count = 3): LootOffer {
  const candidates = getLootCandidates(ctx.mode, ctx.save, ctx.weekly);
  const stream = createStream(ctx.rng);
  const shuffled = stream.shuffle(candidates);
  return {
    source: ctx.mode === "tower" ? "weekly-pool" : "unlocked",
    items: shuffled.slice(0, Math.max(0, Math.min(count, shuffled.length))),
  };
}

/* ------------------------------------------------------------------ */
/* Chest rewards                                                       */
/* ------------------------------------------------------------------ */

function rollTowerChest(ctx: LootContext, stream: RngStream): ChestReward {
  // Every draw below depends only on the RNG, the floor and fixed pools.
  // The player's save is never read, so all players see the same sequence.
  const pool = weeklyItemPoolItems(ctx.weekly);
  const artifacts = weeklyArtifactPoolItems(ctx.weekly);
  const floor = Math.max(1, Math.floor(ctx.floor));
  const bonus = stream.chance(0.5) ? 1 : 0;
  const amount = 2 + (floor % 3) + bonus;
  const roll = stream.next();

  if (pool.length > 0 && roll < 0.6) {
    const item = stream.pick(pool);
    if (item) {
      return {
        type: "tower-tokens",
        amount,
        itemId: item.id,
        itemName: item.name,
      };
    }
  }
  if (artifacts.length > 0 && roll < 0.82) {
    const artifact = stream.pick(artifacts);
    if (artifact) {
      return {
        type: "tower-tokens",
        amount,
        artifactId: artifact.id,
        artifactName: artifact.name,
      };
    }
  }
  return { type: "tower-tokens", amount };
}

/** Open one chest. Tower rewards are fixed; Story/Endless use the save. */
export function rollChestReward(ctx: LootContext): ChestReward {
  const stream = createStream(ctx.rng);
  if (ctx.mode === "tower") return rollTowerChest(ctx, stream);

  const floor = Math.max(1, Math.floor(ctx.floor));
  const maxTierRank = floor <= 1 ? 0 : floor === 2 ? 1 : 2;
  const unlockable = ITEMS.filter(
    (item) =>
      permittedInMode(item, ctx.mode) &&
      !ctx.save.unlocked_items.includes(item.id) &&
      TIER_RANK[item.tier] <= maxTierRank,
  );
  const artifacts = ARTIFACTS.filter(
    (artifact) =>
      permittedInMode(artifact, ctx.mode) &&
      !ctx.save.discovered_artifacts.includes(artifact.id),
  );

  const roll = stream.next();
  if (unlockable.length > 0 && roll < 0.5) {
    const item = stream.pick(unlockable);
    if (item) {
      return {
        type: "unlock-item",
        itemId: item.id,
        name: item.name,
        tier: item.tier,
        slot: item.slot,
      };
    }
  }
  if (artifacts.length > 0 && roll < 0.78) {
    const artifact = stream.pick(artifacts);
    if (artifact) {
      return {
        type: "discover-artifact",
        artifactId: artifact.id,
        name: artifact.name,
      };
    }
  }
  if (ctx.mode === "story") {
    return {
      type: "story-currency",
      amount: 10 + floor * 4 + stream.int(0, 4),
    };
  }
  return {
    type: "endless-currency",
    amount: 8 + floor * 3 + stream.int(0, 4),
  };
}

/** Apply a chest reward to the save. Mode meta stays isolated. */
export function applyChestReward(
  save: PlayerSave,
  mode: GameMode,
  reward: ChestReward,
): PlayerSave {
  switch (reward.type) {
    case "unlock-item":
      return unlockItem(save, reward.itemId);
    case "discover-artifact":
      return discoverArtifact(save, reward.artifactId);
    case "story-currency":
      return mode === "story"
        ? addModeCurrency(save, "story", reward.amount)
        : save;
    case "endless-currency":
      return mode === "endless"
        ? addModeCurrency(save, "endless", reward.amount)
        : save;
    case "tower-tokens":
      return mode === "tower"
        ? addModeCurrency(save, "tower", reward.amount)
        : save;
  }
}

export function describeChestReward(reward: ChestReward): string {
  switch (reward.type) {
    case "unlock-item":
      return `Chest: unlocked ${reward.name} (${reward.tier} ${reward.slot})`;
    case "discover-artifact":
      return `Chest: artifact ${reward.name} discovered`;
    case "story-currency":
      return `Chest: +${reward.amount} story embers`;
    case "endless-currency":
      return `Chest: +${reward.amount} endless embers`;
    case "tower-tokens": {
      const found =
        reward.itemName ?? reward.artifactName ?? "weekly cache";
      return `Chest: ${found} · +${reward.amount} tower tokens`;
    }
  }
}

import type { GameMode } from "./modes";

/**
 * Item and artifact catalog. Pure data shared by loot generation, the weekly
 * pool and progression saves.
 *
 * Equipment has a tier and a slot. Weekly Tower Climb substitutes locked or
 * forbidden items with an equivalent item of the same tier and slot, so the
 * substitution is always fair.
 */

export type ItemTier = "common" | "rare" | "epic";
export type ItemSlot = "weapon" | "armor" | "trinket";
export type ItemKind = "weapon" | "equipment";

export type ItemDef = {
  id: string;
  name: string;
  kind: ItemKind;
  slot: ItemSlot;
  tier: ItemTier;
  /** Modes where this item is permitted. `"all"` means every mode. */
  modes: GameMode[] | "all";
  blurb: string;
};

export type ArtifactDef = {
  id: string;
  name: string;
  tier: ItemTier;
  modes: GameMode[] | "all";
  blurb: string;
};

export const TIER_ORDER: ItemTier[] = ["common", "rare", "epic"];
export const TIER_RANK: Record<ItemTier, number> = {
  common: 0,
  rare: 1,
  epic: 2,
};

/** Catalog order is stable. Loot and saves use it to sort item ids. */
export const ITEMS: ItemDef[] = [
  {
    id: "rusted_sidearm",
    name: "Rusted Sidearm",
    kind: "weapon",
    slot: "weapon",
    tier: "common",
    modes: "all",
    blurb: "The starter shard caster. Steady and plain.",
  },
  {
    id: "twin_shard",
    name: "Twin Shard",
    kind: "weapon",
    slot: "weapon",
    tier: "common",
    modes: "all",
    blurb: "A paired caster with a quicker bite.",
  },
  {
    id: "oak_buckler",
    name: "Oak Buckler",
    kind: "equipment",
    slot: "armor",
    tier: "common",
    modes: "all",
    blurb: "A small round shield of banded oak.",
  },
  {
    id: "traveler_cloak",
    name: "Traveler Cloak",
    kind: "equipment",
    slot: "armor",
    tier: "common",
    modes: ["story", "endless"],
    blurb: "A story-road cloak. Not issued in the tower.",
  },
  {
    id: "ember_lance",
    name: "Ember Lance",
    kind: "weapon",
    slot: "weapon",
    tier: "rare",
    modes: "all",
    blurb: "A long caster that throws hot light.",
  },
  {
    id: "hollow_needle",
    name: "Hollow Needle",
    kind: "weapon",
    slot: "weapon",
    tier: "rare",
    modes: ["story", "endless"],
    blurb: "A thin needle caster for the lower halls.",
  },
  {
    id: "silk_charm",
    name: "Silk Charm",
    kind: "equipment",
    slot: "trinket",
    tier: "rare",
    modes: "all",
    blurb: "A woven charm that hums near danger.",
  },
  {
    id: "ember_ring",
    name: "Ember Ring",
    kind: "equipment",
    slot: "trinket",
    tier: "rare",
    modes: ["endless", "tower"],
    blurb: "Warm to the touch. A climb charm.",
  },
  {
    id: "warden_breaker",
    name: "Warden Breaker",
    kind: "weapon",
    slot: "weapon",
    tier: "epic",
    modes: ["story"],
    blurb: "A story relic forged to crack the Warden.",
  },
  {
    id: "endless_ember",
    name: "Endless Ember",
    kind: "equipment",
    slot: "trinket",
    tier: "epic",
    modes: ["endless"],
    blurb: "An endless-only ember that never cools.",
  },
  {
    id: "tower_sigil",
    name: "Tower Sigil",
    kind: "equipment",
    slot: "trinket",
    tier: "epic",
    modes: ["tower"],
    blurb: "The weekly climb's own sigil. Loaned inside the tower.",
  },
];

export const ARTIFACTS: ArtifactDef[] = [
  {
    id: "ashen_sigil",
    name: "Ashen Sigil",
    tier: "common",
    modes: "all",
    blurb: "A gray seal that remembers every fire.",
  },
  {
    id: "moon_tear",
    name: "Moon Tear",
    tier: "rare",
    modes: ["story", "endless"],
    blurb: "A cold drop from the old sky.",
  },
  {
    id: "echo_chain",
    name: "Echo Chain",
    tier: "rare",
    modes: ["endless", "tower"],
    blurb: "Links that ring once for every fall.",
  },
  {
    id: "tower_prism",
    name: "Tower Prism",
    tier: "epic",
    modes: ["tower"],
    blurb: "Splits the weekly light into steps.",
  },
];

const ITEM_BY_ID = new Map(ITEMS.map((item) => [item.id, item]));
const ARTIFACT_BY_ID = new Map(ARTIFACTS.map((item) => [item.id, item]));

/** Items every player starts with. */
export const STARTER_ITEMS = ["rusted_sidearm"];

/** Fixed, curated pool used when a weekly challenge has no item_pool row. */
export const DEFAULT_WEEKLY_ITEM_POOL = [
  "rusted_sidearm",
  "twin_shard",
  "oak_buckler",
  "ember_lance",
  "silk_charm",
  "tower_sigil",
];

/** Fixed artifact pool for the weekly climb. */
export const DEFAULT_WEEKLY_ARTIFACT_POOL = [
  "ashen_sigil",
  "echo_chain",
  "tower_prism",
];

export function getItem(id: string): ItemDef | undefined {
  return ITEM_BY_ID.get(id);
}

export function getArtifact(id: string): ArtifactDef | undefined {
  return ARTIFACT_BY_ID.get(id);
}

export function permittedInMode(
  def: { modes: GameMode[] | "all" },
  mode: GameMode,
): boolean {
  return def.modes === "all" || def.modes.includes(mode);
}

/** Sort known item ids into catalog order, dropping duplicates. */
export function sortItemIds(ids: readonly string[]): string[] {
  const unique = new Set(ids.filter((id) => ITEM_BY_ID.has(id)));
  return ITEMS.filter((item) => unique.has(item.id)).map((item) => item.id);
}

/** Sort known artifact ids into catalog order, dropping duplicates. */
export function sortArtifactIds(ids: readonly string[]): string[] {
  const unique = new Set(ids.filter((id) => ARTIFACT_BY_ID.has(id)));
  return ARTIFACTS.filter((artifact) => unique.has(artifact.id)).map(
    (artifact) => artifact.id,
  );
}

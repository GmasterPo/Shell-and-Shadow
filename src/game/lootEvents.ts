import type { Rng } from "./rng";

/**
 * Central loot-drop event foundation. Enemies and destructible props emit
 * these events; individual entities never own a loot system. Actual item
 * drops, currency and inventory progression are later milestones.
 *
 * Pure data and helpers: no DOM, Pixi or state imports.
 */

export type LootSourceType = "enemy" | "boss" | "prop";

export type LootContext = {
  roomId: string;
  roomTemplate: string;
  roomRole: string;
  encounterId?: string;
};

export type LootDropEvent = {
  sourceId: number | string;
  sourceType: LootSourceType;
  sourceKind: string;
  x: number;
  y: number;
  dropTableId: string;
  /** Seed drawn from the run's injected RNG for deterministic future drops. */
  seed: number;
  context: LootContext;
};

export const LOOT_DROP_TABLES = {
  enemy: "enemy.default",
  boss: "boss.warden",
  breakableProp: "prop.breakable",
} as const;

export function dropTableForEnemy(kind: string): string {
  return kind === "warden" ? LOOT_DROP_TABLES.boss : LOOT_DROP_TABLES.enemy;
}

export function createLootDropEvent(params: {
  sourceId: number | string;
  sourceType: LootSourceType;
  sourceKind: string;
  x: number;
  y: number;
  dropTableId: string;
  rng: Rng;
  context: LootContext;
}): LootDropEvent {
  return {
    sourceId: params.sourceId,
    sourceType: params.sourceType,
    sourceKind: params.sourceKind,
    x: params.x,
    y: params.y,
    dropTableId: params.dropTableId,
    seed: params.rng(),
    context: { ...params.context },
  };
}

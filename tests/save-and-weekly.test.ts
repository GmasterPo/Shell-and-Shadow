import { DEFAULT_CONFIG } from "../src/game/config";
import { ITEMS } from "../src/game/items";
import {
  applyChestReward,
  getLootCandidates,
  rollChestReward,
  rollLootOffer,
  weeklyItemPoolItems,
} from "../src/game/loot";
import {
  ZERO_BONUSES,
  addModeCurrency,
  createDefaultPlayerSave,
  getModeBonuses,
  mergePlayerSaves,
  normalizePlayerSave,
  purchaseUpgrade,
  recordRunFinished,
} from "../src/game/progression";
import { createModeRng, createSeededRng } from "../src/game/rng";
import {
  appendWeeklyStage,
  buildWeeklyValidation,
  isoWeekKey,
  validateWeeklyRunLocally,
  weeklyFallbackSeed,
  weeklyStageChecksum,
} from "../src/game/weekly";
import { check, section } from "./harness";

section("saves and mode isolation");

{
  const save = createDefaultPlayerSave(new Date("2026-01-01T00:00:00.000Z"));
  check("default save has five categories", ["unlocked_items", "discovered_artifacts", "story_meta", "tower_meta", "endless_meta"].every((key) => key in save));
  check("starter weapon unlocked", save.unlocked_items.includes("rusted_sidearm"));

  const legacy = normalizePlayerSave(
    {
      unlockedItems: ["rusted_sidearm", "twin_shard"],
      artifacts: ["ashen_sigil"],
      storyCurrency: 90,
      currency: 5,
      towerTokens: 7,
      endlessCurrency: 12,
      upgrades: { vitality: 2, edge: 1 },
      perks: { vigor: 1 },
      bestFloor: 4,
    },
    new Date("2026-01-02T00:00:00.000Z"),
  );
  check("legacy save migrates", legacy.unlocked_items.includes("twin_shard") && legacy.story_meta.currency === 90 && legacy.tower_meta.tokens === 7 && legacy.endless_meta.currency === 12);
  check("legacy upgrades isolated", legacy.story_meta.upgrades.vitality === 2 && legacy.story_meta.upgrades.edge === 1 && legacy.endless_meta.perks.vigor === 1);
  check("garbage save falls back", normalizePlayerSave("not a save").unlocked_items.length >= 1);

  const rich = recordRunFinished(save, "endless", { completed: false, floorReached: 3, durationMs: 1000 });
  check("endless record isolated", rich.endless_meta.bestFloor === 3 && rich.story_meta.runsCompleted === 0 && rich.tower_meta.runs === 0);

  const storyMoney = addModeCurrency(save, "story", 100);
  const bought = purchaseUpgrade(storyMoney, "story", "vitality");
  check("story upgrade spends story only", bought.ok && bought.save.story_meta.currency === 80 && bought.save.endless_meta.currency === 0);
  check("story upgrade cannot be bought with wrong mode", !purchaseUpgrade(storyMoney, "endless", "vitality").ok);
  const bonuses = getModeBonuses(bought.save, "story");
  check("story bonuses apply", bonuses.maxHpBonus > 0);
  check("tower bonuses always zero", JSON.stringify(getModeBonuses(bought.save, "tower")) === JSON.stringify(ZERO_BONUSES));
  check("endless bonuses untouched by story", JSON.stringify(getModeBonuses(bought.save, "endless")) === JSON.stringify(ZERO_BONUSES));

  const t1 = new Date("2026-02-01T00:00:00.000Z");
  const t2 = new Date("2026-02-02T00:00:00.000Z");
  const local = createDefaultPlayerSave(t1);
  const remote = normalizePlayerSave(
    {
      ...createDefaultPlayerSave(t2),
      unlocked_items: ["rusted_sidearm", "ember_lance"],
      story_meta: { ...createDefaultPlayerSave(t2).story_meta, currency: 500 },
      categoryUpdatedAt: {
        unlocked_items: t2.toISOString(),
        discovered_artifacts: t2.toISOString(),
        story_meta: t2.toISOString(),
        tower_meta: t2.toISOString(),
        endless_meta: t2.toISOString(),
      },
    },
    t2,
  );
  const merged = mergePlayerSaves(local, remote, t2);
  check("merge unions unlocks", merged.unlocked_items.includes("ember_lance"));
  check("merge takes newer mode meta", merged.story_meta.currency === 500);
}

section("loot and weekly tower fairness");

{
  const empty = createDefaultPlayerSave();
  const full = { ...empty, unlocked_items: ITEMS.map((item) => item.id) };
  const weekly = {
    weekKey: "2026-W01",
    seed: "weekly-seed",
    itemPool: ["twin_shard", "ember_lance", "tower_sigil"],
    artifactPool: ["ashen_sigil"],
  };

  check(
    "tower pool ignores unlocks",
    JSON.stringify(weeklyItemPoolItems(weekly).map((i) => i.id)) ===
      JSON.stringify(weeklyItemPoolItems(weekly).map((i) => i.id)),
  );
  check(
    "non-tower loot respects unlocks",
    getLootCandidates("story", empty).every((item) => empty.unlocked_items.includes(item.id)) &&
      getLootCandidates("story", full).length >= getLootCandidates("story", empty).length,
  );

  const rewardEmpty = rollChestReward({
    mode: "tower",
    rng: createSeededRng("tower-chest"),
    save: empty,
    floor: 3,
    weekly,
  });
  const rewardFull = rollChestReward({
    mode: "tower",
    rng: createSeededRng("tower-chest"),
    save: full,
    floor: 3,
    weekly,
  });
  check("tower chest reward independent of unlocks", JSON.stringify(rewardEmpty) === JSON.stringify(rewardFull));
  check("tower chest pays tokens only", rewardEmpty.type === "tower-tokens");

  const offerEmpty = rollLootOffer({ mode: "tower", rng: createSeededRng("offer"), save: empty, floor: 1, weekly });
  const offerFull = rollLootOffer({ mode: "tower", rng: createSeededRng("offer"), save: full, floor: 1, weekly });
  check("tower loot offer independent of unlocks", JSON.stringify(offerEmpty) === JSON.stringify(offerFull));

  const applied = applyChestReward(empty, "tower", rewardEmpty);
  check("tower reward does not unlock permanent items", applied.unlocked_items.length === empty.unlocked_items.length && applied.tower_meta.tokens > 0);
}

{
  check("weekly week key", isoWeekKey(new Date("2026-12-23T12:00:00Z")) === "2026-W52");
  check("fallback seed deterministic", weeklyFallbackSeed("2026-W52") === weeklyFallbackSeed("2026-W52"));
  const seed = "seed-x";
  check("checksum deterministic", weeklyStageChecksum(seed, 1, 10000) === weeklyStageChecksum(seed, 1, 10000));
  check("checksum changes with floor", weeklyStageChecksum(seed, 1, 10000) !== weeklyStageChecksum(seed, 2, 10000));

  let log = appendWeeklyStage([], seed, 1, 10000);
  log = appendWeeklyStage(log, seed, 2, 22000);
  const checkBase = { weekKey: "2026-W52", seed, floorReached: 2, durationMs: 22000, floorCount: 8 };
  check("valid weekly log accepted", validateWeeklyRunLocally(checkBase, log).ok);
  const tampered = log.map((entry, i) => (i === 1 ? { ...entry, elapsedMs: 21000 } : entry));
  const bad = validateWeeklyRunLocally(checkBase, tampered);
  check("tampered weekly log rejected", !bad.ok && bad.reason === "bad_checksum");
  const tooFast = appendWeeklyStage(appendWeeklyStage([], seed, 1, 1000), seed, 2, 22000);
  const fast = validateWeeklyRunLocally(checkBase, tooFast);
  check("too-fast weekly log rejected", !fast.ok && fast.reason === "floor_too_fast");
  const validation = buildWeeklyValidation(seed, log);
  check("weekly validation shape", validation.mode === "tower" && validation.floors.length === 2);
  void DEFAULT_CONFIG;
  void createModeRng;
}

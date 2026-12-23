import {
  addGlow,
  addRing,
  addSparks,
  createEffects,
  updateEffects,
  type Effects,
} from "./effects";

/**
 * EffectsManager: single facade over the pure visual effect lists. Gameplay
 * never reads these lists, and the renderer only draws them.
 */
export const EffectsManager = {
  create: createEffects,
  update: updateEffects,
  addGlow,
  addRing,
  addSparks,
} as const;

export type { Effects };

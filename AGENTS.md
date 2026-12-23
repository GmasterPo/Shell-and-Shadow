# AGENTS.md — Rules for Development Agents

This repository is **Shell & Shadow: Roguelike**. GitHub (`GmasterPo/Shell-and-Shadow`) is the source of truth. Keep the main branch buildable and preserve working systems. Do not rewrite the game from scratch.

## Architecture rules

1. **Logic never imports PixiJS.** Only `src/game/PixiRenderer.ts` imports `pixi.js`. Gameplay, state, movement, targeting, combat, AI, rooms and loot must stay pure TypeScript.

   > Never import pixi.js inside game logic or state files. All visual updates must go through PixiRenderer. Gameplay systems must remain independent of rendering libraries.
2. **Rendering only reads state.** `PixiRenderer` draws from `PixiFrameInput` (state, pattern, config, controls visuals, effects, trail). It must not mutate game state or decide gameplay outcomes.
3. **Unified RNG.** All procedural systems accept an injectable `Rng` function from `src/game/rng.ts` (or a typed stream from `createStream`). Do not call `Math.random()` in gameplay, loot, map, enemy, upgrade or reward code. Story and Endless default to `Math.random()`; practice seeds and Weekly Tower use Mulberry32. Enemy wave selection uses the RNG passed into `stepRoomCombat`; never bypass it.
4. **TargetingSystem is the only target picker.** Player, input, weapon and AI code request targets through `TargetingSystem` in `src/game/targeting.ts` (`findClosestValidTarget`, `aimDirection`, `isTargetValid`). Never hardcode target selection in the player, renderer or `InputHandler`.
5. **Physics and collision are independent.** Shared collision helpers live in `src/game/physics.ts` (`pointInRect`, `circleIntersectsRect`, `circlesOverlap`, `moveCircleWithSolids`). `roomGenerator.ts` re-exports the rect helpers; `roomSim.ts` wraps `moveCircleWithSolids` with room bounds. Do not add parallel collision code.
6. **Data-driven weapons and enemies.** Weapon stats come from `GameConfig.player` (base 100 HP, 140 px/s, 10 damage, 0.35 s fire interval, 320 px/s bolt, 350 px range; all overridable). Enemy stats and behaviors come from `ENEMY_DEFS` (`enemies.ts`) and `enemyAI.ts`; Four core archetypes: Basic Grunt (`grunt`, chase), Fast Grunt (`fast_grunt`, evasive), Ranged Grunt (`spitter`, ranged), Heavy Grunt (`heavy_grunt`, charger).
7. **Procedural assets through ProceduralAssets.** All generated textures are built by `ProceduralAssets.build()` in `src/game/pixelArt.ts`. `PixiRenderer` builds textures from it and derives sprite family, tint, scale and telegraphs from `ENEMY_DEFS` behavior, not hardcoded kind checks.
8. **Pooling stays in the renderer.** Pool sprites, projectiles, textures and short-lived effect objects where the hot path allocates; keep logic modules free of Pixi objects.
9. **Weekly Tower fairness.** The weekly seed comes from `weekly_challenges` on the server. Tower loot uses fixed weekly pools or deterministic same-tier/same-slot substitutions and must not depend on the player's unlocked items. Combat and loot use separate deterministic streams. Keep `weeklyStageChecksum()` in sync with `weekly_checksum` SQL.
10. **Mode isolation.** Never mix Story, Endless and Tower progression. Tower gives no stat bonuses. Permanent unlocks and mode-specific meta stay separate in the save and SQL schema.
11. **Versioned saves.** Bump `PLAYER_SAVE_SCHEMA_VERSION` for breaking changes and update `normalizePlayerSave()` migration paths and `supabase/schema.sql`.
12. **Data-driven content.** Weapons, enemies, upgrades, waves, synergies, mutations and rooms belong in data tables/modules, not hardcoded `if (kind === ...)` chains. Reuse shared behavior engines.
13. **No duplicate systems.** Extend existing generators, simulation, renderer and services. Do not add a parallel movement, weapon, projectile, enemy or loot system.
14. **Preserve APIs where practical.** Compatibility re-exports are acceptable (for example `roomSim.ts` re-exports enemy types from `enemies.ts`). Document intentional migrations.
15. **Performance matters.** Target 60 FPS on Android. Use squared distances, pool/skip work when no target is ready, avoid per-frame array churn in hot loops, keep particle counts bounded, use nearest-neighbor textures and fixed 480 × 270 virtual resolution.
16. **Secrets stay out of the repo.** Only `NEXT_PUBLIC_*` Supabase URL/anon key may reach the browser. Never commit keys.

## Module boundaries

| Area | Files | May import |
| --- | --- | --- |
| RNG & data | `rng.ts`, `modes.ts`, `items.ts`, `config.ts`, `enemies.ts`, `weapons.ts`, `lootEvents.ts`, `weekly.ts` | pure TS only |
| Combat & AI | `combat.ts`, `targeting.ts`, `enemyAI.ts`, `projectiles.ts`, `roomWaves.ts`, `roomManager.ts`, `runManager.ts`, `combatTelemetry.ts`, `combatSim.ts`, `roomSim.ts`, `turretPatterns.ts` | RNG, data, physics, roomGenerator; **no DOM/Pixi** |
| Physics | `physics.ts` (PhysicsSystem, CollisionSystem, SpatialHash) | pure TS only; **no gameplay state, DOM or Pixi** |
| Debug & audio | `debugTools.ts`, `audio.ts` | RNG/state types; audio uses WebAudio only, safe no-op otherwise; **no Pixi** |
| World | `roomGenerator.ts` | RNG, physics; **no DOM/Pixi** |
| Progression | `progression.ts`, `loot.ts` | data, RNG; **no DOM/Pixi/Supabase** |
| Input | `inputHandler.ts` | DOM types only (Pointer Events, keyboard) |
| Rendering | `pixelArt.ts`, `ProceduralAssets.ts`, `AnimationManager.ts`, `Camera.ts`, `EffectsManager.ts`, `PixiRenderer.ts` | may read state types; only `PixiRenderer.ts` imports `pixi.js` |
| Services | `src/services/*` | Supabase/localStorage/network; must not import Pixi |
| UI shell | `src/components/GameCanvas.tsx` | everything above; owns the single update loop |

`src/game/` is intentionally flatter than the original proposal (`core/`, `combat/`, etc.). Keep the separation rules; do not move files without a clear need.

## Coding conventions

- Strict TypeScript. Prefer small pure functions and explicit types.
- Update the simulation state immutably at the top level (copy state/arrays in `stepRoomCombat`) and pass RNG explicitly.
- Use the single game loop in `GameCanvas.tsx` for timing; do not add timers or independent attack loops.
- Keep physical/collision coordinates and render-only `z` height separate. Shadows and hitboxes stay on the ground.
- New content goes in data tables with a test. New phases update `docs/ROADMAP.md`, `docs/CHANGELOG.md` and the relevant docs.
- User-facing text stays short, plain and consistent with the existing pixel-art UI.

## Testing

Run before committing:

```bash
npm run typecheck
npm test
npm run build
```

`npm test` runs `scripts/run-tests.mjs`, which compiles `tests/run.ts` with the project `tsc` and runs it in Node. Add checks to `tests/*.test.ts` for every major system: RNG determinism, room generation and navigation, collision, damage/weapon behavior, targeting, continuous fire, enemy archetypes/AI, room lock/clear/transition, death/restart, synergies, evolution, enemy mutations, upgrade selection, save migrations, mode isolation, weekly fairness and touch control independence. `tests/milestone1.test.ts` covers the Milestone 1 vertical slice.

## Workflow

1. Inspect existing code and docs first.
2. Implement one cohesive system at a time; keep changes small and reversible.
3. Run typecheck, tests and build; fix regressions before moving on.
4. Update docs and the roadmap checklist.
5. Commit with a clear message. Do not push to protected branches without permission.
6. Never delete working systems to simplify development. If the master architecture conflicts with working code, document the conflict and choose the safest compatible migration.

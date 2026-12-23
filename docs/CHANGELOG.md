# Changelog

## 2026-12-23 — Milestone 1 final specification pass

### Added

- Dedicated mobile DODGE button (multitouch pointer ownership, movement-direction roll, left of ATTACK) with PixiRenderer control drawing, keyboard fallback `K`, and tests. `InputManager.ts` exports the input layer under the spec name.
- Weapon architecture in `weapons.ts`: `WeaponDefinitions`, `WeaponController`, `WeaponSystem`, `FiringPatternSystem` and pattern factories for single, burst, spread, radial, charge, beam and multi-projectile. Only the single-shot bolt caster is available; balance is unchanged except for the spec values below.
- Projectile penetration field and future behavior tags (`ProjectileBehavior`, `ProjectileTraits`); `roomSim` consumes penetration per bolt.
- `SpatialHash` broadphase, `PhysicsSystem` and `CollisionSystem` in `physics.ts`; roomSim uses the hash for projectile-vs-enemy queries.
- Enemy AI lifecycle field `aiState` (idle, searching, pursuing, repositioning, attacking, taking_damage, stunned, dead), Fast Grunt circling at contact range, and elite-ready `EnemyModifier` / `applyEnemyModifiers`.
- Room metadata (`RoomMetadata`): id, type, difficulty, dimensions, door locations, spawn locations, prop locations, encounter definition, secret-room compatibility fields, hazard compatibility, loot config and connectivity. `validateRoom()` checks doorways, spawns, prop overlaps and BFS reachability.
- Destructible crates (10 HP) alongside destructible barrels; `prop-destroyed.barrel` now true only for barrels.
- `lootEvents.ts`: centralized `LootDropEvent` with source id/type/kind, position, drop-table id, injected-RNG seed and room context; emitted for enemy kills, boss kills and broken props.
- `combatTelemetry.ts`: local counters for damage dealt/received, shots, accuracy, kills, damage by weapon, room-clear times, dodges, deaths, prop destruction, loot events.
- `audio.ts` `AudioManager`: synthesized WebAudio feedback for weapon fire, impacts/hits, enemy death, player hit, prop destruction and room clear; safe without WebAudio.
- `debugTools.ts` + dev-only `?debug=1` overlay (non-production builds): FPS, entity/projectile counts, room info, player coordinates, collider list + collision rectangle overlay, AI states, targeting state, combat stats/telemetry.
- Floating damage numbers (`effects.ts` + pooled `PixiRenderer` text), and `AnimationManager`, `Camera`, `EffectsManager`, `ProceduralAssets.ts` helper modules. Camera shake and enemy animation frames use the helpers.
- `roomManager.ts` room lifecycle states and `runManager.ts` run lifecycle/clean restart helper. `createSeededRNG` alias in `rng.ts`.
- HUD weapon indicator (`Bolt Caster · 10 dmg · 0.35 s`), bonus `docs/MILESTONES.md` and `docs/BALANCING.md`.
- `tests/final-spec.test.ts` plus dodge-button tests: 273 checks total.

### Changed (authorized spec balance)

- Player: collision radius 7 (was 9), post-hit invulnerability 0.75 s (was 0.65), configurable roll distance 56, base crit chance 0% (was 10%), bolt radius 4.
- Firearm: projectile lifetime 1.5 s (was 2.0), projectile size 8×8 px, penetration 0, crit 0%.
- Enemy roster: Basic Grunt 30 HP / 5 dmg / 65 speed; Fast Grunt 20 / 4 / 105; Ranged Grunt 25 / 6 / 40 (orb damage 6); Heavy Grunt 80 / 12 / 35. Charger/Bloater unchanged.

### Verification

- `npm run typecheck`, `npm test` (273 checks), `npm run build` pass; dev server HTTP 200.
- Not verified: Android device touch/60 FPS, WebGL visual output, audio output on device, GitHub push (no credentials).

## 2026-12-23 — Milestone 1 amendment: architectural recommendations

Note: the recommendation review document was not present in the repository or chat. The open Milestone 1 audit recommendations were treated as approved for this pass.

### Added

- `src/game/weapons.ts`: data-driven `WeaponDef`, `weaponFromConfig(config)` adapter (keeps Milestone 1 balance), `fireCooldown()`; extension point for the Phase 2 weapon catalog.
- `src/game/projectiles.ts`: pure `createPlayerBolt`, `createEnemyOrb`, `advanceBullet`, bounds check and hit-test helpers shared by `roomSim.ts` and legacy `combatSim.ts`.
- `src/game/roomWaves.ts`: pure `planRoomWave(room, seed, rng)` and `instantiateWave(plan, nextId)`; boss Warden position and escorts included.
- Enemy sprite node pool in `PixiRenderer` (container, lift body and shadow reused between waves, capped at 32, cleared on room change/destroy).
- `tests/amendments.test.ts`: weapon adapter/override/cooldown, projectile spawn/motion/bounds/hit tests, wave planner RNG/boss/escort/delay/id tests.

### Changed

- `roomSim.ts`: attack uses `weaponFromConfig`/`createPlayerBolt`; enemy orbs use `createEnemyOrb`; bullet motion and hit checks use `projectiles.ts`; wave spawning delegates planning and enemy creation to `roomWaves.ts`. Gameplay balance and events are unchanged.
- `combatSim.ts`: player bolts and projectile motion use `weapons.ts`/`projectiles.ts`; boss hit check uses `bulletHitsCircle`.
- `PixiRenderer.ts`: enemy nodes are pooled instead of destroyed every wave.
- `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `README.md` updated for the new modules and extension points.

### Deferred / not implemented

- Dedicated pixel art per new enemy archetype and status visuals: deferred because visuals cannot be checked in this workspace (no WebGL preview).
- Android device touch/60 FPS profiling and GitHub push: not possible here (no Android device, no GitHub credentials).
- Remaining `roomSim.ts` split (movement/combat loops) and Phase 2 multi-projectile/synergy systems: deferred; `weapons.ts`/`projectiles.ts` interfaces are the extension points.

### Verification

- `npm run typecheck` pass; `npm test` 217 checks pass; `npm run build` pass.

## 2026-12-23 — Milestone 1: playable combat vertical slice

### Added

- Independent `src/game/physics.ts`: `pointInRect`, `circleIntersectsRect`, `circlesOverlap`, `moveCircleWithSolids`; `roomGenerator.ts` re-exports rect helpers and `roomSim.ts` wraps the move helper.
- `TargetingSystem` in `src/game/targeting.ts` (`findClosestValidTarget`, `aimDirection`, `isTargetValid`); room and legacy boss simulations now target through it.
- `ProceduralAssets` in `src/game/pixelArt.ts`; `PixiRenderer` builds textures through `ProceduralAssets.build()`.
- New archetypes in `enemies.ts`: `fast_grunt` (Fast Grunt, evasive weaving AI) and `heavy_grunt` (Heavy Grunt, charger behavior, 70 HP); names updated to Basic Grunt / Ranged Grunt.
- Evasive behavior in `enemyAI.ts`; behavior-driven sprite family, tint, scale and telegraphs in `PixiRenderer`.
- `tests/milestone1.test.ts`: tuning values, `TargetingSystem`, physics helpers, archetypes, injected-RNG wave selection, BFS navigation checks (start, spawns, doors) across templates and dungeon, room lock/wave/clear/unlock/transition, destructible prop, death and fresh restart.

### Changed

- Milestone 1 base tuning in `config.ts`: speed 140, fireInterval 0.35, boltDamage 10, boltSpeed 320, boltRange 350 (maxHp 100); baseline SQL live-config seed speed 140.
- Room templates display names: Open Arena, Cover Hallway, Central Pit, Staggered Cover (IDs unchanged); Corner Cover kept.
- `wavePlanFor(seed, roomId, rng?)` draws its plan from the injected RNG; `stepRoomCombat` passes its run RNG into wave spawning. `WAVE_PLANS` updated so all four core archetypes appear.
- Legacy `combatSim.ts` boss damage now goes through `resolveDamage` (centralized damage) and its targeting through `TargetingSystem`.
- `roomSim.ts` shot-count test now checks the configured 0.35 s fire interval over 2 s.

### Verification

- `npm run typecheck`, `npm test` (201 checks), `npm run build` pass.
- Not verified: real Android device touch/multitouch/60 FPS performance; cloud preview has no WebGL.

## 2026-12-23 — Repository audit, docs, Phase 1 combat foundation

### Added

- Repository documentation: `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/GAME_DESIGN.md`, `docs/CHANGELOG.md`.
- Pure combat module `src/game/combat.ts`: damage resolution with multiplicative modifiers and critical hits (RNG skipped at 0% crit), burn/poison damage-over-time, shock slow, freeze with CC immunity, normalized knockback impulse + decay.
- Data-driven enemy catalog `src/game/enemies.ts`: grunt, spitter, charger, bloater definitions, `EnemyState` factory, deterministic per-room wave plans.
- Pure enemy behavior engine `src/game/enemyAI.ts`: chase, ranged orbit/fire, charger windup/dash/recover, bloater fuse/explode; frozen enemies pause timers.
- Player config additions: `critChance` (0.1), `critMultiplier` (1.6), `knockback` (28).
- Room combat now applies crits, knockback, status ticks and bloaters' blast damage; charger/enemies appear in deterministic wave plans.
- Renderer support for tinted/scaled charger and bloater sprites plus wind-up/fuse telegraph glows; critical hit visuals in `GameCanvas`.
- `npm test` runner (`scripts/run-tests.mjs`) compiling `tests/` with the existing TypeScript compiler and running 151 checks in Node with no new dependencies: RNG, room generation, collision, damage/status/knockback, enemy AI, room combat integration, saves/mode isolation, weekly fairness/validation and touch controls.

### Changed

- `roomSim.ts` re-exports enemy types from `enemies.ts` for compatibility; hostile AI loop delegates to `enemyAI.ts`; contact/charge/blast damage unified.
- `GameConfig.player` gained crit/knockback fields (defaults preserve existing damage baseline; crits add variance).
- `.gitignore` ignores `.test-build`.

## 2026-12-23 — Playable prototype foundation

### Added

- PixiJS v8 pixel-art renderer at 480 × 270 with integer scaling, Y-sort, fake-height lift, pooled sprites, telegraphs, effects.
- Pure room generator: 22×14 grid at 16px, five templates, doors and triggers, pits/bridges, collision-aware props, spawn points, 2×2 dungeon.
- Room combat simulation: player movement/roll, Warden patterns, waves, doors/lockdown, barrels/tables, chest events.
- Unified RNG module (`rng.ts`): Story/Endless `Math.random()`, practice seeds and Weekly Tower Mulberry32, per-floor combat/loot streams.
- Mobile controls and hold-to-fire: anchored lower-left analog joystick, lower-right ATTACK button with press animation, pointer ownership per control, `attackHeld`, keyboard fallback (`WASD`/arrows, `J`, Space/Shift).
- Closest-enemy targeting module (`targeting.ts`) with range check, invalid-target filtering, deterministic tie-break and squared distances.
- Progression save v2 with five categories, legacy migration, category-timestamp merge, upgrades, mode bonuses and run records.
- Loot and weekly fairness rules: unlock/mode checks, chest rewards, fixed weekly pools, same-tier/slot substitutions.
- Story, Endless and Weekly Tower modes wired through one loop.
- Supabase schema: telemetry, live config, player save sync RPC, weekly challenges, leaderboard RPC with server-side validation/checksums, RLS.
- Services: offline-first player save store, weekly challenge client, leaderboard queue, telemetry/config sync.

# Architecture

## Overview

Shell & Shadow is a Next.js app with a single canvas-driven game. One update loop reads input, advances the pure room-combat simulation, then hands the resulting state to the Pixi renderer.

```
InputHandler (DOM Pointer Events / keyboard)
        │  InputSnapshot { moveX, moveY, attack } + roll request + ControlsVisual
        ▼
GameCanvas.tsx (single requestAnimationFrame loop, HUD, overlays, save/loot calls)
        │
        ▼
stepRoomCombat() ── roomSim.ts  (pure state machine, dt-based)
   ├─ targeting.ts        TargetingSystem: findClosestValidTarget(), aimDirection(), isTargetValid()
   ├─ weapons.ts          WeaponDef, weaponFromConfig(), fireCooldown()
   ├─ projectiles.ts      createPlayerBolt(), createEnemyOrb(), advanceBullet(), hit tests
   ├─ combat.ts           resolveDamage(), statuses, knockback
   ├─ physics.ts          PhysicsSystem, CollisionSystem, SpatialHash, moveCircleWithSolids()
   ├─ roomWaves.ts        planRoomWave(), instantiateWave() (injected RNG)
   ├─ lootEvents.ts       createLootDropEvent(), drop tables
   ├─ roomManager.ts      deriveRoomState(), RoomManager lifecycle states
   ├─ runManager.ts       RunManager start/finish/clean restart
   ├─ enemyAI.ts          behavior engines: chase / evasive / ranged / charger / area
   ├─ enemies.ts          data-driven EnemyDef catalog + EnemyState factory + RNG wave plans
   ├─ roomGenerator.ts    pure rooms, doors, props, dungeon (uses physics helpers)
   ├─ turretPatterns.ts   Warden radial/burst patterns
   └─ rng.ts              injectable Rng streams (Math.random for Story/Endless, Mulberry32 seeds)
        │  RoomCombatState + events
        ▼
PixiRenderer.ts (only pixi.js importer; reads state, builds textures via ProceduralAssets, draws 480×270 virtual space)
        │
        ▼
Canvas + React HUD (GameCanvas.tsx, globals.css)
```

Progression and services sit beside the loop:

- `progression.ts` — save v2 categories, migration, merge, upgrades, mode bonuses
- `loot.ts` — candidates, chest rewards, weekly pool substitution
- `items.ts` / `modes.ts` / `weekly.ts` — pure catalogs and weekly validation helpers
- `playerSave.ts` — localStorage cache + Supabase sync queue with conflict protection
- `weeklyChallenge.ts` — server/cache/offline fallback weekly seed
- `weeklyLeaderboard.ts` — queued leaderboard submissions with validation payloads
- `telemetry.ts` — best-effort playtest logging and remote config fetch

## Core modules

| Module | Responsibility |
| --- | --- |
| `rng.ts` | FNV-1a seed hash, Mulberry32, streams (`float`, `int`, `chance`, `pick`, `shuffle`), mode RNG selection, per-floor weekly streams |
| `config.ts` | `GameConfig` defaults and validated remote overrides (player speed, bolt stats, crit, knockback, boss and patterns) |
| `physics.ts` | Pure collision: rect/circle tests, squared-distance circle overlap, axis-separated movement against solids with bounds clamping; no gameplay state imports |
| `roomGenerator.ts` | 22×14 grid of 16px tiles (interpretation of "16×16 tile grid"), `TileType` (FLOOR, WALL_TOP, WALL_FRONT, PIT, DOOR), north wall two-row rule, 5 templates (Open Arena, Cover Hallway, Central Pit, Staggered Cover, Corner Cover), doors/triggers/locks, procedural collision-aware barrels/crates/pillars/tables, navigation-safe spawn points, 2×2 dungeon; re-exports `physics.ts` rect helpers |
| `roomSim.ts` | Authoritative room state: player movement, roll i-frames/fake Z, cover/pits/barrels/tables, doors and lockdown, wave application via `roomWaves.ts`, auto-aim attack via `weapons.ts`/`projectiles.ts`, projectile hit resolution and events, enemy loop, Warden patterns, room clear and run end |
| `weapons.ts` | Data-driven `WeaponDef`, `WeaponDefinitions`, `weaponFromConfig()`, `WeaponController`, `WeaponSystem`, `fireCooldown()`, `FiringPatternSystem` (single/burst/spread/radial/charge/beam/multi) |
| `projectiles.ts` | Pure projectile factory, stepper and hit-test helpers (`createPlayerBolt`, `createEnemyOrb`, `advanceBullet`, bounds, point-rect, circle and rect tests); behavior tags for future pierce/ricochet/explosive/homing/splitting/elemental/chain support |
| `physics.ts` | `pointInRect`, `circleIntersectsRect`, `circlesOverlap`, `moveCircleWithSolids`, `SpatialHash` grid broadphase, `PhysicsSystem`, `CollisionSystem` |
| `lootEvents.ts` | Central `LootDropEvent` (source, position, drop-table id, injected-RNG seed, room context) and drop-table ids |
| `combatTelemetry.ts` | Local non-network combat counters and snapshot: damage, accuracy, kills, damage by weapon, room-clear times, dodges, deaths, prop destruction, loot events |
| `audio.ts` | `AudioManager`: synthesized WebAudio feedback, safe no-op without WebAudio, never changes gameplay state |
| `debugTools.ts` | `buildDebugSnapshot` (FPS, counts, room, player, colliders, AI states, targeting, stats/telemetry) and `isDebugEnabled` (non-production + `?debug=1`) |
| `roomManager.ts` / `runManager.ts` | Room lifecycle states (inactive/entering/active/locked/clearing/cleared) and run lifecycle/restart bookkeeping |
| `AnimationManager.ts` / `Camera.ts` / `EffectsManager.ts` | Pure frame timing/flip helpers, camera shake/integer scale/centering helpers, facade over visual effect lists |
| `InputManager.ts` | Spec-named export of `InputHandler` (pointer multitouch, keyboard, dedicated dodge button, per-pointer ownership) |
| `roomWaves.ts` | Pure wave planning from room spawn points and injected RNG (`planRoomWave`, `instantiateWave`), including boss placement and grunt escorts |
| `combat.ts` | Damage resolution (`base × modifiers × crit`), burn/poison/shock/freeze statuses with CC immunity, knockback impulse/decay |
| `targeting.ts` | `TargetingSystem`: deterministic nearest valid target in weapon range using squared distance; range measured to target edge; tie-break by lowest id; ignores dead, spawning, despawning and non-targetable foes |
| `enemies.ts` | Data-driven `EnemyDef` entries (Basic grunt, Fast grunt, Ranged grunt, Heavy grunt, charger, bloater), `applyEnemyModifiers` elite interface, `EnemyAIState`, `createEnemyState`, `WAVE_PLANS`, `wavePlanFor(seed, roomId, rng?)` |
| `enemyAI.ts` | Pure behavior engine: chase, evasive weaving + circling, ranged reposition/orb fire, charger windup/dash/recover, area fuse/blast; AI lifecycle states; freeze pauses timers and sets stunned |
| `inputHandler.ts` | Anchored lower-left joystick + lower-right attack button, per-pointer ownership, dead zone, normalized analog vector, flick/swipe/keyboard roll, attack held boolean |
| `pixelArt.ts` | `ProceduralAssets.build()`: procedural pixel-art textures drawn to offscreen canvases (no Pixi import) |
| `PixiRenderer.ts` | WebGL stage, nearest-neighbor scaling without antialiasing, integer 480×270 virtual resolution, Y-sorted world layer by foot position, fake-height lift containers, pooled sprites, behavior-driven enemy sprites/telegraphs, effects, controls drawing |
| `effects.ts` | Bounded spark/ring/glow lists (render-only random visuals) |
| `progression.ts` | Five save categories, legacy migration, category-time merge, upgrades, mode bonuses, run records |
| `loot.ts` | Loot candidates, chest rewards, weekly pool substitution, reward application |
| `weekly.ts` | ISO week keys, fallback seed, stage checksums, local validation mirror of SQL |

## Data flow: one frame

1. `requestAnimationFrame` computes clamped `dt` (max 33 ms; simulation clamps to 50 ms).
2. `InputHandler.getSnapshot()` returns normalized `moveX/moveY` and `attackHeld`.
3. `stepRoomCombat` copies the state, decays timers, handles roll/movement through `moveCircleWithSolids`, fires if `attack && fireTimer <= 0` at the `TargetingSystem` nearest valid target, ticks statuses and enemy AI, resolves bullets, locks/spawns/clears rooms (wave plans drawn from the injected RNG) and flags victory or defeat.
4. `GameCanvas` converts events into visual effects, telemetry, chest loot and mode/floor transitions.
5. `PixiRenderer.render()` reads the new state, updates sprites, telegraphs, effects and control visuals, and draws one frame.
6. HUD state updates at ~15 Hz (66 ms), not every frame.

## Rendering

- Virtual resolution: 480 × 270; backing store is `480·s × 270·s` for integer `s` from device pixel ratio and CSS size.
- Pixel textures are generated once and reused; sprites are pooled for bullets, glows, effects and enemy nodes (container, body and shadow reused between waves, capped at 32).
- World actors share one `sortableChildren` container and set `zIndex` to the ground footprint bottom. Fake height (`z`, roll arc, spawn rise, hit hop) moves only lift containers; shadows stay on the ground.
- Touch controls are drawn on a stage-level overlay layer in backing pixels from CSS-pixel visuals.
- Enemy sprite family, tint, scale and telegraphs derive from `ENEMY_DEFS` behavior (`chase`, `evasive`, `ranged`, `charger`, `area`) instead of hardcoded kind checks. Dedicated pixel art per new archetype is still pending.

## Save and cloud architecture

- **Local first.** `playerSave` stores a versioned JSON save in `localStorage` under `shell-and-shadow:player-save:v2`, migrating legacy keys/shapes via `normalizePlayerSave`.
- **Categories:** `unlocked_items` + `discovered_artifacts` (global), and isolated `story_meta`, `tower_meta`, `endless_meta`. Each category has its own `categoryUpdatedAt` timestamp.
- **Conflict protection:** local updates stamp changed categories and bump a revision; merge takes the newer category per timestamp and unions unlock/artifact arrays; the `sync_player_save` SQL RPC accepts only newer client timestamps (or equal time + higher revision) and returns the authoritative row.
- **Weekly challenge:** `weekly_challenges` holds the server seed, fixed pools, floor count, minimum stage time and time window. Clients cache it and fall back to a deterministic offline seed only for local play; leaderboard validation requires the server seed.
- **Leaderboard RPC:** `submit_weekly_score` checks active week, seed match, floor bounds, monotonic floor timings ≥ `min_stage_ms`, duration caps and TS/SQL-matching checksums, then keeps the best run.
- **RLS:** anon can insert telemetry and read active config/challenges/leaderboard; authenticated users read their own `player_save`; writes happen only through security-definer RPCs.
- **No secrets in client code.** Only the publishable anon key is exposed.

## Repository audit (initial master-prompt review)

### Working systems

- Mobile twin-stick controls: anchored joystick, hold-to-fire attack button, multitouch pointer ownership, keyboard fallback, roll on flick/swipe/keys.
- Pure room/dungeon generation with 5 templates, north wall layering, doors, lockdown, clear conditions, destructible barrels, flip-able tables, collision-aware props.
- Room combat: movement collision, roll i-frames + fake Z, auto-aim continuous fire, closest-valid-target selection with range and deterministic ties, bolt projectiles, crits, knockback, status effects, 4 data-driven enemy kinds, Warden patterns, chest loot.
- Rendering: PixiJS v8 renderer, 480×270 integer scaling, Y-sorting, pixel art, effects, controls overlay.
- Modes: Story, Endless and Weekly Tower wired through one loop; floors and weekly stage logging.
- Progression/save: five-category v2 save, legacy migration, merging, upgrades with mode isolation, currency/token records.
- Weekly/Supabase: schema, RLS, RPCs, challenge fetch, local queue/fallback, validation helpers.
- Automated checks: 201 assertions via `npm test` (RNG, rooms, BFS navigation, collision/physics, combat, AI, Milestone 1 room loop/death/restart, saves, weekly fairness, touch controls).

### Incomplete

- Milestone 1 architecture: `TargetingSystem`, `physics.ts`, `ProceduralAssets`, `weapons.ts`, `projectiles.ts`, `roomWaves.ts`, data-driven enemies and injected-RNG wave spawning are in place. Projectile hit resolution and event/damage application still live in `roomSim.ts` (helpers are shared from `projectiles.ts`); `combatSim.ts` is a legacy boss-only simulation kept for type/roll helpers and uses `resolveDamage`, `TargetingSystem`, `weapons.ts` and `projectiles.ts`.
- Enemy behaviors: chase, evasive, ranged, charger and area are implemented; defensive behavior and elite mutations are not.
- New enemy kinds reuse grunt/spitter pixel art with behavior-driven tint/scale/glow; dedicated sprites and distinct death effects are pending.
- Real Android device touch/multitouch/60 FPS testing has not been done; cloud preview has no WebGL.
- HUD/visuals for status effects beyond tint/glow; no dedicated boss-room/status documentation UI.

### Missing (later phases)

- Data-driven weapon catalog, weapon categories, synergies and evolution (Phase 2).
- Elite mutations, secrets/hidden rooms/breakable walls/switch doors (Phase 2).
- Run upgrade selection with rarity tiers (Phase 2).
- Permanent upgrade catalog and headquarters (Phases 3, 6).
- Endless active powers (Rapid Fire, Carpet Bomb, Freeze) (Phase 4).
- Companions (Phase 5).
- Authenticated sign-in UI; schema has not been executed against a live Supabase project in this workspace.

### Technical problems

- `roomSim.ts` is large (~1100 lines) and holds several responsibilities; split projectile/collision/wave modules in future refactors without changing behavior.
- Legacy `combatSim.ts` duplicates some combat concepts; do not extend it for new features.
- Gameplay RNG isolation holds for loot/map/combat; `effects.ts` and `telemetry.ts` still use `Math.random()` for non-gameplay visuals/session ids, which is acceptable and documented.
- Visual/touch verification on a real Android WebView is still needed; cloud preview without WebGL cannot render Pixi.

### Conflicts with the master architecture and chosen migrations

| Conflict | Resolution |
| --- | --- |
| Milestone 1 prompt asks for a 16×16 tile grid; existing rooms use 22×14 tiles at 16px with matching pixel art, renderer and collision | **Keep 22×14 tiles of 16×16 px** as the interpretation of "16x16 tile grid"; changing the room dimensions would require regenerating art, templates and collision tests. |
| Proposed `src/core`, `src/combat`, `src/enemies` folders vs flat `src/game` | Keep existing flat layout and re-exports; enforce the same separation rules. Move only when a module is actually split. |
| Existing weekly RPC/save v2 schema | Preserve and extend with versioned migrations; do not replace tables or change checksum rules without updating TS + SQL together. |
| Existing four-room Story run vs new sequential story stages | Story keeps its 4-room Warden run for now; stage expansion is planned in Phase 4 with mode-isolated saves. |
| Left side 8-direction wording vs analog joystick | Analog 360° joystick with magnitude 0–1 already exceeds the requirement; keyboard retains 8-direction digital movement. |

### Risks

- Save schema changes can break sync/merge: always bump version, migrate and test legacy shapes.
- Weekly determinism is sensitive to RNG draw order: never add or remove draws in sealed/combat/loot streams without updating fairness tests and checksum expectations.
- Rendering changes can desync visuals from collision; keep `z`/lift render-only and ground hitboxes authoritative.
- Mobile performance: keep enemy/bullet/particle counts and per-frame allocations bounded as content grows.

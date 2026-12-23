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
   ├─ targeting.ts        findClosestValidTarget(), aimDirection()
   ├─ combat.ts           resolveDamage(), statuses, knockback
   ├─ enemyAI.ts          behavior engines: chase / ranged / charger / area
   ├─ enemies.ts          data-driven EnemyDef catalog + EnemyState factory
   ├─ roomGenerator.ts    pure rooms, doors, props, dungeon
   ├─ turretPatterns.ts   Warden radial/burst patterns
   └─ rng.ts              injectable Rng streams
        │  RoomCombatState + events
        ▼
PixiRenderer.ts (only pixi.js importer; reads state, draws 480×270 virtual space)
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
| `roomGenerator.ts` | 22×14 grid of 16px tiles, `TileType` (FLOOR, WALL_TOP, WALL_FRONT, PIT, DOOR), north wall two-row rule, 5 curated templates, doors/triggers/locks, collision-aware props, enemy spawn points, 2×2 dungeon |
| `roomSim.ts` | Authoritative room state: player movement, roll i-frames/fake Z, cover/pits/barrels/tables, doors and lockdown, wave spawning, auto-aim attack, projectile movement/collision, enemy loop, Warden patterns, room clear and run end |
| `combat.ts` | Damage resolution (`base × modifiers × crit`), burn/poison/shock/freeze statuses with CC immunity, knockback impulse/decay |
| `targeting.ts` | Deterministic nearest valid target in weapon range using squared distance; tie-break by lowest id; ignores dead, spawning, despawning and non-targetable foes |
| `enemies.ts` | Data-driven `EnemyDef` entries (grunt, spitter, charger, bloater), `createEnemyState`, deterministic wave plans |
| `enemyAI.ts` | Pure behavior engine: chase, ranged orbit + orb fire, charger windup/dash/recover, bloater fuse/blast; freeze pauses timers |
| `inputHandler.ts` | Anchored lower-left joystick + lower-right attack button, per-pointer ownership, dead zone, normalized analog vector, flick/swipe/keyboard roll, attack held boolean |
| `pixelArt.ts` | Procedural pixel-art textures drawn to offscreen canvases (no Pixi import) |
| `PixiRenderer.ts` | WebGL stage, integer scaling, Y-sorted world layer, fake-height lift containers, pooled sprites, telegraphs, effects, controls drawing |
| `effects.ts` | Bounded spark/ring/glow lists (render-only random visuals) |
| `progression.ts` | Five save categories, legacy migration, category-time merge, upgrades, mode bonuses, run records |
| `loot.ts` | Loot candidates, chest rewards, weekly pool substitution, reward application |
| `weekly.ts` | ISO week keys, fallback seed, stage checksums, local validation mirror of SQL |

## Data flow: one frame

1. `requestAnimationFrame` computes clamped `dt` (max 33 ms; simulation clamps to 50 ms).
2. `InputHandler.getSnapshot()` returns normalized `moveX/moveY` and `attackHeld`.
3. `stepRoomCombat` copies the state, decays timers, handles roll/movement, fires if `attack && fireTimer <= 0 && valid target`, ticks statuses and enemy AI, resolves bullets, clears rooms and advances/flags victory or defeat.
4. `GameCanvas` converts events into visual effects, telemetry, chest loot and mode/floor transitions.
5. `PixiRenderer.render()` reads the new state, updates sprites, telegraphs, effects and control visuals, and draws one frame.
6. HUD state updates at ~15 Hz (66 ms), not every frame.

## Rendering

- Virtual resolution: 480 × 270; backing store is `480·s × 270·s` for integer `s` from device pixel ratio and CSS size.
- Pixel textures are generated once and reused; sprites are pooled for bullets, glows and effects.
- World actors share one `sortableChildren` container and set `zIndex` to the ground footprint bottom. Fake height (`z`, roll arc, spawn rise, hit hop) moves only lift containers; shadows stay on the ground.
- Touch controls are drawn on a stage-level overlay layer in backing pixels from CSS-pixel visuals.
- New enemy kinds reuse existing sprite families with tint/scale/telegraph glows until dedicated pixel art is added.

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
- Automated checks: 151 assertions via `npm test` (RNG, rooms, collision, combat, AI, saves, weekly fairness, touch controls).

### Incomplete

- Phase 1 combat architecture: damage/crit/status/knockback and enemy AI are modular, but projectile movement/collision still lives inside `roomSim.ts`; `combatSim.ts` is a legacy boss-only simulation kept for type/roll helpers.
- Enemy behaviors: chase, ranged, charger and area are implemented; defensive/evasive behaviors and elite mutations are not.
- New enemy kinds reuse grunt/spitter pixel art with tint/scale; dedicated sprites and distinct death effects are pending.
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
| Master prompt asks for a 16×16 tile grid; existing rooms use 22×14 tiles at 16px with matching pixel art, renderer and collision | **Keep 22×14** to preserve working gameplay and visuals. Documented; changing it would require regenerating art, templates and collision tests. |
| Proposed `src/core`, `src/combat`, `src/enemies` folders vs flat `src/game` | Keep existing flat layout and re-exports; enforce the same separation rules. Move only when a module is actually split. |
| Existing weekly RPC/save v2 schema | Preserve and extend with versioned migrations; do not replace tables or change checksum rules without updating TS + SQL together. |
| Existing four-room Story run vs new sequential story stages | Story keeps its 4-room Warden run for now; stage expansion is planned in Phase 4 with mode-isolated saves. |
| Left side 8-direction wording vs analog joystick | Analog 360° joystick with magnitude 0–1 already exceeds the requirement; keyboard retains 8-direction digital movement. |

### Risks

- Save schema changes can break sync/merge: always bump version, migrate and test legacy shapes.
- Weekly determinism is sensitive to RNG draw order: never add or remove draws in sealed/combat/loot streams without updating fairness tests and checksum expectations.
- Rendering changes can desync visuals from collision; keep `z`/lift render-only and ground hitboxes authoritative.
- Mobile performance: keep enemy/bullet/particle counts and per-frame allocations bounded as content grows.

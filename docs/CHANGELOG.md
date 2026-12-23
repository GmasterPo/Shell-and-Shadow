# Changelog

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

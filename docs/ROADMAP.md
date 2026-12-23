# Development Roadmap

Status key: `[x]` done, `[~]` partial, `[ ]` not started.
Priority order: core combat and controls → weapons/synergies/evolution → elites/secrets/run upgrades → permanent progression → modes → companions → headquarters → performance polish.

## Phase 1 — Core combat and controls (CRITICAL) — mostly complete

- [x] Left virtual joystick: anchored lower-left, analog 360°, dead zone, clamp magnitude 1, diagonal normalization, keyboard fallback
- [x] Right attack button: anchored lower-right, hold-to-fire, pressed animation, independent pointer ownership
- [x] Dedicated DODGE touch button left of ATTACK, multitouch ownership, configurable roll duration/distance/i-frames/cooldown
- [x] Weapon architecture and firing-pattern system (single active; burst/spread/radial/charge/beam/multi implemented and tested)
- [x] Spatial hash broadphase for projectile-enemy checks
- [x] Room metadata, room validation, secret-room compatibility fields, room/run lifecycle managers
- [x] Centralized loot-drop events and local combat telemetry; dev-only debug overlay
- [x] Enemy AI lifecycle states and elite-ready modifier interface
- [x] Synthesized AudioManager feedback and floating damage numbers
- [x] Continuous closest-enemy auto-target attack in the shared update loop, no cooldown waste without a target
- [x] Independent movement and firing, roll + fire at the same time
- [x] Multitouch, focus-loss reset, pointer cancel, no touch/mouse duplicate attacks
- [x] Pure TypeScript room generator with 5 templates, north wall top/front layering, doors, pits, bridges, props, collision-aware placement, spawn points, dungeon
- [x] Room lockdown, enemy waves, clear/unlock, barriers, barrels, flip-able tables
- [x] Reusable damage system: critical hits, modifiers, knockback (`combat.ts`)
- [x] Status effect foundation: burn, poison, shock, freeze, CC immunity
- [x] Milestone 1 vertical slice: 100 HP / 140 px/s / 10 dmg / 0.35 s / 320 px/s / 350 px tuning, four core archetypes (Basic, Fast, Ranged, Heavy Grunt), `TargetingSystem`, independent `physics.ts`, `ProceduralAssets`, RNG-driven wave selection, death and restart checks (`tests/milestone1.test.ts`)
- [x] Data-driven enemy catalog and behavior engine: chase, evasive, ranged, charger, area (`enemies.ts`, `enemyAI.ts`)
- [x] Boss attack patterns (Warden radial rings and aimed bursts)
- [x] PixiJS v8 renderer, 480×270 integer scaling, Y-sort, fake height, pooled sprites, effects
- [x] Automated checks for RNG, rooms, collision, combat, AI, saves, weekly fairness and controls
- [x] Pure projectile module (`projectiles.ts`) and data-driven `WeaponDef` adapter (`weapons.ts`); room and legacy boss simulations share them. Projectile event/damage resolution stays in the simulations until the Phase 2 multi-projectile weapon catalog
- [x] Pure `roomWaves.ts` wave planner with injected RNG (`planRoomWave`, `instantiateWave`), extracted from `roomSim.ts`
- [~] Dedicated pixel art for fast_grunt/heavy_grunt/charger/bloater and enemy status visuals (behavior-driven tint/scale/glow placeholders now); texture atlases pending
- [x] Evasive enemy behavior (Fast Grunt weaving approach)
- [ ] Split oversized `roomSim.ts` into cohesive pure modules without behavior changes

## Phase 2 — Run variety and signature gameplay (VERY HIGH) — next

- [ ] Data-driven weapon catalog: id, name, rarity, damage, fire rate, projectile speed/behavior, range, special effects, upgrade compatibility, evolution requirements, visuals
- [ ] Weapon categories: pistol, shotgun, automatic, explosive, energy, magic, special
- [ ] Multi-projectile/spread/pierce/bounce/explosive projectile behaviors in the pure projectile system
- [ ] Weapon synergy engine driven by data tables (fire + explosive, lightning + rapid fire, ice + crit, poison + explosive, pierce + ricochet)
- [ ] Weapon evolution system (level/upgrade/synergy/item conditions; meaningful behavior and visual change)
- [ ] Elite enemy mutations (speed, attack speed, split, explosive death, regen, armor, summon, teleport, resistance, enrage) with readable indicators and better rewards
- [ ] Secrets and interactions: hidden rooms, breakable walls, concealed treasure, barrel chains, hazards, destructible cover, switches, secret reward rooms
- [ ] Run upgrade selection: weapon/passive/stat/ability/temporary upgrades with Common → Legendary weighted RNG offers
- [ ] HUD/inventory UI for run upgrades and weapon info
- [ ] Tests: weapon damage, synergies, evolution, mutations, upgrade selection

## Phase 3 — Permanent progression (HIGH)

- [~] Separate permanent and temporary progression rules documented and mode-isolated saves exist
- [ ] Permanent upgrade catalog: starting health, damage, speed, crit chance, crit damage, resources, pickup radius, healing efficiency, weapon availability; scaling costs
- [ ] Account/global progression record separate from Story/Endless/Tower stats; versioned migrations
- [ ] Apply permanent bonuses to run start config; test that they never leak between modes
- [ ] Tests: upgrade costs/effects, save migration into new schema, merge isolation

## Phase 4 — Additional modes (HIGH, after core systems)

- [~] Story mode: 4-room Warden run with practice seed, rewards and records
- [ ] Story stages: sequential stages, difficulty curve, new enemies, boss milestones, achievements
- [~] Endless mode: floor scaling, best floor/currency, elite plan later
- [ ] Endless active powers: Rapid Fire (5% attack speed per active weapon source/duration upgrades, cost 1,500 gold), Carpet Bomb/Strafe room-wide damage (2,500 gold, damage upgrades), Freeze (3s, 3,000 gold, +0.5s duration upgrades, respects CC immunity)
- [~] Weekly Tower: deterministic weekly seed, fixed pools, per-floor checksums, leaderboard RPC, weekly reset; keep mode-independent progression
- [ ] Tests: endless scaling, power costs/effects/CC immunity, weekly reset behavior

## Phase 5 — Companions (MEDIUM-HIGH)

- [ ] Companion catalog and state: attack, defensive, healing, utility, elemental archetypes
- [ ] Companion AI: independent targeting, bounded projectile counts, cheap updates
- [ ] Unlock conditions, rarity, upgrade levels, visual animations
- [ ] Save schema migration for companion data
- [ ] Tests: targeting, cooldowns, mode isolation, save migration

## Phase 6 — Persistent headquarters (MEDIUM)

- [ ] Persistent HQ hub between runs with stations: weapon workshop, training area, companion quarters, research lab, trophy room, challenge board
- [ ] HQ upgrades stored in save with versioned migration
- [ ] Visual progression: rooms, decorations, companions and effects unlock as progression grows
- [ ] HQ renderer/UI separated from gameplay logic
- [ ] Tests: station unlocks, upgrade costs, visual state mapping

## Continuous — Performance, QA and documentation

- [x] Repository docs: README, AGENTS, ARCHITECTURE, ROADMAP, CHANGELOG, GAME_DESIGN
- [x] Dependency-free test runner (`npm test`)
- [ ] Android Capacitor WebView touch/multitouch/performance verification on a real device (not done yet)
- [ ] Object pooling/atlas review and frame-time profiling on mobile
- [ ] Keep docs and this roadmap updated after every completed system

## Immediate next steps after Phase 1

1. Extract projectile spawning/movement/hit resolution into a pure module with a data-driven weapon spec.
2. Add the weapon catalog and multi-projectile patterns while preserving current bolt defaults.
3. Add synergy/evolution data tables and tests before elites and secrets.
4. Add permanent upgrade catalog on top of save v3 migration.

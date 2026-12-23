# Game Design

This document tracks the designed game systems. Items marked *(planned)* are not implemented yet; everything else exists in the code today.

## Core combat loop

- **Movement:** lower-left analog joystick (360°, analog intensity, 15% dead zone, normalized diagonals) or WASD/arrows. Player can move while firing and while rolling.
- **Attack:** hold the lower-right ATTACK button (or `J`). Every cycle `TargetingSystem` finds the closest valid enemy in weapon range, fires toward it and resets the weapon cooldown. Targets are reassessed each cycle and switch when the current target dies, becomes invalid or leaves range. No target means no shot and no cooldown cost. Release stops new shots immediately. Moving never stops because of attacking.
- **Roll:** flick the joystick, swipe the right side of the screen, or Space/Shift. Grants brief invulnerability and a fake-height arc; can flip tables.
- **Targeting:** handled only by `TargetingSystem` (`src/game/targeting.ts`), never inside input or player state.
- **Milestone 1 base stats (all configurable in `config.ts`):** 100 HP, 140 px/sec move speed, 10 damage, 0.35 s fire interval, 320 px/sec projectile speed, 350 px weapon range (measured to the target edge). Bolt radius 3.6.
- **Crits:** 10% chance, ×1.6 damage by default (config-driven, RNG through the mode stream).
- **Knockback:** hits apply a small decaying impulse (28 units/s) to enemies; the Warden is immovable.
- **Status effects (engine ready):** burn/poison deal continuous damage, shock slows, freeze stops movement/AI; freeze respects crowd-control immunity.

## Rooms and environment

- 22×14 tiles at 16px in a 480 × 270 virtual view (north wall uses WALL_TOP above WALL_FRONT). *(Interpretation note: the Milestone 1 prompt says "16x16 tile grid"; the existing game uses a 22×14 room grid with 16×16 pixel tiles, kept to preserve working art, collision and renderer.)*
- Tile types: FLOOR, WALL_TOP, WALL_FRONT, PIT, DOOR. Pits block movement but not projectiles; bridges restore floor over pits.
- Curated templates: Open Arena (`open-arena`, corner pillars), Cover Hallway (`twin-hallway`, flip-able tables), Central Pit (`pit-bridges`), Staggered Cover (`staggered-crates`), plus Corner Cover (`corner-cover`).
- Props: pillars, crates, barrels and tables are placed procedurally per template and seed; crates/pillars/tables give cover, tables flip under roll, barrels are destructible. Placement avoids doorways, spawn points, the player start and keeps every room navigable (checked by BFS tests).
- Doors lock on room entry and unlock when every enemy (or the Warden) is defeated; crossing into an uncleared room spawns its wave. Boss room adds the Hollow Warden plus two grunt escorts.

## Enemies

All stats and behaviors live in `ENEMY_DEFS` (`enemies.ts`); behavior code lives in `enemyAI.ts`.

| Enemy | Behavior | Notes |
| --- | --- | --- |
| Basic Grunt (`grunt`) | Chase | Straight pursuit, contact damage 8, 26 HP, speed 48 |
| Fast Grunt (`fast_grunt`) | Evasive | Weaving fast approach, contact damage 6, 16 HP, speed 86; light cyan tint, smaller sprite |
| Ranged Grunt (`spitter`) | Ranged | Keeps 70–120 distance, strafes, fires aimed orbs (8 dmg), 20 HP |
| Heavy Grunt (`heavy_grunt`) | Charger | Slow tank (70 HP, speed 28); charges in range (≤115), 0.8 s wind-up, 0.5 s dash at 155 speed (18 dmg), 1.6 s recovery; larger red-tinted sprite |
| Charger (`charger`) | Charger | Range ≤130, 0.5 s wind-up, 0.36 s dash at 210 speed (14 dmg), 1.2 s recovery; 32 HP |
| Bloater (`bloater`) | Area | 0.8 s fuse within 46 units, 44-unit blast (16 dmg); 28 HP |
| Hollow Warden | Boss patterns | 900 HP, radial ring volleys and aimed burst volleys from two orbiting turrets |

- Wave plans live in `WAVE_PLANS` and are drawn with the injected RNG passed into `stepRoomCombat` (seeded for practice/Weekly runs, `Math.random` for Story/Endless). The four Milestone 1 archetypes each appear in core plans; charger and bloater remain in extra plans.
- Rendering derives sprite family, tint, scale and telegraphs (ranged charge glow, charger wind-up, area fuse) from `ENEMY_DEFS` behavior.
- Elite mutations *(planned)*: randomized, data-driven, combinable (speed, attack speed, split, explosive death, regen, armor, summon, teleport, resistance, enrage), readable indicators and better rewards.

## Weapons *(planned Phase 2)*

Current build has the default bolt caster. The planned data-driven weapon catalog:

- **Fields:** id, display name, rarity, base damage, fire rate, projectile speed/behavior, range, special effects, upgrade compatibility, evolution requirements, visual config.
- **Categories:** pistol, shotgun, automatic, explosive, energy, magic, special.
- **Projectile patterns:** multi-shot spread, pierce, bounce, explosive area, chaining; target direction is computed first, then the pattern is applied around it. Existing weapon behavior is preserved as the baseline pistol.
- **Synergies (data-driven):** fire + explosive → incendiary explosions; lightning + rapid fire → chain lightning; ice + crit → freezing bursts; poison + explosive → toxic clouds; pierce + ricochet → extended attack chains.
- **Evolution:** triggered by weapon level, passive upgrade, unlocked synergy and/or evolution item. Evolutions change damage, attack behavior, projectile traits, visuals and special effects — not just raw damage.
- **Run upgrades *(planned)*:** weapon upgrades, passives, stat boosts, special abilities, temporary effects and evolution prerequisites with Common / Uncommon / Rare / Epic / Legendary rarities, weighted by the injected RNG.

## Progression

### Run progression *(planned)*

Temporary upgrades, current weapons, run-only resources and bonuses reset each run. Run upgrades use weighted rarity offers.

### Permanent progression (partly implemented)

- Shared unlocks: `unlocked_items`, `discovered_artifacts`.
- Story meta: story embers, upgrades (Vitality +8 HP, Edge +4% bolt damage, Swift +3% move speed), runs completed, best time.
- Endless meta: endless embers, perks (Vigor, Fury, Haste), best floor, total floors, runs.
- Tower meta: tower tokens, best floor/duration/week, per-week records, runs. Tower gets **no** stat bonuses.
- Planned permanent catalog: starting health, damage, speed, crit chance/damage, starting resources, pickup radius, healing efficiency, weapon availability; HQ upgrades; companions; achievements; account-level unlocks.

### Save and sync

- Versioned save (`schemaVersion: 2`) with five categories and per-category update timestamps. Legacy flat saves migrate automatically.
- Local-first with Supabase sync; merge keeps the newer category and unions unlock lists; RPC rejects stale overwrites.
- Save data supports separate global/account, Story, Endless, Weekly Tower and Headquarters records; new categories arrive through versioned migrations.

## Modes

- **Story:** four sealed chambers ending with the Hollow Warden. Practice seed optional; uses `Math.random()` by default.
- **Endless:** procedural dungeon floors with increasing floor count; ends on defeat; tracks best floor and total floors. Planned: scaling enemy density, elites and boss milestones, plus active powers:
  - **Rapid Fire:** +5% attack speed per active weapon source, base 3s duration, base cost 1,500 gold, +0.5s per duration upgrade.
  - **Carpet Bomb / Strafe:** damages all enemies in the active room, base cost 2,500 gold, damage upgrades.
  - **Freeze:** freezes eligible enemies for 3s, base cost 3,000 gold, +0.5s per duration upgrade, respects CC immunity.
- **Weekly Tower Climb:** one server-provided weekly seed, deterministic Mulberry32 per-floor combat and loot streams, fixed weekly item/artifact pools, reproducible rewards independent of player unlocks, server-validated leaderboard with per-floor checksums and weekly reset.

## Loot

- Order: global unlock check (skipped for curated weekly pool) → mode permission → bonuses from the active mode only.
- Chests trigger on room clear; Story/Endless can unlock items/artifacts or grant mode embers; Tower grants tower tokens plus a fixed weekly item/artifact roll.
- Weekly substitutions pick an equivalent item of the same tier and slot without extra RNG draws.

## Companions *(planned Phase 5)*

Archetypes: attack (auto-attacks nearby enemies), defensive (shields/damage reduction), healing (limited heal), utility (pickups/resources), elemental (applies status effects). Each has stats, upgrade levels, unlock conditions, rarity, a unique passive, animations and independent targeting. Bounded projectiles and cheap updates for mobile performance.

## Headquarters *(planned Phase 6)*

Persistent hub between runs with stations: Weapon Workshop, Training Area, Companion Quarters, Research Laboratory, Trophy Room, Challenge Board. The space evolves visually as permanent progression grows (rooms open, equipment/decorations appear, companions roam, research stations and effects unlock). It is a persistent progression space, not a static menu.

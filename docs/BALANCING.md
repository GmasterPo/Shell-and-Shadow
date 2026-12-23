# Balancing

Current Milestone 1 values. All player and weapon values are overridable through `GameConfig` (`src/game/config.ts`), including validated remote overrides. Enemy values live in `ENEMY_DEFS` (`src/game/enemies.ts`).

## Player

| Attribute | Value |
| --- | --- |
| Maximum health | 100 |
| Movement speed | 140 px/sec |
| Collision radius | 7 px |
| Damage immunity after hit | 0.75 sec |
| Dodge duration | 0.32 sec |
| Dodge distance | 56 px (speed curve 1 → 0.58) |
| Dodge i-frames | 0.30 sec |
| Dodge cooldown | 0.62 sec |
| Roll visual z-height | 14 px (visual only) |

## Basic firearm (`bolt-caster`)

| Property | Value |
| --- | --- |
| Damage | 10 |
| Fire interval | 0.35 sec |
| Projectile speed | 320 px/sec |
| Projectile lifetime | 1.5 sec |
| Range | 350 px (player to target edge) |
| Projectile size | 8 × 8 px |
| Radius | 4 px |
| Penetration | 0 |
| Critical chance | 0% |
| Firing pattern | Single shot |
| Knockback | 28 units/sec |

Critical multiplier stays configurable (default ×1.6). Critical hits are supported by the damage system and enabled by config/permanent upgrades.

## Enemy roster (baseline)

| Enemy | Health | Damage | Speed | Behavior |
| --- | --- | --- | --- | --- |
| Basic Grunt (`grunt`) | 30 | 5 | 65 | Chase, contact attack |
| Fast Grunt (`fast_grunt`) | 20 | 4 | 105 | Fast weaving approach, circles at contact range |
| Ranged Grunt (`spitter`) | 25 | 6 | 40 | Keeps 70–120 px, repositions when approached, fires orbs |
| Heavy Grunt (`heavy_grunt`) | 80 | 12 | 35 | Slow charger; 0.8 s wind-up, 0.5 s dash at 155 px/s (18 charge damage), 1.6 s recovery |

Extra prototype archetypes: Charger (32 HP), Bloater (28 HP, area fuse), Hollow Warden boss (900 HP, existing boss room). Elite modifiers are data-driven through `EnemyModifier` and `applyEnemyModifiers`.

## Environment

- Barrels: 14 HP, destructible. Crates: 10 HP, destructible. Tables: flip under roll; bottom-50% cover collision. Pillars: solid, indestructible.
- Room: 22×14 grid, 16×16 px tiles, 352×224 world units inside a 480×270 virtual view.

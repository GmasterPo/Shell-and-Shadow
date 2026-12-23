# Milestones

## Milestone 1 — Core gameplay, combat foundation, dungeon generation and architecture

Status: **implemented and automated-tested; Android device validation pending.**

| Area | Status | Notes |
| --- | --- | --- |
| Player movement, joystick, attack hold, multitouch | Complete and tested | `inputHandler.ts` / `InputManager.ts`; dedicated dodge button added |
| TargetingSystem, continuous fire while moving | Complete and tested | Nearest valid enemy, range check, reacquire on death/invalid |
| Dodge-roll | Complete and tested | Configurable duration, distance, speed, i-frames, cooldown; dedicated button + flick/swipe/keys |
| Base stats and four enemy archetypes | Complete and tested | Values in `config.ts`, `enemies.ts`, `docs/BALANCING.md` |
| Weapon architecture and firing patterns | Implemented and tested (pattern library); only single-shot weapon available | `weapons.ts`: WeaponDef, WeaponController, WeaponSystem, FiringPatternSystem (single/burst/spread/radial/charge/beam/multi) |
| Projectiles, damage, penetration | Complete and tested | `projectiles.ts`, `combat.ts`, `roomSim.ts`; future behavior tags defined |
| Projectile and collision physics | Complete and tested | `physics.ts`: PhysicsSystem, CollisionSystem, SpatialHash used for projectile-enemy checks |
| Enemy AI states and modifiers | Implemented and tested | Idle/searching/pursuing/repositioning/attacking/taking_damage/stunned/dead; `applyEnemyModifiers` |
| Room generation, metadata, validation, templates | Complete and tested | 22×14 tiles at 16×16 px; 5 templates; `validateRoom`, secret-room metadata |
| Props and destruction | Complete and tested | Barrels and crates destructible; tables flip; pillars solid |
| Loot-drop event architecture | Complete and tested (foundation) | `lootEvents.ts`, emitted for enemies, boss and broken props |
| Rendering, procedural assets, helpers | Implemented; visuals not viewed in this workspace | PixiRenderer, ProceduralAssets, AnimationManager, Camera, EffectsManager |
| Feedback, floating damage numbers, audio | Implemented; audio/visual output not verified on device | AudioManager synthesized WebAudio; renderer text pool |
| Combat telemetry and debug tools | Complete and tested (logic); debug overlay dev-only | `combatTelemetry.ts`, `debugTools.ts`, `?debug=1` + non-production |
| RoomManager / RunManager | Complete and tested | Pure lifecycle helpers; roomSim owns the live loop |
| Android device performance/touch validation | Not done | No Android device in workspace; 60 FPS target unverified |
| GitHub push | Not done | No GitHub credentials in workspace; commits are local |

## Later milestones

See [ROADMAP.md](ROADMAP.md). Phase 2 starts with the data-driven weapon catalog built on `weapons.ts`, then synergies, evolution, elites and run upgrades.

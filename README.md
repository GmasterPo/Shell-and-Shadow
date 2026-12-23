# Shell & Shadow: Roguelike

A mobile-first, pixel-art roguelike prototype built with Next.js, React, TypeScript and PixiJS v8.
The player moves with a virtual joystick, holds an attack button to fire at the closest valid enemy, rolls to dodge, clears locked chambers and climbs Story, Endless and Weekly Tower modes.

## Tech stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript** (strict)
- **PixiJS v8** WebGL renderer at 480 × 270 virtual resolution with integer scaling and nearest-neighbor textures
- **Supabase** (`@supabase/supabase-js`) for optional telemetry, live config, player save sync, weekly challenges and leaderboard
- **No test framework dependency**: `npm test` compiles and runs TypeScript checks in Node

## Getting started

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck  # tsc --noEmit
npm test           # compiled headless checks (tests/)
npm run build      # production build
```

Supabase is optional for local play. Provide `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `SUPABASE_URL` / `SUPABASE_ANON_KEY` secrets). Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL editor once to create the tables and RPC functions. Never commit keys or `.env.local`.

## Controls

- **Move**: lower-left virtual joystick (analog, 360°, dead zone) or WASD / arrow keys
- **Attack**: hold the lower-right ATTACK button (or `J`). Auto-aims at the closest valid enemy in weapon range and fires continuously while held
- **Dodge roll**: tap the dedicated DODGE button left of ATTACK, flick the joystick, swipe the right side of the canvas outside the buttons, or press Space / Shift / K

Movement and attack are independent and support two-finger multitouch.

## Modes

- **Story**: four sealed chambers and the Hollow Warden boss. `Math.random()` runs, optional practice seed.
- **Endless**: procedural dungeon floors until the hero falls. `Math.random()` runs.
- **Weekly Tower Climb**: deterministic weekly seed from the server challenge, separate deterministic loot and combat streams, server-validated leaderboard RPC.

## Project layout

```
src/app/          Next.js app shell, layout, global styles
src/components/   GameCanvas: input -> simulation -> renderer orchestration and HUD
src/game/         Pure gameplay modules (no DOM / Pixi): rng, combat, physics (SpatialHash), weapons, projectiles, enemies, enemyAI,
                  targeting (TargetingSystem), roomWaves, roomGenerator, roomSim, roomManager, runManager, loot, lootEvents, items,
                  progression, weekly, modes, effects (EffectsManager), combatTelemetry, debugTools, audio, config,
                  inputHandler/InputManager, AnimationManager, Camera, pixelArt/ProceduralAssets, PixiRenderer, turretPatterns
src/services/     Supabase, telemetry, player save store, weekly challenge, leaderboard
supabase/         SQL schema, RLS and RPC functions
tests/            Headless TypeScript checks (run by scripts/run-tests.mjs)
docs/             Architecture, roadmap, changelog, game design
```

`PixiRenderer.ts` is the only file that imports `pixi.js`; it reads state and never writes gameplay state. `pixelArt.ts` builds textures from canvas data without Pixi through `ProceduralAssets.build()`. `physics.ts` holds shared collision helpers, `TargetingSystem` owns all target selection, and enemy waves use the injected RNG.

## Current status

**Milestone 1 final specification is implemented** with automated checks (273 checks; see [docs/MILESTONES.md](docs/MILESTONES.md) and [docs/BALANCING.md](docs/BALANCING.md)): analog joystick + hold-to-fire attack button, `TargetingSystem` closest-valid-enemy auto-aim with continuous fire while moving, independent `physics.ts` collision, injectable RNG for waves and rooms, base stats 100 HP / 140 px/s / 10 damage / 0.35 s / 320 px/s / 350 px range, four core archetypes (Basic, Fast, Ranged, Heavy Grunt), procedural rooms with Open Arena / Cover Hallway / Central Pit / Staggered Cover (plus Corner Cover) on a 22×14 grid of 16×16 px tiles, PixiRenderer + ProceduralAssets, room lock → wave → clear → unlock → transition, death and restart. Phase 2 (data-driven weapons, synergies, evolution, elite mutations, secrets, run upgrades) is next. See [docs/ROADMAP.md](docs/ROADMAP.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) and [docs/CHANGELOG.md](docs/CHANGELOG.md).

Known limits:

- No sign-in UI yet, so cloud save sync and weekly leaderboard submissions stay local/queued unless an authenticated Supabase session exists.
- Touch controls, multitouch, audio output and 60 FPS performance have **not** been tested on a real Android device in this workspace.
- Visual output and the dev-only `?debug=1` overlay could not be viewed here (cloud preview has no WebGL).
- Texture atlases, full enemy/player sprite-sheet art per spec dimensions, and Android thermal/suspension profiling remain future work; object pooling, spatial hashing and visibility input reset are in place.
- Enemy kinds reuse the grunt/spitter pixel-art families with behavior-driven tint, scale and telegraph glows until dedicated sprites are drawn.
- Cloud previews without WebGL cannot render the Pixi canvas.
- The 16×16 tile request is met as 22×14 tiles at 16×16 pixels (existing grid kept to preserve working art/collision).

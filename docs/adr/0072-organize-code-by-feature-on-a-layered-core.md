# 72. Organize code by feature on a layered core

Date: 2026-09-28

## Status

Accepted

## Context

The player asked for the code to be moved into folders and modules, and left
the method to us. They know Feature-Sliced Design (FSD) from other projects
but were not sure it suits a game.

Before this change:

- `web/src` was mostly flat: about 40 files at the root, with an `ecs/systems`
  folder holding every render system and a `ui/` folder holding every Preact
  widget. One gameplay feature was spread across three places. For example,
  collectibles lived in `collect-events.ts`, `skull-mesh.ts`,
  `ecs/systems/collectible-render.ts` and `ui/score-chip.tsx`.
- The layers ran both ways. `worker-bridge.ts`, the engine boundary, imported
  the leaderboard, minimap, kill banner, life stats and collectibles to push
  frame data into them. `wasm-sync.ts`, the ECS mirror, started zone-growth
  animations.
- `crates/engine/src/engine.rs` was 2,580 lines: every system and nine test
  modules in one file. Six test-only probes sat at the crate root.

The options were:

- Folders by technical type (`systems/`, `ui/`, `state/`). This is what the
  web side already had, and it is the source of the scattering above.
- Strict FSD, with the layers `app/pages/widgets/features/entities/shared` and
  segments `ui/model/lib` inside each slice. A game has no pages, and splitting
  one feature's HUD (a widget) from its render system (a feature) scatters it
  again. Segments add a folder level to slices that hold two to five files.
- Feature slices on a layered core. This is FSD's import discipline without
  its page-oriented layers. It is also how ECS games are usually organized,
  for example Bevy's one plugin per feature, where a plugin holds its
  components, systems and UI together.

## Decision

Feature slices on a layered core, on both sides of the WASM boundary.

**Web (`web/src`)**, four layers. A layer imports only the layers below it:

- `app/`: the composition root. It holds `main.ts` (entry and game loop),
  `frame-events.ts` (hands each worker frame to the features that keep state
  from it), `snapshot-mode.ts`, `ui/` (the Preact root and global tokens) and
  `debug/` (dev-only tools, imported dynamically behind `__DEBUG__`).
- `features/<slice>/`: one gameplay feature per folder, holding its render
  systems, HUD widgets and state together. The slices are players, trails,
  zones, death, kills, collectibles, leaderboard, minimap, lobby, controls,
  bug-report and url-help. Each exposes a public API in `index.ts`. Anything
  outside the slice, `app/` included, imports only from that file. Slices stay
  flat, with no FSD segments; file names already say `*-render`, `*-events`,
  `*.tsx`.
- `core/`: the kernel every feature builds on. `engine/` holds the worker,
  the bridge, the frame layout, the owner grid and the level field. `ecs/`
  holds the `bitecs` world, components, entity and position sync, the snapshot
  loader and the camera target. `scene/` holds the renderer, follow camera,
  sky, depth bias and world-to-screen. `identity/` holds player names and
  colours.
- `shared/`: no game knowledge. It holds URL params, small utilities, the UI
  kit and ambient types.

Only feature slices get barrels. `core/` and `shared/` are imported by file,
so the worker bundle cannot pull main-thread code in through a re-export. Web
tests may import any file.

The two upward dependencies are cut:

- The bridge now keeps only render-side frame state and calls an `onFrame`
  hook. `app/frame-events.ts` does the feature fan-out, in the same order and
  on the same message as before.
- Trail sync and zone sync moved from `core/ecs/wasm-sync.ts` into the trails
  and zones slices; position sync stays in core.

`eslint.config.js` enforces the layers with `no-restricted-imports` regex
patterns, one per layer. A wrong-direction import, or a deep import into
another slice, fails `bun run lint`.

**Rust (`crates/engine/src`)**, idiomatic `name.rs` + `name/` modules:

- `engine.rs` keeps `GameEngine`'s state, the constants, `new` and `tick`, so
  one file still says what runs when.
- Each system is an `impl GameEngine` block in its own file under `engine/`:
  `roster`, `movement`, `capture`, `trail_hits`, `life`, `bots`,
  `collectibles`, `level`, `render`, `snapshot`. Methods the systems call on
  one another are `pub(super)`.
- The inline test modules became `engine/tests/*.rs`, sharing a prelude in
  `engine/tests.rs`.
- `grid`, `trail` and `zone` now live under `territory/`.
- The probes moved to `probes/`. Their test names still match the old filters,
  such as `bot_quality_probe`.
- The collectible tests moved to `collectible/tests.rs`, like the other
  modules.

## Consequences

- The move changes no behaviour. The render-buffer checksum is unchanged
  (`b000789c1fd70eb6` for 20 bots over 2,000 ticks, `6ceb6e30a34afeb7` for 40
  bots over 6,000 ticks). The 308 Rust tests and 41 Chromium regressions pass.
  The worker bundle is byte-identical, and the main bundle grew 0.15 kB.
- Files were moved with `git mv`, so history follows them. The unmerged
  branches `feat/multiplayer` and `fix/wall-steering` touch moved files and
  will need a rebase. Edits to `engine.rs` will have to be re-applied in the
  `engine/` file that now holds that code.
- Found in the move and kept as they were: `app/debug/grid-debug.ts` is
  imported by nothing, and `core/scene/shaders/zone-cutout.*.glsl` are
  referenced by nothing.

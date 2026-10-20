# Architecture

Canonical architecture reference. See [AGENTS.md](../AGENTS.md) for rules and [ADRs](adr/README.md) for decision history.

## Runtime Data Flow

```text
Keyboard / Preact joystick → main.ts → input + tick messages
  → game-worker.ts → Rust Game (WASM via hecs)
    → bot AI, movement, body/trail collisions, polygon capture, render buffers
  → worker reads WASM linear memory, packs numeric frame buffers, transfers them
  → worker-bridge.ts queues changed zones/captures/grid and stores latest frame
  → bitecs render systems → Three.js scene → WebGL canvas
  → UI events → Preact HTML overlay
```

- **Tick Scheduling:** Main thread drives ticks via `requestAnimationFrame` (at most 2 unanswered ticks in flight, ADR 18).
- **Worker Simulation:** Worker owns WASM simulation off the main thread; continues ticking while the human is dead (ADR 43).
- **Snapshot Mode:** Debug path rendering saved JSON fixtures without launching the worker.
- **Online Mode (`?online`, ADR 129):** the worker's frames come from a server room (`core/net/`) instead of WASM; same layout, own player swapped to id 1 and placed first.

## Engine & Simulation Boundary
- **Rust Core:** `crates/engine/src/engine.rs` owns authoritative 2D physics using `hecs`. Systems are separated one per file under `engine/` (ADR 72).
- **Territories & Trails:** Territory is polygon-first plus grid cell ownership. Trails have physical width.
- **Physics:** Players are solid discs of equal mass that push each other (ADR 48). The field boundary is a convex sliding wall (ADR 47). Neither body contact nor wall contact kills.
- **Collectibles:** Static pickups (skulls on death, coins scattered on kills across 15% of cells, ADR 71, 73–75, 80). Collected on touch or by enclosing in a capture.
- **Level Outlines:** SVG level assets sampled once, scaled by worker, validated by Rust (ADR 66). Default is circular.
- **WASM Boundary:** `crates/engine/src/lib.rs` exports wasm-bindgen `Game` API.

## Buffer Ownership & Rendering
- **Linear Memory:** `render_buffer.rs` writes flat numeric arrays into WASM memory.
- **Zero-Copy Worker Reads:** Worker reads memory views via typed arrays, repacking into `ArrayBuffer`s for `postMessage` transfer. Shared layout defined in `web/src/core/engine/frame-layout.ts`.
- **Dirty Semantics:** `grid_dirty()` and `zone_dirty(idx)` consume update signals. Zones are re-offered periodically to prevent dropped updates (ADR 42).
- **Scene Mirror:** Main thread mirrors render state in `bitecs`; Three.js projects 2D coordinates to 3D.
- **UI:** Preact renders HTML overlays via event-driven signals, decoupled from simulation ticks.

## Code Organization (ADR 72)
Web layers are strictly ordered: `app → features → core → shared`. Enforced by ESLint.

```text
crates/engine/src/
  lib.rs            wasm-bindgen exports (Game)
  engine.rs         GameEngine state and tick orchestrator
  engine/           Per-system implementations (movement, capture, trail_hits, life, bots, collectibles, render, roster, level, snapshot)
  territory/        grid index, trails, zone polygons
  bot.rs            Bot AI and raycast hunting
  collectible.rs    Collectible kinds, lifetimes, and pickup rules
  probes/           Diagnostic and performance test harnesses

web/src/
  app/              Entry (main.ts), frame loop, snapshot mode, root UI, debug tools
  features/<slice>/ Autonomous gameplay slices (players, trails, zones, death, kills, collectibles, leaderboard, minimap, lobby, levels, globe, controls)
  core/             Engine bridge/worker, bitecs ECS mirror, Three.js scene, player identity, world countries (geo), ads and player storage (platform)
  shared/           Config (URL params), utilities, UI primitives (no game logic)
```

## Cross-Origin Isolation (COI)
- Uses standard transferable ArrayBuffers; does not require SharedArrayBuffer.
- COOP/COEP headers are disabled by default (ADR 27). Enable with `COI=1 bun run dev` or `COI=1 bun run build:deploy`. Handled by `web/scripts/coi.mjs`.

## Game Server (ADR 128)
- `crates/server/`: native Rust (`tokio` + `axum`) running `GameEngine` per room at a fixed 20 Hz.
- `/play` WebSocket: JSON control messages (`protocol.rs`), binary delta frames (`wire.rs`; keyframe on join).
- `lobby.rs` seats a player in the busiest room near its rating; rooms hold up to 10, humans only for now (bot fill off, ADR 132).
- `auth.rs` checks Firebase ID tokens (guests when no project is set); `meta.rs`/`store.rs` grade each life.
- `/healthz` (region ping, CORS open) and `/metrics`.

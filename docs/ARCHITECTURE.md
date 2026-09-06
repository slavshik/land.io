# Architecture

## Active browser runtime

1. `web/src/main.ts` creates the game worker, schedules frames and forwards input.
2. `web/src/game-worker.ts` initializes the Rust `Game` WASM API and advances
   simulation. `crates/engine/src/engine.rs` owns the `hecs` world; components,
   grid, trails, polygon zones, bot logic and pathfinding live beside it.
3. `crates/engine/src/lib.rs` exposes the API and pointer/length accessors.
   `render_buffer.rs` writes flat render data in WASM linear memory.
4. The worker reads typed array views of that memory, copies frame data into
   separate buffers and transfers them through `postMessage`. This is not
   shared WASM memory between the worker and main thread.
5. `worker-bridge.ts` receives frames and accumulates pending zone/grid updates.
   `web/src/ecs/systems/` mirrors render state with `bitecs` and updates Three.js
   geometry, camera and debug views. Preact provides DOM overlays and input UI.

Simulation coordinates are 2D; projection into Three.js is a renderer concern.
Dirty flags avoid unnecessary zone/grid work. WASM memory growth can invalidate
views; transferring an ArrayBuffer detaches it from the sender. Preserve these
contracts when changing buffer layouts or worker messages.

## Snapshot rendering

The snapshot path in `snapshot-mode.ts` skips the worker and loads saved JSON through
`ecs/systems/snapshot-loader.ts`. Playwright fixtures exercise deterministic
geometry rendering; they do not establish correctness of live simulation.

## Server and deployment

`server/` is the Nakama TypeScript/Docker input relay for multiplayer.
`web/src/net/` batches client inputs and receives broadcasts; the worker maps
network IDs to local engine IDs and advances the simulation. Late join uses
snapshots. Keep binary protocol layouts aligned with `server/src/protocol.ts`,
`web/src/net/protocol.ts`, and `crates/engine/src/protocol.rs`.
The Nakama runtime expects broadcast payloads as ArrayBuffer or string. The frontend builds with Vite and a locally generated wasm-pack package.
The deployment workflow publishes static assets through Cloudflare. See the
workflow and `wrangler.jsonc` for deployment configuration.

The source API is authoritative. Early proposals in `docs/DECISIONS.md` describe
superseded Canvas2D and main-thread designs and are retained as history.

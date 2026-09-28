# Architecture

See [AGENTS.md](../AGENTS.md) for repository conventions and commands, and the
[ADR index](adr/README.md) for the decisions behind this implementation.

## Runtime data flow

```text
Keyboard / Preact joystick → main.ts → input + tick messages
  → game-worker.ts → Rust Game (WASM)
    → bot AI, movement, body/trail collisions, polygon capture, render buffers
  → worker reads WASM memory, packs numeric frame buffers, transfers them
  → worker-bridge.ts queues changed zones/captures/grid and stores latest frame
  → bitecs render systems → Three.js scene → WebGL canvas
  → UI events → Preact HTML overlay
```

The main thread drives ticks through requestAnimationFrame, allowing at most two
unanswered ticks. The worker owns WASM and runs the simulation off the main
thread. The simulation continues while the human is dead. Snapshot mode is a
separate debugging path that renders saved JSON without starting the worker.

## Engine and boundary

`crates/engine/src/engine.rs` owns the authoritative 2D simulation using `hecs`.
Territories are polygons plus grid ownership; trails have width and per-cell
ranges. The field is a convex polygon. Players are equal-mass discs that push
one another; field and body contact do not kill, but trails still do.
Collectibles (`collectible.rs`), such as the skull a death drops, are light
bodies that players knock about and pick up for score; the renderer draws them
from a flat buffer with a one-tick pickup-event buffer beside it.

Levels supply their field through an SVG asset (`web/src/level-field.ts`).
The browser samples its closed outline once; the worker scales it to the
grid and Rust validates it. The accepted outline drives both collision and the
3D fence, ground, and minimap. The default asset is circular; see
[Level fields](LEVEL_FIELDS.md) for authoring and current shape restrictions.

`crates/engine/src/lib.rs` exports the wasm-bindgen `Game` class. Its API includes
`set_target_angle(angle)`, `tick(dt)` (seconds), `add_bot()`, and `respawn()`, plus
pointer/length accessors for players, trails, zones, captures, grooves, and grid
ownership. Use that source as the API reference rather than a duplicate signature
list in documentation.

## Buffer ownership and rendering

`render_buffer.rs` writes flat arrays into WASM linear memory. The worker reads
these through typed array views, refreshing views when memory changes. Those
reads are zero-copy; the complete worker-to-main-thread path is not. The worker
packs data into frame buffers and transfers ArrayBuffers with `postMessage`.
`web/src/frame-layout.ts` defines the shared player-header layout.

`grid_dirty()` and `zone_dirty(idx)` consume update signals. The bridge queues
zone and capture updates until the renderer applies them, and the engine
periodically re-offers zones to recover from missed updates (ADR 42). Keep these
semantics when changing buffering or frame scheduling.

The main thread mirrors render state in `bitecs`; Three.js maps 2D coordinates
into the 3D scene. Preact supplies the HTML overlay, with event-driven or
throttled updates rather than a UI rerender for every tick.

## Cross-origin isolation

The existing worker uses transferable buffers and does not require
SharedArrayBuffer. COOP/COEP headers are optional and off by default (ADR 27).
From `web/`, `COI=1 npx vite` or `COI=1 npx vite preview` enables them locally;
`COI=1 bun run build:deploy` emits the corresponding asset headers. The flag
parser lives in `web/scripts/coi.mjs` and is shared with the deployment step.

Isolation enables SharedArrayBuffer and finer browser timing, but `require-corp`
can block third-party platform SDK resources. Verify target-platform support
before enabling it by default or introducing shared-memory transport.

## Server scaffold

`server/src/index.ts` is a Nakama TypeScript match handler that tracks players
and broadcasts inputs. `server/docker-compose.yml` runs Nakama and CockroachDB.
The browser currently runs its local Rust simulation; sharing the Rust core with
an authoritative multiplayer server remains an architectural direction, not a
completed integration.

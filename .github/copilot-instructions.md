# Copilot Instructions

## Build, test, and lint commands

### Rust / WASM engine (`crates/engine`)
- Build WASM package used by web app: `cd crates/engine && wasm-pack build --target web --out-dir pkg`
- Build Rust crate directly: `cargo build -p paper-io-engine`
- Run Rust tests: `cargo test -p paper-io-engine`
- Run a single Rust test: `cargo test -p paper-io-engine <test_name>`
- Convenience target from repo root: `make wasm`

### Web app (`web`)
- Install dependencies (CI uses Bun): `cd web && bun install`
- Start dev server: `cd web && bun run dev`
- Build production bundle: `cd web && bun run build`
- Lint TypeScript: `cd web && bun run lint`
- Format sources: `cd web && bun run format`
- Convenience target from repo root (build WASM + run Vite): `make dev`

### Current test coverage surface
- There are currently no JavaScript/TypeScript test scripts configured in `web/package.json`.

## High-level architecture

1. `crates/engine/src` is the gameplay core and owns authoritative game state.
   - `engine.rs` runs the simulation tick pipeline (bot AI, movement, self/trail collisions, capture, zone cuts, render buffer update).
   - `grid.rs`, `trail.rs`, `zone.rs`, and `geometry.rs` implement territory logic and spatial queries.
   - Rust gameplay entities are ECS-based via `hecs` (`components.rs`).
2. `crates/engine/src/lib.rs` is the wasm-bindgen boundary.
   - Exposes a `Game` API to JS.
   - Exposes pointer/length accessors for shared buffers (players, trails, zones, grid).
3. WASM-to-web rendering uses zero-copy typed array reads.
   - Rust writes flat arrays in `render_buffer.rs`.
   - JS reads `memory.buffer` in `web/src/main.ts` and `web/src/ecs/systems.ts`.
4. Web runtime is rendering/input orchestration, not simulation.
   - `web/src/main.ts`: requestAnimationFrame loop, input forwarding to WASM, ECS sync pipeline.
   - `web/src/ecs/*`: `bitecs` mirror of render state.
   - `web/src/renderer.ts`: Three.js mesh/camera/scene updates from synchronized state.

## Key repository conventions

- Keep all game rules and simulation decisions in Rust; TypeScript is for rendering, input, and UI wiring.
- Keep wasm-bindgen exports centralized in `crates/engine/src/lib.rs`; internal Rust modules stay wasm-bindgen-free.
- Treat Rust coordinates/data model as strictly 2D (`x`, `y`, `f32`); Three.js mapping to 3D happens only on the web side.
- Preserve the flat-buffer bridge contract (no serde/JSON transport in the game loop path).
- Respect incremental update signals:
  - `grid_dirty()` gates grid uploads.
  - `zone_dirty(idx)` gates per-player zone polygon uploads.
- Trail/zone behavior is polygon-first:
  - Trail waypoints are collinear-optimized (`trail.rs`).
  - Capture unions trail + zone polygon, then cuts overlapping enemy zones (`engine.rs` + `zone.rs` + `geometry.rs`).
- Project knowledge flow is documented:
  - Record significant architectural decisions as ADRs in `docs/adr/` (`adr new "Title"`, Nygard template).
  - Keep progress/blockers in `docs/STATUS.md`.
  - Use `CLAUDE.md` as the primary project-specific assistant context.
- For algorithm parity, reference the legacy implementation in `../paper-io-legacy/` (extract algorithms, not framework patterns).

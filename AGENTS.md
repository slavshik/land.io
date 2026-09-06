# Working in Paper.io

## Start here
- Read `README.md` for setup, `docs/STATUS.md` for current work, and
  `docs/ARCHITECTURE.md` for runtime boundaries. `docs/DECISIONS.md` is historical
  and append-only; later decisions supersede earlier ones.
- Inspect `git status --short` before editing. Preserve unrelated local work.
- Keep changes focused on the requested outcome. Do not deploy, publish, or
  regenerate visual baselines unless the task calls for it.

## Runtime and ownership
- `crates/engine/src`: authoritative 2D simulation in Rust (`hecs` ECS).
  Gameplay, collisions, territory and bot decisions belong here.
- `crates/engine/src/lib.rs`: wasm-bindgen API; `render_buffer.rs`: flat render
  buffers. Coordinate changes to layouts with their TypeScript consumers.
- `web/src/game-worker.ts`: owns WASM and copies render data into transferable
  buffers. `worker-bridge.ts` receives frames on the main thread.
- `web/src/ecs/systems/`: Three.js rendering and render-state synchronization;
  `web/src/ui/`: Preact overlay. Keep simulation out of UI/render code.
- `server/`: Nakama multiplayer input relay; `web/src/net/` owns client
  networking. Keep binary opcodes and layouts aligned across Rust, web and server.

## Commands (repository root)
- First checkout: `make setup`, then `cd web && bunx playwright install chromium`.
- Development: `make dev`. Multiplayer: `make install`, `make build-server`,
  `make server-up`, then `NAKAMA=1 make e2e`.
- Default verification: `make check` (Rust tests, WASM, lint, types, web build).
- Rendering/worker/input changes: also `make e2e`.
- Performance work: `make perf`; compare on the same hardware/browser.
- Focused Rust test: `cargo test --workspace --locked <test_name>`.
- Intentional visual updates: `make e2e-update`; inspect every changed image.
- Use Bun and `web/bun.lock`. Build WASM before dependency installation because
  `paper-io-engine` is a local generated package. Never edit `pkg/` or `dist/`.

## Implementation and verification
- Keep wasm-bindgen exports in `lib.rs`, internal modules plain Rust, and game
  coordinates 2D. Avoid allocations and panic paths in simulation hot loops.
- WASM memory growth invalidates views; respect dirty flags and transferable
  buffer ownership. Check both producer and consumer when changing messages.
- For gameplay fixes, add a Rust regression test for the affected module.
  For visual bugs, use the snapshot fixtures and existing Playwright helpers.
- Do not silence checks or replace snapshots merely to obtain a pass. Report
  existing failures separately, with reproduction commands.
- Append significant architectural decisions to `docs/DECISIONS.md`; update
  `docs/STATUS.md` when progress or blockers change. Keep guidance factual.
- Finish with what changed, checks run and their results, and remaining limits.
  Never claim tests ran if tooling, permissions, or downloads prevented them.

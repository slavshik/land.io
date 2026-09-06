# Paper.io

Territory conquest game with a Rust/WASM simulation, Three.js renderer and
Preact UI. Simulation runs in a Web Worker; the main thread renders transferred
frame data. `server/` contains the Nakama multiplayer input relay.

## Setup

Install Rust stable (Cargo on PATH), the `wasm32-unknown-unknown` target,
`wasm-pack`, Bun 1.3.11 and Node.js 22. Git LFS is needed for screenshot assets.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
git lfs pull
make setup
cd web && bunx playwright install chromium
```

`make setup` builds the local WASM package before installing web dependencies
with the committed `web/bun.lock`. Keep `Cargo.lock` and `web/bun.lock` in version
control. The old binary `web/bun.lockb` is legacy; use the text lockfile.

For multiplayer, run `make install`, `make build-server`, and `make server-up`
(Docker required), then `NAKAMA=1 make e2e`. Multiplayer tests skip unless
`NAKAMA` is set. `make server-down` stops the backend.

## Daily work

| Command (repo root) | Purpose |
| --- | --- |
| `make dev` | Build WASM and start Vite on the network |
| `make check` | Rust tests, WASM build, ESLint, TypeScript, production build |
| `make e2e` | Build and run Chromium visual tests |
| `make e2e-update` | Explicitly regenerate visual baselines for review |
| `make perf` | Build and run FPS, memory and battery benchmarks |
| `make help` | Show common commands |

Re-run `make wasm` after Rust edits; Vite watches web sources. Browser tests use
a fresh preview server on port 4173, which must be free. Linux CI uses
SwiftShader while macOS uses Metal, so inspect rendering differences before
changing baselines. Failure reports live in `web/playwright-report/` and
`web/test-results/`; CI uploads these as artifacts.

CI runs Rust tests, lint, typechecking, a production build and the full Chromium
suite (including performance tests). The Rust suite currently has four protocol tests; gameplay regression coverage
remains a follow-up.

Deployment is a separate workflow in `.github/workflows/deploy.yml`, triggered
by pushes to main or manually, using Cloudflare secrets. It currently runs
independently of CI; configure required checks before merging to main. Local
verification commands do not deploy.

Start agent work with [AGENTS.md](AGENTS.md). See [architecture](docs/ARCHITECTURE.md),
[current status](docs/STATUS.md) and the append-only [decision log](docs/DECISIONS.md).

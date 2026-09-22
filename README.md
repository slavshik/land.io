# Paper.io Remake

3D territory conquest game. Rust WASM engine + Three.js renderer + Nakama multiplayer.

## Tech Stack

- **Engine:** Rust → WebAssembly (game logic, physics, AI, pathfinding)
- **Renderer:** Three.js (WebGL2)
- **Server:** Nakama (real-time multiplayer, matchmaking, auth)
- **Client:** TypeScript + Vite

## Architecture

```
WASM Game Core (Rust)
├── Client: Three.js 3D renderer + Web Worker
└── Server: Nakama (TypeScript match-handler scaffold)
```

## Dev

Prerequisites: rustup (uses `rust-toolchain.toml`), wasm-pack 0.15.0, Bun, and
Node.js/npm. Build the WASM package before installing the web dependencies.

```bash
# Client, from the repository root
rustup toolchain install
cargo install wasm-pack --locked --version 0.15.0
make setup
make dev

# Optional server scaffold (requires Docker Compose)
(cd server && bun install && bun run build && docker compose up)
```

## Multiplayer

The Nakama server only relays inputs. Every client runs the same WASM engine on
the same inputs, so the simulation has to stay deterministic. Docker is required.

```bash
make install        # web dependencies plus the server's
make build-server   # tsc bundles server/src into server/build/index.js
make server-up      # CockroachDB + Nakama 3.24 in the background
make dev            # open http://localhost:5173/?mp
```

- `?mp` (or `?multiplayer`) joins an open-field match with room, or creates one
  if none has room. The match ID is logged to the console as `[MP]` and exposed
  as `window.__mp.matchId`. Join a specific match with `?mp&matchId=<id>`. Add
  `&bot` to let the bot AI steer the local player. `serverHost`/`serverPort`
  point the client at another Nakama server.
- By default the client connects to the page's own origin. Vite dev and preview
  proxy `/v2` and `/ws` to `localhost:7350`, so LAN, Tailscale and ngrok
  (`make tun`) URLs all work without extra configuration.
- Ports: 7350 is the HTTP/WebSocket API, 7351 the Nakama console (default login
  `admin`/`password`), 7349 gRPC, and 26257/8090 CockroachDB.
- `server/build` is mounted into the container. After editing `server/src`, run
  `make build-server && make server-restart`. `make server-down` stops the stack.
- `NAKAMA=1 make test-e2e` runs the `multiplayer*.spec.ts` browser tests against
  a running server. Without `NAKAMA` they are skipped, and CI does not run them.

## Working with coding agents

[AGENTS.md](AGENTS.md) is the shared guide for all coding agents. It contains
setup and validation commands, architecture, coding conventions, and the ADR
workflow. Start an agent in the repository root and have it read that file if
its tool does not discover it automatically.

`CLAUDE.md` and `.github/copilot-instructions.md` point to the same guide for
existing integrations. Keep project instructions in `AGENTS.md` so they stay
consistent across tools. Claude Code, Claude Flow, MCP servers, and external
knowledge-sync agents are optional; local agent state is not required to work
on the project.

## Tailscale development

Run `make tailscale` to build WASM and serve the game on this machine's Tailscale
IPv4 address. Open the printed URL on an iPad or other device connected to the
same tailnet. Tailscale must already be connected; this does not enable Funnel.
Override the port with `make tailscale PORT=9000`, or the CLI location with
`TAILSCALE=/path/to/tailscale`.

## Running several projects

`make dev`, `make lan`, `make tailscale`, and `make preview` use the portable
[make/vite.mk](make/vite.mk) targets. If the preferred port is occupied, Vite
chooses the next available one. Use the URL Vite actually prints; the requested
port is only a starting point. Existing servers are left running.

- Development: `make dev PORT=9000` (default 5173).
- Tailscale: `make tailscale PORT=9000` (same fallback behavior).
- Preview: `make preview` rebuilds WASM and the web bundle before serving it
  (default 4173, override with `PREVIEW_PORT=9000`).

To reuse this in another project, copy `make/vite.mk`, remove the overlapping
dev/lan/tailscale/preview recipes, and include it from that project's Makefile:

```make
.DEFAULT_GOAL := help # Keep your existing default target.
VITE_DIR := .        # Use web for a nested frontend.
include make/vite.mk

# Keep project-specific prerequisites, e.g.:
preview: build
```

The fragment requires an installed local Vite and uses `npx --no-install vite`;
set `VITE` to override the runner. It explicitly disables strict port handling
for these interactive commands, even if the Vite config enables it. Automated
tests should retain a known URL rather than silently attach to a different port.

Create parallel task worktrees in `.worktrees/<task-name>/` under the primary
checkout. See [Working in Git worktrees](docs/WORKTREES.md) for
dependency installation, separate build outputs, and dev/preview/test ports.

## Target Platforms

Web (standalone) · Yandex Games · Facebook Instant Games · Telegram Mini Apps · CrazyGames/Poki

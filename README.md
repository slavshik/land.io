# Land.io

A Paper.io-style 3D territory conquest game, played at
[slavshik.me/games/land.io](https://slavshik.me/games/land.io/). Rust WASM engine + Three.js renderer + Nakama multiplayer.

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

## Autoplay

Add `?autoplay` to the game URL to let bot AI steer your player while the camera
follows it, for example `http://localhost:5173/?autoplay&bots=10`. Use
`?autoplay&bots=0` to watch it expand alone. The field is circular by default;
add `&field=square` to use the square walls. Autoplay starts moving immediately,
hides the joystick, ignores movement keys, and uses automatic bot respawns.
Remove `autoplay` and reload to play manually. Use the actual port printed by
`make dev`.

Field outlines come from SVG level assets; see [Level fields](docs/LEVEL_FIELDS.md)
to author a different arena. The current engine accepts closed convex outlines.

## Working with coding agents

[AGENTS.md](AGENTS.md) is the shared guide for all coding agents. It contains
setup and validation commands, architecture, coding conventions, and the ADR
workflow. Start an agent in the repository root and have it read that file if
its tool does not discover it automatically.

`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, `.cursorrules`,
`.windsurfrules`, `.clinerules`, and `.agents/` point to the same guide or
provide project skills for their respective tools. Keep project instructions in
`AGENTS.md` so they stay consistent across tools. Claude Code, Claude Flow,
MCP servers, and external knowledge-sync agents are optional; local agent
state is not required to work on the project.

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

Web (standalone) · Android ([`android/`](android/README.md)) · iOS ([`ios/`](ios/README.md)) · Yandex Games · Facebook Instant Games · Telegram Mini Apps · CrazyGames/Poki

## Credits

Star map (`web/public/textures/stars.jpg`): "Stars + Milky Way" by
[Solar System Scope](https://www.solarsystemscope.com/textures/), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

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
└── Server: Nakama (Go runtime + match handler)
```

## Dev

```bash
# Client
cd web && npm install && npm run dev

# Server (Docker)
cd server && docker compose up
```

## Tailscale development

Run `make tailscale` to build WASM and serve the game on this machine's Tailscale
IPv4 address. Open the printed URL on an iPad or other device connected to the
same tailnet. Tailscale must already be connected; this does not enable Funnel.
Override the port with `make tailscale PORT=9000`, or the CLI location with
`TAILSCALE=/path/to/tailscale`.

## Target Platforms

Web (standalone) · Yandex Games · Facebook Instant Games · Telegram Mini Apps · CrazyGames/Poki

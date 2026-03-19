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

## Target Platforms

Web (standalone) · Yandex Games · Facebook Instant Games · Telegram Mini Apps · CrazyGames/Poki

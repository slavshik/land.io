# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## General

Use `bun` as the package manager and runtime for all operations (install, run, exec, test, etc.) instead of `npm`, `yarn`, `npx`, or `node`.

## Build Commands

Run `make help` from the repo root to see all available targets. Common ones:

```bash
make install        # Install all JS deps (web/ + server/)
make wasm           # Build WASM package
make dev            # Rebuild WASM + start Vite dev server
make build          # Full production build (WASM + web bundle)
make build-web      # Web bundle only
make build-server   # Compile server TypeScript
make lint           # ESLint on web/
make format         # Prettier on web/
make check          # Fast Rust type-check (no WASM output)
make test           # All Playwright tests
make test-e2e       # E2E tests only
make test-perf      # Performance benchmarks
make server-up      # Start Nakama + CockroachDB (docker compose)
make server-down    # Stop Nakama + CockroachDB
make server-restart # Restart Nakama (reload server code)
make ci             # Full local CI pipeline (install → build → lint → test)
make clean          # Remove build artifacts
```

Multiplayer tests require a running Nakama server and the `NAKAMA=1` env var:

```bash
NAKAMA=1 make test                                                          # All tests including multiplayer
NAKAMA=1 bunx playwright test tests/e2e/multiplayer-bot-sync.spec.ts       # Single test
```

## Architecture

Paper.io territorial conquest game. Three layers:

**Rust WASM** (`crates/engine/`) — ALL game logic: grid, trails, zones, collisions, bot AI, physics. Deterministic 60Hz fixed timestep. Exposes flat f32/u8 arrays via pointers for zero-copy JS reads.

**Web Worker** (`web/src/game-worker.ts`) — Runs WASM, builds frame data (player headers + trail/zone/groove buffers), transfers to main thread via Transferable ArrayBuffers. Handles both single-player ticks and multiplayer lockstep advance/predict.

**Main Thread** (`web/src/main.ts`) — Three.js rendering, ECS sync pipeline (bitecs), input handling (`src/input/`), UI (Preact). Three game modes routed from entry point:
- Single-player: direct worker tick loop
- Multiplayer: `src/net/multiplayer.ts` — Nakama WebSocket + lockstep
- Snapshot: `src/snapshot-mode.ts` — JSON state render (debug)

### Frame Pipeline (every rAF)

1. Input → angle sent to worker (or buffered for network)
2. Worker: `apply_input()` + `tick_fixed()` in WASM
3. Worker extracts frame: 13-float headers per player + trail/zone/groove Float32Arrays
4. Main thread ECS sync: `entitySync → wasmSync → trailSync → zoneSync → deathDetection`
5. Render systems: `cubeRender → trailRender → zoneRender`

### Multiplayer Data Flow

```
Client input → buffer per-tick angles → OP_INPUT_BATCH to server (batched 60Hz)
Server (Nakama 20Hz) → collects per-player queues → OP_INPUTS_BROADCAST to all
Remote client → queues inputs per player → pops one per sim tick in netAdvance
```

Deterministic lockstep: all clients run same WASM engine with same inputs. Client prediction runs 1-6 ticks ahead with local input. Late-joiners receive snapshot from authority player.

### Key ID Mapping (Multiplayer)

- Network IDs: assigned by server incrementally (1, 2, 3...)
- Engine IDs: assigned locally by WASM (1-based)
- `networkToEnginePlayerId` Map in worker translates between them
- After snapshot restore, mappings are rebuilt from join_ack player list

## Conventions

### Rust
- No `unwrap()` in game loop — use `Option`/`Result`
- All public API via `wasm-bindgen` in `lib.rs` only
- `f32` for coordinates. Flat arrays for JS communication (no serde/JSON in hot path)
- Keep allocations out of tick loop. Pre-allocate buffers.
- ECS: hecs crate. Components: Transform, Steering, PlayerState, Trail, Zone + markers (HumanPlayer, BotPlayer, BotAI)

### TypeScript
- No game logic in JS — if it computes, it belongs in Rust
- Renderer reads WASM memory via `new Float32Array(memory.buffer, ptr, len)`
- UI: Preact + HTML overlay. Updates on events, NOT every frame.
- Signals (`@preact/signals`) for reactive state (joystick direction, game pause)
- ECS: bitecs library for render-side entity management

### Multiplayer Protocol (Binary)
- `OP_INPUT_BATCH (0x04)`: client→server `[count:u8, (tick:u32LE, angle:f32LE)...]`
- `OP_INPUTS_BROADCAST (0x05)`: server→clients `[tick:u32LE, pCount:u8, (pid:u8, iCount:u8, (tick:u32LE, angle:f32LE)...)...]`
- `OP_SNAPSHOT (0x03)`: server→client `[tick:u32LE, json_bytes...]`
- JSON opcodes 12-15: events, join_ack, snapshot request/response

## Server

Nakama 3.24.2 via Docker (`docker-compose.yml` at repo root). Server code in `server/src/` (index, match-handlers, opcodes, protocol, rpc, types) compiles to single `build/index.js` (goja JS runtime requires `outFile`). CockroachDB for persistence. Server is a thin relay — no physics, just validates angles and broadcasts input queues.

**Nakama goja quirk:** `dispatcher.broadcastMessage` data must be `ArrayBuffer` or `string`, not `Uint8Array`. Use `toArrayBuffer()` helper for `msg.data`.

## Testing

Playwright E2E with Chromium. Tests use `window.__mp` debug API exposed in multiplayer mode:
- `__mp.matchId`, `__mp.myId`, `__mp.networkId`, `__mp.connected`
- `__mp.playerCount()`, `__mp.getPlayerPositions()`

Multiplayer tests require `NAKAMA=1` env var and running Nakama server. Tests use separate browser contexts for multi-player scenarios.

## Decision Log

See `docs/DECISIONS.md` for all architectural choices. Always append when making a significant decision.

## Old Codebase Reference

Legacy implementation at `../paper-io-legacy/` (BabylonJS 3D + inversify DI). Reference for battle-tested algorithms (geometry, zone ops, bot AI), but don't port the framework glue.

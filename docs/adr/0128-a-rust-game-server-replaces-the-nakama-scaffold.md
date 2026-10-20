# 128. A Rust game server replaces the Nakama scaffold

Date: 2026-10-20

## Status

Accepted

Implements [5. Shared Rust core for client + server](0005-shared-rust-core-for-client-server.md)

Amended by [132. Online rooms without bots, for now](0132-online-rooms-without-bots-for-now.md)

## Context

Multiplayer needs the rules on the server. ADR 5 says they come from the
same Rust core. The `server/` Nakama scaffold could not do that: its runtime
runs JavaScript in Go and cannot run our Rust, so its match handler would
have become a second copy of the rules. Rooms hold up to ten players, with
bots filling empty seats and players dropping in at any time.

## Decision

- **Server.** `crates/server` is native Rust (`tokio`, `axum`) and runs
  `GameEngine` as a library, one room per task at a fixed 20 Hz.
  `server/` is deleted.
- **Transport.** One WebSocket per player at `/play`:
  - control messages are JSON text (`protocol.rs`, protocol 1);
  - game state goes the other way as binary frames (`wire.rs`).
- **Frames.**
  - A frame holds only what changed since the previous one:
    - player fields that changed;
    - buffers as a kept prefix plus a new tail;
    - collectibles added or removed by id;
    - grid cells in runs.
  - The socket is reliable and ordered, so nothing is acknowledged or
    resent. A joiner gets a keyframe, the same encoding against an empty
    state.
  - A full arena averages 7.8 KB/s per client; keyframes are about 16 KB.
- **Decoding.** The web client decodes frames in TypeScript. The format is
  plain little-endian and needs no second WASM module. Rust's decoder is for
  tests and tools.
- **Trust.** The server takes only steering (at most 60 messages a second,
  finite angles) and respawn requests. Clients never send positions.
- **Rooms.**
  - Bots keep ten players in a room. A joining human replaces a dead bot,
    or else the next bot to die.
  - A dropped connection keeps its seat for 10 s. The seat comes back with
    its secret, and a signed-in player must also be the same account.
  - Respawn waits at least 1 s after a death.
  - A room with no humans closes after 60 s.
- **Matchmaking.** A player joins the busiest room whose average rating is
  within 400. Since bots fill every room, nobody waits in a queue.
- **Identity.**
  - With `FIREBASE_PROJECT_ID`, a Firebase ID token is required and checked
    against Google's JWKS.
  - Without it, everyone is a guest.
  - `FIREBASE_AUTH_EMULATOR_HOST` accepts the emulator's unsigned tokens.
- **Build and CI.**
  - `Cargo.lock` is now tracked, so server builds are reproducible.
  - The server crate builds at `opt-level = 3`.
  - CI's Rust job now runs `make test-rust`, which covers the engine and the
    server. It ran no Rust tests before.

## Consequences

- One rules implementation for offline and online play.
- Matchmaking, auth and storage are code we own, not Nakama features.
- A frame format change bumps `PROTOCOL`, and both decoders change with it.
- `make server` runs a local server for development.

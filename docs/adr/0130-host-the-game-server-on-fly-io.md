# 130. Host the game server on Fly.io

Date: 2026-10-20

## Status

Accepted

## Context

The game server (ADR 128) needs long-lived WebSockets, machines close to
players, and low cost while few people play. The web game stays on its
Cloudflare Worker (ADR 126), which serves static files only. Each room lives
in one process's memory, so the players of a room must reach the same
machine.

## Decision

- **Fly.io.** The app is `landio-server`, built from
  `crates/server/Dockerfile`: a Rust build, then a `debian-slim` runtime as
  `nobody`.
  - `fly.toml` runs one `shared-cpu-1x` machine (256 MB) per region, starting
    with `fra`.
  - Its health check is `/healthz`.
  - It sets `FIREBASE_PROJECT_ID`, so players need a Firebase ID token.
  - Idle machines stop and wake on the next connection; rooms are in memory
    only.
- **Regions.** A region is added with `fly scale count 1 --region <code>`,
  and its URL is added to `GAME_SERVER_URL`. The page plays on the server
  with the quickest ping (ADR 129).
- **Deploys.** `deploy-server.yml` runs the server tests and then
  `flyctl deploy --remote-only` on pushes to `main` that touch the Rust
  workspace. It needs the `FLY_API_TOKEN` secret; without it, it warns and
  skips.
- **Web build.** The web deploy passes the `GAME_SERVER_URL` repository
  variable into the build. With the variable empty, the start screen shows
  no Play online button.
- **Capacity.** `/metrics` reports `landio_tick_us_max`, the costliest
  room's average tick. `examples/loadtest.rs` runs headless players against
  a server.
  - Measured locally: 100 players filled 10 rooms at about 0.18 ms per tick
    per room.
  - With ten active humans a room sends each of them about 15 KB/s. With
    bots only it is 7.8 KB/s. Quantising the player fields is the next
    saving.
- **Matchmaking.** The lobby reserves a seat while it picks a room, so a
  burst of joiners fills rooms in turn. Without the reservation, 100 joiners
  opened 13 rooms where 10 were enough.

## Consequences

- Before the first deploy, someone runs `fly launch --no-deploy` (or
  `fly apps create landio-server`), sets the `FLY_API_TOKEN` secret, and later
  the `FIREBASE_SERVICE_ACCOUNT` secret for grades (ADR 131).
- A deploy restarts machines and drops their rooms. Players get "connection
  lost" and are back in the menu in one tap.
- More than one machine in a region splits its lobby. Scaling past one
  machine per region needs a shared matchmaker.

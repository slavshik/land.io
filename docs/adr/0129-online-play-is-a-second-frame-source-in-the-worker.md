# 129. Online play is a second frame source in the worker

Date: 2026-10-20

## Status

Accepted

## Context

The renderer, HUD and every feature read frames from the game worker in one
layout (`frame-layout.ts`). Those frames come from the local engine. They
also assume the human is player id 1 and the first header. Online play
needs the same frames built from the server's state (ADR 128). It must not
start a second simulation in TypeScript.

## Decision

- **Where.** `?online` makes the worker open a socket to a room instead of
  building a `Game` (`core/net/net-game.ts`).
  - It decodes server frames (`core/net/wire.ts`, the twin of the Rust
    encoder) and answers each `tick` with a frame in the usual layout.
  - The main thread does not know which source it is reading.
- **Who is who.**
  - The player's seat and id 1 swap places everywhere an id appears:
    headers, kill lists, grid owners, pickups, the roster and the killer.
  - The player is always the first header.
  - Roster names and chosen colours override the local bot names and
    palette (`setRoomNames`, `setRoomColors`).
- **Smoothness.**
  - Positions are drawn between the last two server ticks, so they lag about
    one tick behind.
  - A trail's last point follows the drawn head.
  - Zones, captures, collectibles and the grid are passed on once, on the
    frame after they change. A capture's share goes only with its piece.
  - The player's own head is not predicted; that is left for later.
- **Input.** Steering is sent at most every 33 ms, and only when it changes.
  A respawn is `?play`'s automatic respawn, forwarded to the server.
- **Connection.**
  - A dropped socket resumes its seat within 9 s, then shows "connection
    lost" with a way back to the menu.
  - A refusal or no server before the first welcome reloads the page
    offline.
- **Entry.**
  - Online play is endless with no levels, and starts on its own page
    (`?online`), so it gets a fresh worker.
  - The start screen shows "Play online" when the build lists servers, or in
    a debug build.
  - `?server=` names a server.
- **Servers.**
  - The `GAME_SERVER_URL` build variable lists one `wss://` URL per region,
    comma-separated, and is baked in as `__GAME_SERVERS__`.
  - The page pings each server's `/healthz` and plays on the quickest.
  - With none listed, it tries `ws://<page host>:8787/play` (`make server`).
- **Account.** The Firebase provider supplies an ID token for the hello
  (`storageIdToken`).
- **Tests.** `tests/e2e/multiplayer.spec.ts` runs two browsers against the
  debug server binary. CI builds it before Playwright. A Rust-written fixture
  pins the TypeScript decoder to the encoder.

## Consequences

- No renderer, HUD or feature changed for online play.
- A layout change in `frame-layout.ts` must be made in both producers:
  `game-worker.ts` and `net-game.ts`.
- Turning reacts after one round trip; prediction would hide it.

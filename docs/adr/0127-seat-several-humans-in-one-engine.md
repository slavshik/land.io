# 127. Seat several humans in one engine

Date: 2026-10-20

## Status

Accepted

## Context

Multiplayer rooms run one `GameEngine` on the game server (ADR 5) with up to
ten players, some human. The engine had one human, always player 0, steered
by `set_target_angle` and brought back by `respawn`. Bot ids were `index + 1`,
so a bot added after a removal could take an id already in use.

## Decision

- `add_human()` seats another human-steered player. `set_target_angle_for(id)`
  steers it, and `respawn_player(id)` brings it back. A seat never respawns by
  itself, just like player 0. The old player-0 calls stay as they were.
- New players take the smallest free id (1..=255). Without removals this gives
  the same ids as before.
- Steering ignores non-finite angles, since input now comes over the network.
- `remove_player` re-offers the zones of every later slot. Render buffers are
  kept by index, so the next player used to inherit the leaver's outline.
- The crate exports `GameEngine` for native users. The server steps it at a
  fixed `1/20` s. A test checks that the same inputs at that step give the
  same snapshot.

## Consequences

- Offline play is unchanged; the revive and level rules still apply only to
  player 0.
- The server owns its seats' respawn timing.

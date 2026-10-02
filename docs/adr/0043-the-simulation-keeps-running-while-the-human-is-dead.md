# 43. The simulation keeps running while the human is dead

Date: 2026-09-22

## Status

Accepted

Amended by [97. An ad-paid revive downs the human in level mode](0097-ad-paid-revive-downs-the-human-in-level-mode.md)

Amended by [61. Start in a lobby over a running bot game](0061-start-in-a-lobby-over-a-running-bot-game.md)

Resolves an issue left open by [42. A zone is re-offered on a rotation, because `zone_dirty` is an edge and a lost update was permanent](0042-a-zone-is-re-offered-on-a-rotation-because-zone-dirty-is-an-edge-and-a-lost-update-was-permanent.md)

## Context

The worker wrapped `game.tick()` in `if (game.is_alive())`, so while the human waited out its one-second respawn delay every bot stood still. It came in with the first worker commit and had no stated reason, and nothing needed it: each engine system already skips dead players (`tick_entity`, `tick_dying`, the collision pass, `cut_other_zones`).

## Decision

Only the human's steering waits for it to be alive; the tick always runs.

## Consequences

`dead_human_tests` pins that ticking with a dead human neither moves it, revives it nor gives it back a zone, while the bots carry on. `tests/e2e/respawn.spec.ts` reads the worker's frames by wrapping `Worker` from the test side, no hook in the game, and reproduced the freeze exactly before the change (human dead, no bot moved in 0.5s) and not after.

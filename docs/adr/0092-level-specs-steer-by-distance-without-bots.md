# 92. Level specs steer by distance, without bots

Date: 2026-10-02

## Status

Accepted

Amends [83. Browser specs wait for events, not fixed windows](0083-browser-specs-wait-for-events-not-fixed-windows.md)

## Context

`levels.spec.ts` failed on CI: a square loop of fixed key durations does
not close on a slow runner, so nothing was captured. Small captures also
leave the HUD's whole percent at 0%, and level 1's bot sometimes killed the
human first.

## Decision

- Specs steer by distance covered, read from the worker's frames, not by
  time (`steerLoops`, `dieBySpinning`), and loop until the event they need.
- A capture is read from the frame (`captureShare > 0`), not from the HUD.
- `?bots=N` with `?level=N` replaces the level's own bot count; level specs
  that steer use `bots=0`. Without `level`, `bots` only sets the endless
  game, as before.
- Specs that steer into the human's own trail use level 2, which leaves room
  for the figure; level 1 stays for the tutorial specs.

## Consequences

- The level specs pass at 40× CPU throttling with software GL, twice over.

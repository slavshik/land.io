# 46. The captured share is computed in the engine and shown as a one-shot popup over the human

Date: 2026-09-22

## Status

Accepted

Amended by [65. Restyle the HUD as Pop Print](0065-restyle-the-hud-as-pop-print.md)

Amended by [60. Show a share leaderboard and a gain-only capture popup](0060-show-a-share-leaderboard-and-a-gain-only-capture-popup.md)

## Context

The player wanted to see how much of the map a capture won them: a small popup
with the percentage, appearing when the loop closes. The engine already keeps
each zone's area (shoelace, `Zone.area`); nothing turned it into a share of
the field or said what a single capture added.

## Decision

The engine computes both numbers; JS only formats them.

- `Zone::union_with_trail` records the area the union added as
  `last_capture_gain`, a one-tick value beside the capture piece
  (`last_capture`) and cleared with it.
- `GameEngine::field_area()` is the denominator. It is the square world today;
  it is the one place to change when the field stops being a square.
- The player render stride goes from 7 to 9: `zone_share` (area / field) and
  `capture_share` (gain / field, non-zero on the capture tick only). The frame
  header gains `P.zoneShare` and `P.captureShare` (`PLAYER_HEADER` 15 -> 17).
- `worker-bridge.ts` sees every frame, so it raises the event: player 0 (the
  human) with `captureShare > 0`. Bots get no popup; with ten of them it would
  be noise.
- `ui/capture-popups.tsx` shows `+gain% → total%` at the capture point, one
  decimal (`<0.1%` rather than `0.0%`), floats up and fades in 1.2 s. It is
  placed like the death skull; `worldToScreen` moved to
  `ui/world-to-screen.ts` so both use one copy.
- No permanent counter on the HUD: the popup is the whole feature.

## Consequences

- Shares are small on the default map: 150×150 world units against a spawn
  circle of ~113, so a player starts on about 0.5% and a typical loop adds a
  few tenths. That is the true figure; if it reads as too small, the fix is the
  map size, not the arithmetic.
- The gain is what the union added. It is not reduced by ground another player
  cuts from you in the same tick, and the total is read after the capture.
- `respawn.spec.ts` hardcoded the old header stride; it now imports
  `PLAYER_HEADER`, so the next header change cannot silently break it.

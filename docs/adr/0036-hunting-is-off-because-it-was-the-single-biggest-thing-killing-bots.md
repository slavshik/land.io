# 36. Hunting is off, because it was the single biggest thing killing bots

Date: 2026-09-14

## Status

Superseded by [52. Restore territory-bound bot hunting](0052-restore-territory-bound-bot-hunting.md)

## Context

Chasing other players' trails is what sent bots across the map. Re-wired onto the new steering ([35. Bots close loops by turning at a constant rate, not by following A* waypoints](0035-bots-close-loops-by-turning-at-a-constant-rate-not-by-following-a-waypoints.md)) and measured: with a 12-unit leash on the chase, median zone fell 356.4 -> 110.4 (back to spawn size), deaths rose 1.85 -> 5.32 per bot per minute and captures per death fell 7.92 -> 2.23. Even a 4-unit leash cost a sixth of the territory and a quarter more deaths (298.8, 2.32).

## Decision

Turn hunting off: `check_rays` is no longer called, and the ray/hunt code is gone with the rest of the old navigation.

## Consequences

If bots should be aggressive again it wants a different design — hunt only what is close to *home* — not a shorter leash.

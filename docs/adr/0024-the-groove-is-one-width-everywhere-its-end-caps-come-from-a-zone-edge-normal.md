# 24. The groove is one width everywhere; its end caps come from a zone edge normal

Date: 2026-09-13

## Status

Accepted

## Context

The groove ribbon tapered to zero width at a run's first and last point, to fake an end cap aligned with the zone boundary. A run that is still growing ends at the player's *head*, not a boundary — and `Trail::write_to_buffer` drops the live head whenever a collinear step has merged it into the last waypoint, which at 8 units/s and `TRAIL_SAMPLE_DIST` 0.3 happens every second or third frame. The taper then jumped to the far side of the crossing: measured on a straight crossing, the ribbon's area swung by up to **13.66 units² per frame, repeatedly to zero**, against a legitimate growth budget of 0.16 — 113 of 171 frames over budget. That is the reported flicker, and it was the whole shadow strobing, not just the tip.

## Decision

A groove point is now four floats, `x, y, cap_nx, cap_ny`, carrying the zone edge's inward normal at boundary points. The renderer slides both rail vertices along the trail onto the edge line, so a constant-width ribbon is cut flush with the zone instead of tapering.

## Consequences

Tick cost unchanged (54→55us median at 50 bots).

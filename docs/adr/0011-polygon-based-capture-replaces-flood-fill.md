# 11. Polygon-based capture replaces flood fill

Date: 2026-03-07

## Status

Accepted

## Context

Capture used an O(grid²) border flood fill, unlike the legacy architecture.

## Decision

Replace it with the polygon union approach, matching legacy. Trail exit/entry points are computed as exact segment-polygon intersections. `capture_territory` now (1) unions the zone polygon with the trail, then (2) clears and restamps grid cells from the polygon's bounding box via point-in-polygon.

## Consequences

Capture no longer depends on cell size.

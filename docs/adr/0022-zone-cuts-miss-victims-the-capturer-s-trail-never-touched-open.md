# 22. Zone cuts miss victims the capturer's trail never touched (open)

Date: 2026-09-13

## Status

Accepted

## Context

`cut_trail_from_polygon` keys off trail-vs-victim intersections, but a capture gains everything the loop encloses. A zone inside that interior is never cut, so two polygons keep claiming the same ground: **27.2% of sampled moments** have an overlapping pair, worst 41.62 units² (37.8% of the smaller zone), and 7 of 7 missed cuts had no trail-victim intersection.

## Decision

It is game logic, not rendering, so it is measured and left open, with probes in `zone_overlap_probe.rs`.

## Consequences

Fixing it means a real polygon difference against the capturer's new zone.

# 26. The owned-cell overlay moves behind `?cells`, and stops being a wireframe

Date: 2026-09-13

## Status

Accepted

## Context

Faint diagonal hairlines drifted across empty ground and over zone tops. Source: an always-on "debug overlay" in `renderer.ts` that drew one `PlaneGeometry` per owned grid cell with `wireframe: true`. A wireframe plane draws both triangles' edges, hypotenuse included — and its four outer edges land exactly on the coarse `GridHelper` lines, since both are one cell wide. So the only thing the overlay ever added to the grid already on screen was the diagonal. It also sits at `ZONE_HEIGHT + 0.01` for every cell the *grid* calls owned, and grid ownership outlives the polygon that stamped it, which is why hairlines hung in the air over ground with no zone beneath.

## Decision

Move the overlay behind `?cells`, filled instead of outlined. Kept behind a flag rather than deleted, because that grid-vs-polygon divergence is the open zone-cut bug ([22. Zone cuts miss victims the capturer's trail never touched (open)](0022-zone-cuts-miss-victims-the-capturer-s-trail-never-touched-open.md)) and this overlay is what shows it — and filled is the only form that answers "which cells are owned".

## Consequences

Worth noting it painted 0.86% of the frame: under the screenshot gate's 1%, the same blind spot as [25. Whole-frame screenshots cannot gate a 1%-of-frame feature](0025-whole-frame-screenshots-cannot-gate-a-1-of-frame-feature.md).

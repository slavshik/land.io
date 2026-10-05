# 115. Bold country borders on the globe

Date: 2026-10-06

## Status

Accepted

Amends [101. Raised globe continents with faint borders](0101-raised-globe-continents-with-faint-borders.md)

## Context

The 1 px cream borders at 13% opacity were barely visible; neighbouring
countries of a similar colour read as one. WebGL draws plain lines only
1 px wide.

## Decision

- Draw borders and coasts with three.js fat lines (`LineSegments2`,
  `LineMaterial` from `three/examples/jsm/lines`): dark brown `#4a3f33`,
  opaque, 1.6 CSS px wide at every zoom.
- `CountryMesh.borders` is a flat `Float32Array` of segment end points.
- The globe has its own renderer, so the new shader compiles with the
  globe, never mid-game (ADR 76 untouched).

## Consequences

- Every country is outlined clearly, cartoon-style, at any zoom.
- Main JS bundle grows about 23 KB (7 KB gzipped).

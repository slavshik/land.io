# 66. Load field walls from level SVG assets

Date: 2026-09-28

## Status

Accepted

Amended by [68. Render the field as translucent blue tiles](0068-render-the-field-as-translucent-blue-tiles.md)

Amends [47. The field is a convex polygon and its edge is a wall you slide along](0047-the-field-is-a-convex-polygon-and-its-edge-is-a-wall-you-slide-along.md)

Amended by [91. Rounded country-shaped fields](0091-rounded-country-shaped-fields.md)

## Context

The first arena is circular, but future levels need their own field shapes,
ideally authored in SVG. The engine and renderer already accept polygon
outlines. Selecting a circle inside the worker would couple simulation setup
to one level's shape.

## Decision

- A `LevelField` selects an SVG asset. The default asset is
  `web/public/levels/circle.svg`; `?field=square` selects `square.svg`.
  The worker and fence renderer receive points, without shape-specific branches.
- Import SVG on the main thread once per level using Three.js `SVGLoader`.
  Accept one closed outline and a finite, positive viewBox. Preserve straight
  corners and sample curves with `getPoints(32)` (64 segments for a circle),
  capped at 512 vertices. Normalize the viewBox around the origin, preserve
  aspect ratio, and invert SVG y to game y.
- Pass the normalized flat coordinate array in the worker's initialization
  message. Scale it to the grid's world extent and validate it with Rust
  `set_field` before spawning bots. Rust rejects non-finite coordinates,
  incomplete pairs, duplicate edges, concavity, and self-intersecting outlines.
  All vertices must lie inside every edge half-plane; local turn direction
  alone cannot distinguish a convex polygon from a self-intersecting star.
- Return the accepted engine outline in `ready`. Use that same outline for
  the ground, clipped grid lines, vertical 3D fence, and minimap boundary.
  Keep existing wall sliding, spawning, shares, and the square spatial grid.
- Failed asset loads or unsupported outlines stop startup with an error,
  without silently substituting a different field.
- Keep the generic Rust constructor and legacy square snapshots compatible.

## Consequences

The default circle still has a 100-unit radius on the 100-by-100 grid of
2-unit cells. New level outlines can be authored as assets without changing
collision or fence construction. SVGLoader adds approximately 11 KB gzip to
the web bundle; parsing and polygon validation happen only during startup.

This is an SVG source for the existing convex-field system, not unrestricted
SVG collision support. Concave outlines, holes, and disconnected regions are
rejected. Supporting them later requires new collision projection, capture
clipping, spawn placement, and grid-line clipping. SVG paint, stroke width,
and decorative elements do not define fence geometry. Authoring instructions
are in [Level fields](../LEVEL_FIELDS.md).

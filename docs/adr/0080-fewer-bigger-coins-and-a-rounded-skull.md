# 80. Fewer, bigger coins and a rounded skull

Date: 2026-10-01

## Status

Accepted

Amended by [121. Flat skull token](0121-flat-skull-token.md)

Amends [74. Give collectibles depth and take them by enclosure](0074-give-collectibles-depth-and-take-them-by-enclosure.md)

Amends [75. Spill a third of the coins and fly pickups to the HUD](0075-spill-a-third-of-the-coins-and-fly-pickups-to-the-hud.md)

## Context

The player asked for three changes:

- Coins should be bigger and thicker.
- There should be half as many coins.
- The skull should look less like a coin. ADR 74 made it the icon's
  silhouette extruded with a small bevel: a flat plate with a rim. The player
  wanted it rounded, not extruded or bevelled.

## Decision

- **Coins.**
  - A kill spills coins over 15% of the victim's cells (`COIN_SHARE`), half
    of ADR 75's 30%. The player also spoke of "30% of the area", but the rule
    was already 30% of cells, so we halved it as explicitly asked.
  - The coin model is 1.2 units across instead of 0.85, and 0.26 of its
    width thick instead of 0.16.
  - Its pickup radius grows from 0.45 to 0.6, the skull's, so a coin that
    looks touched is touched. `MAX_REACH`, which sizes the pickup index, is
    unchanged.
- **The skull is a cushion.**
  - The SVG silhouette is filled with a staggered lattice of points (0.03 of
    its width apart), kept inside the outline and away from its edges.
  - The outline, the eye and nose holes and the lattice are triangulated
    together. Earcut takes each lone point as a one-point hole, that is, a
    point to triangulate through.
  - Every vertex rises by its distance to the nearest edge on a quarter
    circle: 0.12 of the width at its fullest, reached 0.14 in. The surface
    is vertical at the outline, so front and back meet in a round rim and
    the holes curve in the same way. The back mirrors the front.
  - It is drawn lit (`MeshLambertMaterial`, white, emissive `0xa8a8b0`), so
    the curves show. An emissive as low as ADR 73's `0x50` left the whole
    skull light grey, because emissive is applied in linear light. The
    collectibles spec caught that, since it looks for near-white skull
    pixels.
  - The program is the instanced Lambert one the coin's rim already uses, so
    the shader warm-up (ADR 76) is unaffected.

## Consequences

- A kill leaves half as many coins, but each is easier to see and to pick up.
- The skull reads as an object rather than a stamped token.
- The skull mesh has about two thousand triangles, against a few hundred for
  the extrusion. At most 256 skulls are drawn, in one call, so the cost is
  negligible.

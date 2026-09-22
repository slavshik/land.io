# 41. Captured ground rises into place, and the piece comes free from the union that already ran

Date: 2026-09-21

## Status

Accepted

## Context

Asked for the death collapse in reverse: new territory growing from nothing rather than appearing whole. The renderer only ever saw the merged polygon, so the obvious reading was that it would have to diff two polygons in JS to find the new part. It does not. Leaving and re-entering cuts the old boundary into two arcs and the trail closes each into a loop; one loop is the zone as it now stands, the other is exactly the ground just won, because the arc they share cancels when the two are unioned. `union_polygon_and_trail` already built both loops to find out which one holds the player — it just threw the loser away.

## Decision

`union_polygon_and_trail_parts` keeps it, and a test pins the invariant: piece area == new zone area - old zone area. Rendering is two-stage: on the capture frame the piece is drawn as its own slab scaled up in Y from nothing while the main mesh stays on the pre-capture outline — the merged polygon is already in `world.zoneData` with its dirty flag up, and leaving the flag alone is what holds it back — then the rise ends, the flag is still up, and the next frame redraws the zone whole in one mesh and pools the other. Growth meshes are sized for `MAX_PIECE_POINTS` (256) rather than a full zone's 1024, since a piece is trail-sized; measured at 10 bots, pieces ran 10-42 points. Also: the per-player frame header had been a bare `13` copied into four files, one producer and three readers, which is exactly the thing that breaks when a field is added; it now has one definition in `web/src/frame-layout.ts` with named offsets.

## Consequences

The whole feature costs one `Vec` per capture in Rust, two header fields, and a second mesh in JS. Anything over the cap skips the animation rather than overrunning the buffers — `updateZoneGeometry` writes typed arrays without bounds checks, and an out-of-range write is silently dropped, so `ZoneVisual.maxPoints` now guards it.

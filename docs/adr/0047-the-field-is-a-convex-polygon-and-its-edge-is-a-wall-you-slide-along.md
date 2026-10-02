# 47. The field is a convex polygon and its edge is a wall you slide along

Date: 2026-09-22

## Status

Accepted

Amended by [48. Players are solid discs of equal mass; contact pushes, trails still kill](0048-players-are-solid-discs-of-equal-mass-contact-pushes-trails-still-kill.md)

Amended by [66. Load field walls from level SVG assets](0066-load-field-walls-from-level-svg-assets.md)

Amended by [93. Steer along closing walls, not opening ones](0093-steer-along-closing-walls-only.md)

## Context

Touching the edge of the map killed you (`Grid::in_bounds` → `kill_entity`).
The player wanted the opposite: nothing dies at the edge, a player pushing
into it slides along it, and the field need not be a square.

## Decision

- `crates/engine/src/field.rs`: `Field` is a convex polygon (CCW) with its
  edges kept as inward half-planes. `clamp` projects a point onto every edge it
  violates, up to three passes. Against one wall that removes the part of the
  step going into the wall and keeps the part along it — the slide. In a
  corner it lands on the corner. Players are held `EDGE_MARGIN` (0.5, half the
  cube) inside, so the cube touches the wall rather than overhanging it.
- The default field is the square world, so nothing else changes on the
  current map. `Game::set_field(points)` takes any convex outline inside the
  world; `set_field_circle(n)` makes a disc. Either one respawns every player
  inside the new field. `?field=circle` turns the disc on in the browser.
- The tick used to move-and-react one player at a time (`tick_entity`). Now
  everyone moves first (`integrate_motion`, where the clamp is), then
  everyone's trail and zone react (`update_trail_and_zone`). Movement reads
  nothing the zone logic writes, so the game is the same. A per-tick dump of
  every player over 2000 ticks with 20 bots differs from the old order in one
  place only: a bot whose zone is cut to nothing by an earlier player in the
  same tick now takes its step before it dies, so its corpse lies one step
  further on. No living player diverges. That shifts the replay checksum
  (`render_buffer_checksum`, 20 bots / 2000 ticks) to `12e50b478de92f9d`,
  which also includes the 9-float player stride from ADR 46.
- Bots steer away from the edge by summing the inward normals of every edge
  closer than 15% of the field's inradius. On the square that is the same
  margin as before; in a corner the bot now leaves diagonally rather than
  along whichever axis was checked last. `bot_quality_probe` (20 bots, 30k
  ticks): deaths 1.98 → 1.88 per bot-minute, captures per death 7.28 → 7.81.
- Spawns come from the grid's scan as before; a candidate whose starting
  circle would cross the field edge is rejected and further seeds are tried.
  On the square the first candidate always fits, so spawns are unchanged.
- The renderer draws the ground from the polygon, covers the rest of the
  square world in the background colour (the grid lines span the square), and
  stands a 1-unit wall along the edge. The outline arrives once, in the
  worker's `ready` message, and snapshots carry it.

## Consequences

- Convex only. `set_field` refuses a concave outline. Half-plane projection is
  wrong for a concave polygon. A trail loop inside a convex field cannot
  enclose ground outside it, which is why zones need no clipping. A field with
  notches needs a different clamp (nearest point on the boundary) and captures
  clipped to the field; that is its own piece of work.
- A trail can now run along the wall. Nothing special happens to it there; it
  is an ordinary trail that can be crossed from inside.
- `Grid::in_bounds` has no caller left in the game and is test-only.
- The split into two passes is where anything else that adjusts positions
  after movement goes, such as bodies pushing each other, before the trails
  react.
- `bot_quality_probe`'s "survived a clip" figure is episodes minus deaths from
  every cause, clamped at zero, so it read 0 on this change. It cannot separate
  clip deaths from others and should not be read as a regression.

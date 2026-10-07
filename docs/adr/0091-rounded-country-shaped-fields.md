# 91. Rounded country-shaped fields

Date: 2026-10-02

## Status

Accepted

Amends [66. Load field walls from level SVG assets](0066-load-field-walls-from-level-svg-assets.md)

Amends [88. Pick levels on a globe](0088-pick-levels-on-a-globe.md)

Amended by [95. Author country fields as SVG](0095-author-country-fields-as-svg.md)

Amended by [119. Eastern European countries in the campaign](0119-eastern-european-countries-in-the-campaign.md)

## Context

Phases 5–6 of [LEVELS-PLAN](../LEVELS-PLAN.md). The player asked for each
level's field to be its country's shape, filling the grid, with levels
running from simple shapes to complex ones. The engine took convex fields
only; countries are concave, and their borders' sharp corners (turns of up
to 145° at one vertex) wedge a player pressing along a wall.

## Decision

- **The engine takes any simple polygon** (`Field::simple`): no crossing
  edges, no holes. A convex outline keeps the half-plane code, so endless
  play and every checksum are unchanged. A concave one works from the nearest
  edge (signed distance, a repeated clamp off it, "away from the wall" from
  every edge within the margin), and is centred on its deepest point, since
  a concave centroid can lie outside it. Zones still need no clipping: a
  trail loop inside a simple polygon cannot enclose ground outside it.
- **Bots on concave fields** accept a loop leg only if the whole way stays
  inside (`Field::path_inside`), so they do not cut across bays. Synthetic L,
  U, cross and comb fields get two minutes of bots in tests: nobody escapes,
  none sits pressed into a wall, and bots keep capturing.
- **Level fields are baked** from the globe's countries: the largest
  polygon, its longer side spanning 97% of the grid. Before simplifying, each
  outline is rounded on a raster (6 pixels per cell): a morphological closing
  then opening with a disc of 1.25 cells (five player radii). Bays and notches
  narrower than about 2.5 cells fill, spikes and necks thinner go, and every
  corner is an arc of at least that radius. Marching squares traces the
  result, simplified to a quarter of a cell (`field-smoothing.ts`). The
  sharpest turn drops to 66° (outward) and 60° (inward); outlines have 12–114
  points. The game falls back to the old disc or square; the fill screen
  shows the same outline.
- **Simple to complex.** The campaign's countries are ordered by shape: each
  less convex and more ragged than the one before (score = 2 × (1 − area/hull
  area) + (perimeter/hull perimeter − 1)), leaving out long or thin ones.
  Luxembourg, Poland, Belgium, Ireland, Estonia, Hungary, Romania, Czechia,
  the Netherlands, Switzerland, Spain, Germany, France, Ukraine.
- **Checks:** a Rust test runs every baked field through the engine (room for
  every start, a minute of bots without escape or sticking, a body leaning
  into the wall slides a full lap; unrounded outlines wedge on 13 of 14);
  unit tests keep the fields in step with the level table and a fresh bake.

## Consequences

- The country list is still the player's to change; rebake after.
- Coasts lose detail under about 2.5 cells; the countries stay recognisable.
- Concave fields cost more per wall check (every edge, not just planes).

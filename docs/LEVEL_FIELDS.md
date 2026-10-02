# Level Fields Specification

A field is one simple polygon: convex or concave, no holes, no crossing edges. See ADRs [66](adr/0066-load-field-walls-from-level-svg-assets.md), [68](adr/0068-render-the-field-as-translucent-blue-tiles.md), [91](adr/0091-rounded-country-shaped-fields.md) and [95](adr/0095-author-country-fields-as-svg.md).

## Sources

- **Campaign levels:** `web/public/levels/countries/<slug>.svg` is the editable source of the final playable outline. Each level selects its SVG in `features/levels/level-table.ts`. `index.json` alongside the SVGs lists `{ id, slug, country, gridSize, bots }` for validation; it contains no points.
- **Endless play / lobby:** SVG assets in `web/public/levels/*.svg` via `core/engine/level-field.ts` (default `circle.svg`, `?field=square`). These also provide the campaign's circle/square fallback if its SVG cannot load.
- The game and 3D fill screen both use `loadFieldOutline`. There is no runtime smoothing: the SVG's vertices define the field; the fill screen uses those coordinates at half scale.

## Editing and baking country SVGs

Edit a vertex directly in the SVG, or use a vector editor and export a flattened path:

- Keep `viewBox="-1 -1 2 2"` and exactly one closed `<path id="Country name" d="M x y L x y … Z"/>`.
- Use absolute uppercase `M`, `L` and `Z` only. Flatten curves and apply transforms to the coordinates before saving; no groups, transforms, holes or extra contours.
- Coordinates are SVG coordinates (y down). The loader flips y back to game coordinates (y north), where the polygon must be counter-clockwise. Keep 3–512 distinct vertices inside the viewBox and avoid crossings or overlapping edges.
- Preserve room for spawns and smooth sliding walls. Run `make check` after editing: the Rust checks exercise the actual SVG, including held input along walls.

From `web/`, run `bun run level:fields` after changing the level table to create missing SVGs. Existing files are left byte-for-byte intact, so hand edits survive. The metadata index is always regenerated. To discard edits and regenerate **all** country SVGs from the globe data and the rounding pipeline, run `bun run level:fields --force`. Review the diff before committing.

The bake (`scripts/level-fields.ts`) writes absolute coordinates to four decimals, negating game y. It retains the arithmetic `cosLatitude` projection so Linux and macOS produce identical output. Tests validate authored files rather than requiring them to equal a fresh bake.

## Generated country fields

- Largest polygon of the country (islands dropped), longitude scaled by cos(middle latitude), longer side spanning 97% of the grid.
- Rounded so players slide along every wall (`field-smoothing.ts`, ADR 91): closing then opening with a 1.25-cell disc on a 6 px/cell raster, traced back with marching squares. Bays, notches and spikes under ~2.5 cells go; every corner is an arc of at least 1.25 cells.
- Then Douglas–Peucker to 0.25 cell, halved until the ring is still simple.
- The Rust test `engine::tests::level_fields` reads the index and every SVG and runs each field through the engine: accepted, room for every player's starting circle, a minute of bots with nobody leaving it or pressed into a wall, a body slid a full lap along the wall without wedging, and held input never looping back.

## General SVG loader constraints

1. **Geometry Only:** Exactly one closed contour (`<path>`, `<polygon>`, `<circle>`, `<rect>`).
2. **Simple:** Concave is fine; holes, self-intersections and multiple paths fail.
3. **Vertex Limit:** Sampled outline capped at 512 vertices.
4. **No Styling:** Paint, stroke width, fills, masks, and backgrounds are ignored.
5. **ViewBox:** Finite, positive `viewBox` centered at world origin. Scaled uniformly so the longer axis covers the grid world extent (+y maps upward).
6. **Margin:** Must leave room for initial player circles (radius 6 world units) plus body margin.

## Engine
- `Game::set_field` accepts any simple polygon inside the grid (`Field::simple`).
- **Convex** fields keep the half-plane code (endless-mode checksums unchanged). **Concave** fields use the nearest edge: signed distance, clamp off it (repeated so corners and bays settle), "away from the wall" from every edge within the margin, and the deepest point as the centre.
- Bot legs on concave fields must stay inside along their whole length (`Field::path_inside`), so loops do not cut across bays.

## Rendering
Three.js builds the fence quads, minimap contour and tiled floor (`ShapeGeometry`, concave-safe) from the accepted points. Never parsed during simulation ticks.

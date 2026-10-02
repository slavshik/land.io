# Level Fields Specification

A field is one simple polygon: convex or concave, no holes, no crossing edges. See ADRs [66](adr/0066-load-field-walls-from-level-svg-assets.md), [68](adr/0068-render-the-field-as-translucent-blue-tiles.md) and [91](adr/0091-rounded-country-shaped-fields.md).

## Sources
- **Campaign levels:** the country's outline, baked into `web/public/levels/fields.json` by `bun run level:fields` (`web/scripts/level-fields.ts`, `features/levels/level-fields.ts`). Rebake after changing the level table or `public/globe/countries.json`; a unit test fails if it is stale.
- **Endless play / lobby:** SVG assets in `web/public/levels/*.svg` via `core/engine/level-field.ts` (default `circle.svg`, `?field=square`). Also the fallback when `fields.json` will not load.

## Country fields
- Largest polygon of the country (islands dropped), longitude scaled by cos(middle latitude), longer side spanning 97% of the grid.
- Rounded so players slide along every wall (`field-smoothing.ts`, ADR 91): closing then opening with a 1.25-cell disc on a 6 px/cell raster, traced back with marching squares. Bays, notches and spikes under ~2.5 cells go; every corner is an arc of at least 1.25 cells.
- Then Douglas–Peucker to 0.25 cell, halved until the ring is still simple.
- The Rust test `engine::tests::level_fields` runs every baked field through the engine: accepted, room for every player's starting circle, a minute of bots with nobody leaving it or pressed into a wall, and a body slid a full lap along the wall without wedging.

## SVG Authoring Constraints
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

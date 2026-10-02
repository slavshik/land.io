# Level Fields Specification

The arena field boundary is defined by SVG level assets (`web/public/levels/*.svg`). See [ADR 66](adr/0066-load-field-walls-from-level-svg-assets.md) and [ADR 68](adr/0068-render-the-field-as-translucent-blue-tiles.md).

## Configuration
- Asset path: `web/src/core/engine/level-field.ts` sets `LevelField.svg` (default: `circle.svg`).
- URL override: `?field=square` for testing square walls.

## SVG Authoring Constraints
1. **Geometry Only:** Exactly one closed contour (`<path>`, `<polygon>`, `<circle>`, `<rect>`).
2. **Convexity:** Must be strictly convex. Concave contours, holes, self-intersections, and multiple paths fail validation.
3. **Vertex Limit:** Sampled outline capped at 512 vertices.
4. **No Styling:** Paint, stroke width, fills, masks, and backgrounds are ignored.
5. **ViewBox:** Finite, positive `viewBox` centered at world origin. Scaled uniformly so the longer axis covers the grid world extent (+y maps upward).
6. **Margin:** Must leave room for initial player circles (radius 6 world units) plus body margin.

## Pipeline
- **Sampling:** Browser samples outline once on startup (`level-field.ts`).
- **Engine:** Worker passes scaled points to Rust `Game::set_field`. Rust validates convexity and bounds, owning collision, sliding wall physics, and spawns.
- **Rendering:** Three.js generates 3D fence quads, minimap contour, and blue tiled checker floor from the accepted points. Never parsed during simulation ticks.

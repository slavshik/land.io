# Level fields

The field is level data. `web/src/core/engine/level-field.ts` selects an SVG asset through
`LevelField.svg`; the default is `web/public/levels/circle.svg`. The URL option
`?field=square` selects the square asset for comparison. Future level selection
can pass its own `LevelField` to `loadFieldOutline` without changing the worker
or renderer.

To author another field, add an SVG under `web/public/levels/` and select its
relative URL in the level definition. For example:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  <path d="M 40 0 L 160 0 L 200 200 L 0 200 Z" />
</svg>
```

Use one closed, convex outline: a closed path, polygon, circle, ellipse, or
rectangle. Curves and SVG transforms are sampled during import; straight
corners are preserved. The outline must fit a finite, positive `viewBox`.
Export geometry only, without background rectangles, decorative paths, masks,
or clipping paths. Paint and stroke widths are ignored; the contour itself
defines the fence. Holes, multiple outlines, self-intersections, and concavity
are unsupported and fail loading. Sampled outlines are limited to 512 vertices.

The viewBox is centered at the game origin and scaled uniformly so its longer
side fills the grid's world extent. Its top maps to positive game y. Keep
enough interior space for initial territory circles (radius 6 world units)
plus the player body margin. The grid stays square, including the cells
outside the playable outline.

The worker scales normalized points and passes them to Rust `set_field`.
Rust owns validity, movement, wall sliding, spawns, and playable area. The
renderer builds vertical quads from the accepted polygon; the floor and
minimap use those same points. SVG is never parsed during simulation ticks.
The floor is a translucent blue checker, one tile per grid cell, through
which the star sphere shows ([ADR 68](adr/0068-render-the-field-as-translucent-blue-tiles.md)).

Concave levels or holes will need changes to collision projection, territory
clipping and spawn placement; changing an SVG alone does
not enable them. See [ADR 66](adr/0066-load-field-walls-from-level-svg-assets.md).

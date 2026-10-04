# 68. Render the field as translucent blue tiles

Date: 2026-09-28

## Status

Accepted

Amends [63. Put the game inside a sphere seen through the field](0063-put-the-game-inside-a-sphere-seen-through-the-field.md)

Amends [66. Load field walls from level SVG assets](0066-load-field-walls-from-level-svg-assets.md)

Amended by [110. Sink the field into a plain](0110-sink-the-field-into-a-plain.md)

## Context

The field was translucent glass with two layers of grid lines. An opaque
repeating asphalt texture was then tried, and it hid the star sphere. The
player asked for a tiled or checker floor instead. It should be translucent,
low in contrast and faintly blue like the original glass, so the stars show
through.

## Decision

- Draw the SVG-shaped floor with a 2×2 checker of glassy blue tiles. The
  tiles are painted once on a 256 px canvas: two close tones at 14–20%
  opacity, a faint bevel and a translucent grout edge. It is unlit, has no
  depth write, and needs no image asset.
- One tile per simulation grid cell. UVs come from world coordinates with
  one repeat every two cells, so tiles line up with cells on every level.
  Both grid-line layers and their clipping code are gone: the grout is the
  grid.
- Use sRGB colour, repeat wrapping, mipmaps and up to 4× anisotropy for stable
  grout at the camera's grazing angle.
- `Renderer.fieldTextureReady` settles when the star map has loaded or
  failed. Snapshot loading awaits it, so baselines do not depend on whether
  the stars arrived in time.
- The asphalt texture (`asphalt.webp`) and its asset notes were not kept.

## Consequences

- The playing area shows the stars again, through a faint blue checker.
- Rendering trades two line draw calls for one small canvas texture on the
  existing floor mesh. No simulation work is added.
- The five floor-dependent screenshot baselines are regenerated.

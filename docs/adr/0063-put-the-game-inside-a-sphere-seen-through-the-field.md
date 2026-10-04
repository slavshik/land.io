# 63. Put the game inside a sphere seen through the field

Date: 2026-09-28

## Status

Accepted

Amended by [67. Remove the outer sphere wireframe](0067-remove-the-outer-sphere-wireframe.md)

Amended by [68. Render the field as translucent blue tiles](0068-render-the-field-as-translucent-blue-tiles.md)

Amended by [110. Sink the field into a plain](0110-sink-the-field-into-a-plain.md)

## Context

The field was an opaque slab over a flat background colour. The player wants
more sense of space: the whole game, camera included, inside a sphere, with a
grid you can see through to the sphere below. A textured starry sphere was
tried first and did not read as a sphere, so it is a wireframe for now.

## Decision

- The sky is one equirectangular star image, `web/public/textures/stars.jpg`,
  on the inside of a `BackSide` sphere. It is loaded at run time relative to
  the page, so the JS bundle does not grow. The sphere is hidden until the
  image arrives and stays hidden if it is missing. A procedural canvas sky was
  tried first and rejected as not good enough.
- `web/src/sky.ts` also draws the sphere's 24 meridians and 11 parallels as
  faint line segments of the same radius, to hint at its shape.
- Its radius is the farthest the camera can get from the origin, times 1.25.
  That is a player in the field's corner plus the camera follow offset
  (`BASE_FOLLOW_OFFSET`, now exported). So the sphere is always wider than the
  field and the camera never leaves it. It stays well inside the camera's far
  plane.
- The field becomes faint tinted glass (opacity 0.18, no depth write).
- The two `GridHelper`s give way to line segments clipped to the convex field
  outline, translucent and brighter. The old mask that hid the grid outside a
  round field is gone: a mask would also hide the sphere.
- The minimap hides the sphere while it renders, so it stays a plan of the
  field.

## Consequences

- The sphere is fixed, not centred on the camera, so its lines shift as the
  camera travels, which adds depth.
- The star map is Solar System Scope's "Stars + Milky Way" (2k, 2048×1024,
  about 250 KB), licensed CC BY 4.0, which requires attribution; it is
  credited in the README. It is dark, so it is drawn at 1.8× brightness.
- The minimap hides the grid as well as the sky: at minimap size the lines
  filled it solid.
- The `blank-field.png` screenshot baseline changes and must be regenerated.

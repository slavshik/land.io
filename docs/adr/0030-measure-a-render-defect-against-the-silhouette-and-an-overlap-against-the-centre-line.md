# 30. Measure a render defect against the silhouette, and an overlap against the centre-line

Date: 2026-09-14

## Status

Accepted

Amended by [32. A gate written against one fix can describe the fix instead of the property](0032-a-gate-written-against-one-fix-can-describe-the-fix-instead-of-the-property.md)

## Context

Two metrics for the cube seam both passed a fix that did nothing. A screen-space rectangle around the cube also contains ground beside it, so moving the ribbon's end simply moved legitimate trail pixels out of the box and read as 89 -> 0. And the natural geometric assertion — no ribbon vertex inside the cube's box — reports zero penetration on the *broken* version, because the ribbon ending at the player's position puts its end-cap corners exactly on the boundary at (0, +/-half) with nothing strictly inside, while the quad's face sweeps straight through. Pixels were the wrong tool for the gate too: both states hug the silhouette's bottom edge and reach only 2-3px in, and the counts that do separate them do so by a rasterizer- and camera-dependent factor.

## Decision

`cube-seam.spec.ts` asserts on geometry instead: the centre-line must not end inside the cube, and must still reach it.

## Consequences

The gate no longer depends on the rasterizer or the camera.

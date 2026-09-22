# 29. The trail ribbon stops at the cube's trailing face, not at the player

Date: 2026-09-14

## Status

Superceded by [31. The trail's head tapers to a point at the player, full width by the cube's trailing face](0031-the-trail-s-head-tapers-to-a-point-at-the-player-full-width-by-the-cube-s-trailing-face.md)

## Context

The head point is the player's position, which is also the cube's centre, so the ribbon ran half a cube deep into the cube's own volume — one cube-width wide, exactly the cube's width, at `TRAIL_HEIGHT` 0.05, a hair above the cube's floor. Three coincidences, each a depth comparison too close to call, and the visible result was a patch of trail over the cube's bottom edge: 49 changed pixels inside the cube's silhouette on a straight heading, 63 on a diagonal, shaped as a 15x21 and 29x18 patch. The first suspect was the per-player depth bias from the z-fighting work ([20. Zone meshes carry a per-player depth bias](0020-zone-meshes-carry-a-per-player-depth-bias.md)); disabling it moved the count 49 -> 40, so it was not the cause.

## Decision

`TRAIL_HEAD_INSET = CUBE_SIZE * 0.5`: the ribbon stops at the cube's trailing face.

## Consequences

It leaves a 1px antialiased seam and nothing else. Geometry the cube is supposed to hide is worth less than the artifact it causes when it wins.

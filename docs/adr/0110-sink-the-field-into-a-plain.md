# 110. Sink the field into a plain

Date: 2026-10-04

## Status

Accepted

Amends [63. Put the game inside a sphere seen through the field](0063-put-the-game-inside-a-sphere-seen-through-the-field.md)

Amends [68. Render the field as translucent blue tiles](0068-render-the-field-as-translucent-blue-tiles.md)

Amended by [111. Ground themes per level, grass first](0111-ground-themes-per-level-grass-first.md)

## Context

A level read as an island of see-through tiles floating among stars. The player wants the level cut into a solid surface: walls that meet something, and nothing see-through. Two shapes were offered, a pit or a raised plateau, and the player chose the pit.

## Decision

- An opaque plain at the wall tops (`WALL_HEIGHT`) runs `PLAIN_MARGIN` past twice the field's half-size, with the field's outline cut out. The camera (45° down) and the level's opening overview never see past it.
- The walls stay where they were, from the floor up to the plain, and now form the pit's sides. They are darker than the plain and the floor; the plain is lighter than the floor, so the field reads as sunk.
- The floor tiles are opaque. The floor still writes no depth and draws first (`renderOrder -1`), so it never hides the zones and trails over it.
- The star sphere is gone from the game scene, which saves a texture load and a draw; the globe keeps its own. `fieldTextureReady` now resolves at once.
- `setField` rebuilds the plain with the floor and walls. Materials stay, and the plain is plain Lambert like the wall, so no shader compiles mid-game (ADR 76).

## Consequences

- The plain is a flat colour; a texture or pattern on it is a later polish pass.
- The `groove-rendering` snapshot baseline was updated for the new ground.

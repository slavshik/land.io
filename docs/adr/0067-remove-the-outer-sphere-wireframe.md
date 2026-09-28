# 67. Remove the outer sphere wireframe

Date: 2026-09-28

## Status

Accepted

Amends [63. Put the game inside a sphere seen through the field](0063-put-the-game-inside-a-sphere-seen-through-the-field.md)

## Context

The outer sphere has a star texture plus meridian and parallel lines.
The requested appearance removes those wireframe lines.

## Decision

Remove the outer sphere's line geometry and its construction code. Keep the
star-textured sphere, its sizing, and the playing field's grid and fences.

## Consequences

The sky shows only the star texture, with one fewer draw call and no
wireframe geometry allocation. If the texture cannot load, the existing
plain background remains visible.

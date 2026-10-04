# 112. An earth field in a grass meadow

Date: 2026-10-05

## Status

Accepted

Amends [111. Ground themes per level, grass first](0111-ground-themes-per-level-grass-first.md)

## Context

With grass on the field (ADR 111), the player wants the grass outside it instead, and the field's cells to look like earth.

## Decision

- A `GroundTheme` is now two painted `Surface`s, `floor` and `plain`, plus a wall colour. A surface is a two-tile checker (the same tile twice for none), seeded marks (`blade` strokes or `speck` dots) and an optional grout line.
- The one theme, `meadow`: the floor is a two-shade checker of tilled earth with clods and grout, the plain is grass, and the pit's sides are dark earth.
- The plain is textured too, with `MeshBasicMaterial` and a map like the floor, so the two share one shader program and nothing new compiles. Its UVs are world units; one grass tile spans `PLAIN_TILE` (2.5) units.
- The zone-depth classifier tells earth from zone A by blue: the reds and purples in its fixtures have blue at least green, earth does not. Pixel counts match the original blue floor's.

## Consequences

- Five screenshot baselines were refreshed again, on macOS.

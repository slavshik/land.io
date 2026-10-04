# 111. Ground themes per level, grass first

Date: 2026-10-05

## Status

Accepted

Amends [110. Sink the field into a plain](0110-sink-the-field-into-a-plain.md)

Amended by [112. An earth field in a grass meadow](0112-an-earth-field-in-a-grass-meadow.md)

## Context

The sunk field (ADR 110) had a blue checker floor and a flat blue plain. The player wants the checker to be grass for now, and each country or level to get its own ground later.

## Decision

- `core/scene/ground.ts` defines a `GroundTheme`: the checker's two tiles, blade strokes, grout, plain and wall colours. Themes are looked up by name in `GROUNDS`. The first is `grass`: a two-shade mown-lawn checker with scattered blades, a darker meadow plain, and earth-brown pit sides.
- `LevelDef.ground` names each level's theme; every level is `grass` for now. A new theme is one entry in `GROUNDS` plus a name on the levels that use it.
- `Renderer.setGround(name)` repaints the tile canvas and recolours the plain and wall materials. It costs a texture upload and no shader compile. `startLevel` calls it after building the world.
- The blades come from a seeded generator, so every paint, and every screenshot baseline, is identical.
- The zone-depth classifier now needs teal to be bluer than red as well as greener. Otherwise the green floor counts as zone B and weakens the check. With the classifier fixed, pixel counts match the blue floor's.

## Consequences

- Green players (green, emerald, mint) stand out less on grass. Revisit when themes vary per country, or by outlining zones.
- Five screenshot baselines changed. They were made on macOS; CI on Linux/SwiftShader may need its own refresh if it fails.

# 95. Author country fields as SVG

Date: 2026-10-03

## Status

Accepted

Amends [91. Rounded country-shaped fields](0091-rounded-country-shaped-fields.md)

## Context

Country fields were stored as point arrays in one generated JSON file. Editing
one country's playable border required editing that shared bake, and the
fresh-bake assertion rejected deliberate changes. The SVG loader already
supports the same normalized polygon geometry for endless fields.

## Decision

- Store each final playable outline in `public/levels/countries/<slug>.svg`,
  with `viewBox="-1 -1 2 2"` and one closed path whose id is the country name.
  Author absolute M/L/Z segments, without transforms, and keep the polygon
  simple and counter-clockwise in game coordinates, with at most 512 vertices.
- Keep the existing projection, rounding and simplification for generation.
  Write x and negated y to four decimals. Preserve arithmetic `cosLatitude`
  so the bake is reproducible across Linux and macOS.
- `bun run level:fields` creates only missing SVGs; `--force` replaces them
  all. Always regenerate a metadata-only `index.json` with each level's id,
  slug, country, gridSize and bots. Remove the point-array `fields.json`.
- Give each level its SVG path. The game and fill screen use the existing
  `loadFieldOutline`, with their circle/square fallback on loading errors.
  The fill screen halves the normalized coordinates; game rendering and the
  minimap continue to use the worker's accepted field.
- Validate authored geometry rather than equality with a fresh bake. Rust
  reads the index and SVG absolute straight segments, rejecting unsupported
  commands with “flatten curves, absolute M/L/Z only”. Retain spawn, bot,
  full-lap wall sliding and held-input checks. Browser tests load every level
  and verify that an edited vertex reaches the worker.

## Consequences

Each country's SVG can be edited independently and ordinary baking preserves
those edits. The initial SVGs preserve the previous coordinates exactly. A
forced bake deliberately discards edits; changing generation parameters does
not update existing SVGs until that command is used. Vector-editor exports
must flatten curves and transforms before the engine regression suite can
read them. Geometry parsing remains a startup operation, outside the tick.

# 10. Zone polygon exported to JS via render_buffer

Date: 2026-03-07

## Status

Accepted

## Context

Zones were drawn as grid-aligned instanced quads.

## Decision

Send the zone polygon's points to JS through `render_buffer` as a flat f32 array. JS builds a `THREE.ShapeGeometry` from them.

## Consequences

Zones render as a smooth filled polygon mesh instead of grid-aligned instanced quads.

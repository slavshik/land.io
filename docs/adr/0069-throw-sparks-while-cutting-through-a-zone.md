# 69. Throw sparks while cutting through a zone

Date: 2026-09-28

## Status

Accepted

## Context

The player wanted feedback while their trail cuts through someone else's
territory: small squares in that zone's colour thrown up as the human drives
across it, smaller than the capture burst.

## Decision

- Presentation only, for the human (header index 0), like the capture
  burst. Every 80 ms that the human moves over a grid cell owned by another
  player, throw four 0.25-unit cubes in that owner's colour, mixed 35% toward
  white with a faint glow. Otherwise they vanish against the zone they come
  from. They leave from and bounce on the zone slab's top, spin, and shrink
  out over 0.55 s.
- Ownership comes from the grid buffer the renderer already receives, through
  a shared `web/src/owner-grid.ts` that the kill tail now uses too. It is
  cell-accurate, not polygon-accurate.
- Sparks never fade. They shrink, so all sparks of one colour share one
  cached material, and meshes come from the capture burst's pool. Once the
  pool is warm, a spark allocates nothing.

## Consequences

- Sparks start within a cell of the zone edge rather than exactly on it.
- Bots cutting zones throw no sparks.

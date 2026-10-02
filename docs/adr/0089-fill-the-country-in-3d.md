# 89. Fill the country in 3D

Date: 2026-10-02

## Status

Accepted

Amends [87. Countries fill run by run](0087-countries-fill-run-by-run.md)

## Context

The player sent a reference for the fill screen: the country as a 3D slab,
the filled part sweeping across it, the player on the fill's edge, a flag at
the far end and the percentage in a bubble under the edge.

## Decision

- **The slab is the real country**: its largest polygon from
  `core/geo/countries.ts` (`countryOutline`, longitude scaled by the cosine of
  its middle latitude), extruded with a small bevel. A disc or square stands
  in if the data will not load.
- **The fill sweeps west to east by area.** The outline is cut into 160
  vertical strips; the fill's edge is where the strips to its west hold the
  share. One slab geometry is drawn three times with clipping planes: banked
  (ink), this run's part (pink), the rest (cream).
- **The player's cube** (its colour) hops along the fill's edge, a flag waves
  at the east end, and the total counts up in a bubble under the slab's south
  edge, all moving with the fill over 1.2 s.
- **Its own canvas and renderer**, made when the screen shows and disposed
  with `forceContextLoss` when it goes, since every run ends here. The flat
  SVG fill remains as the fallback if WebGL will not start.

## Consequences

- Fields are still circle and square; the fill screen already shows the
  country they stand for.
- About 4 KB gzipped on the main bundle (`ExtrudeGeometry`, clipping).

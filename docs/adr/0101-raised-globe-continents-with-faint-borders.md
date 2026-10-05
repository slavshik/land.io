# 101. Raised globe continents with faint borders

Date: 2026-10-03

## Status

Accepted

Amended by [115. Bold country borders on the globe](0115-bold-country-borders-on-the-globe.md)

## Context

The globe's land sat flush with the ocean under a dark line mesh tracing
every coast and border: a flat, cluttered map. The campaign's pins and
colours already mark the playable countries.

## Decision

- Keep the ocean at radius 1 and raise land to 1.012. Geometry, normals and
  picking all use the shared land radius.
- Give continents vertical coast walls from a little below the ocean to the
  raised top, along every coastline and island shore. Edges shared between
  countries stay open, so each landmass has one outer wall. Walls take each
  country's current land colour, in step with selection and progress.
- Draw country borders and coasts as faint lines: pale cream at 13% opacity,
  depth-tested without depth writes, so they read over the land without
  hiding its volume.

## Consequences

- Continents read as solid raised terrain with visible coasts at oblique
  views, and divisions stay legible but subtle.
- Wall geometry is built once with the globe and shares the country mesh's
  picking and colouring data.

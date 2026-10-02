# 99. Mirror field outlines for the game

Date: 2026-10-03

## Status

Accepted

## Context

The follow camera and the minimap draw game +x on the screen's left. SVG
outlines are east-right and north-up, as on the globe and the fill screen,
so every country field showed mirrored.

## Decision

- `toGameOutline` negates x and reverses the point order, so the outline
  stays counter-clockwise. Only the copy sent to the worker goes through it.
  The SVGs, the globe and the fill screen keep east-right outlines.
- The camera, minimap and engine mapping stay as they are.

## Consequences

- Countries read the right way round in the game and on the minimap.
- Rust tests that read the SVGs directly see the unmirrored shape. Their
  geometry checks don't depend on handedness.

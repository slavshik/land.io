# 88. Pick levels on a globe

Date: 2026-10-02

## Status

Accepted

Amended by [98. Start on the globe, and dive into the field](0098-start-on-the-globe-and-dive-into-the-field.md)

Amends [84. Play campaign levels, built in place](0084-play-campaign-levels-built-in-place.md)

Amended by [91. Rounded country-shaped fields](0091-rounded-country-shaped-fields.md)

Amended by [94. Stars round the globe, and turn before diving](0094-stars-round-the-globe-and-turn-before-diving.md)

## Context

Phase 7 of [LEVELS-PLAN](../LEVELS-PLAN.md), moved ahead of phases 2–6 at
the player's request: levels are countries, picked on a 3D globe.

## Decision

- **Flow.** Play on the start screen, and Next after a conquest, open the
  globe (lobby phase `globe`) on the furthest level open. Its Play dives at
  the country and starts the level; Menu goes back. Play again after a death
  still restarts the level directly. `?level=N` skips the globe.
- **Countries.** Each level names one (`LevelDef.country`, world-atlas's ISO
  numeric id). The 14 are the plan's proposal, still open. Fields stay
  circle and square until phases 5–6.
- **Data.** `scripts/globe-data.ts` (`bun run globe:data`) bakes Natural
  Earth 1:110m from the `world-atlas` package into
  `public/globe/countries.json`: 177 countries, hundredths of a degree,
  delta-encoded, 80 KB (31 KB gzipped). `world-atlas` and `topojson-client`
  are dev dependencies only. The output is committed and fetched on first
  use by `core/geo/countries.ts`, shared with the fill screen.
- **Rendering.** Countries are geometry on the sphere, not a texture, so
  they stay sharp at any zoom. Polygons are triangulated flat in longitude
  and latitude; every edge over 3° is halved until none is. The cut depends
  on the edge alone, so neighbouring triangles agree and no cracks open. The
  globe has its own canvas and renderer, made and disposed with the screen;
  the game's canvas is not drawn and does not tick while it shows.
- **Picking.** A ray hit's face maps to its country (contiguous vertex runs).
  Each campaign country also carries an HTML pin with its level number (a
  lock when locked), so small countries are easy to tap. Arrows step through
  the levels.
- **Bundling.** The globe's code ships in the main bundle (+5 KB gzipped).
  A lazy chunk was tried: once three.js was shared by two chunks, the
  bundler stopped tree-shaking it and the main bundle grew by 33 KB gzipped.

## Consequences

- The globe adds a second WebGL context while it is open.
- Specs that start a level from the lobby press the globe's Play.

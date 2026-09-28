# 59. Default to a 100-cell grid of 2-unit cells

Date: 2026-09-28

## Status

Accepted

## Context

The default map was 30 cells of 5 units: a 150-unit world with coarse
cells. The requested default is a grid of 100 cells, each 2 units wide.
`?gridSize=` and `?cellSize=` still override both values.

## Decision

- Set `DEFAULT_GRID_SIZE` to 100 and `DEFAULT_CELL_SIZE` to 2.0, giving a
  200-unit world. The snapshot-mode fallback in `main.ts` matches.
- Keep player speed, trail width, initial zone radius, and bot distances in
  world units unchanged. Spawn separation stays at `max(size / 8, 6)` cells,
  now 12 cells (24 units, previously 30).
- The field-edge browser test pins the old 150-unit world, because its
  12-second drive must outrun the half-width.

## Consequences

In the 20-bot, 510-second probe, compared with ADR 58 on the old map: median
sampled territory 243.6 to 476.8, deaths 2.18 to 0.99 per bot-minute, hunts
717 to 323, captures 18.92 to 18.78, self-inflicted clips 3 to 0. Default
10-bot games are sparser on the 78% larger area.

Native tick time is unchanged at the median (13 to 12 µs), but spikes grow:
p99 71 to 143 µs, p99.9 151 to 777 µs, and max 274 to 1151 µs. Finer cells
cost more during capture grid synchronization. Each dirty grid transfer grows
from 900 to 10,000 bytes. Both remain well inside the 16.7 ms frame budget,
but should be checked on budget Android.

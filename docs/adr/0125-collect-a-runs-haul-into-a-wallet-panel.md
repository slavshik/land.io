# 125. Collect a run's haul into a wallet panel

Date: 2026-10-11

## Status

Accepted

## Context

The player asked for a step at the end of a level run: the skulls and
coins picked up during the run are collected, with animations, into a
panel on screen. Until now a run banked its pickups into the wallet
silently (ADR 107). The wallet showed them only on the start screen.

## Decision

- `bank()` records what the run added in `lastHaul`. Banking itself is
  unchanged: it still happens at once when the run ends.
- When the run picked something up, the level result card shows a
  "PICKED UP" row, and a wallet panel drops in top-left, where the run's
  counter sat in play. About 2.1 s in, after the country fill, each kind
  flies from the row to the panel in at most 14 icons. Each icon arcs and
  spins. The row counts down, the panel counts up from the wallet before
  the run, and the panel's icon pops on each landing.
- The animation only shows the haul arriving. Leaving early loses
  nothing. With reduced motion, the numbers jump to their final values
  at the same moment.
- Endless lobby play does not bank, so it has no collecting step.

## Consequences

- Each run's earnings are visible where the run ends, before the shop.
- The flights are DOM plus Web Animations, transforms and opacity only,
  outside the UI tree so no card clips them.

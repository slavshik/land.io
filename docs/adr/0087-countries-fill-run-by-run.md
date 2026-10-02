# 87. Countries fill run by run

Date: 2026-10-02

## Status

Accepted

Amends [84. Play campaign levels, built in place](0084-play-campaign-levels-built-in-place.md)

Amended by [89. Fill the country in 3D](0089-fill-the-country-in-3d.md)

Amended by [90. Pause a level and exit to the menu](0090-pause-a-level-and-exit-to-the-menu.md)

## Context

The player recalled how the original game works: a level is never taken in
one go. Each run takes a part of the country, that part is banked, and the
country fills up over several runs. Every run should end on a screen showing
the country filling.

## Decision

- **A country's fill** (0..1 per level) is the progress. Version 2 of
  `paperio.progress` stores it; version 1 becomes full countries below its
  unlocked level.
- **A run banks what it captured:** the most it held beyond its starting
  circle, over the level's `winShare`. So `winShare` is what would take the
  whole country in one run (50% on level 1, then 70% → 90%). The starting
  circle is given, not won, so dying at once banks nothing.
- **The engine counts from the starting circle:** `configure_level` records
  the main player's zone area, and the level is won once the capture beyond
  it reaches the target. The client passes what is left of the country,
  `winShare × (1 − fill)`, so the run that fills it ends at once as a
  conquest. A conquered country is replayed for the full target.
- **Every run ends on the fill screen** (`level-result`), which replaces the
  win card and, in levels, the game over card. The country's outline
  (circle or square until countries land) shows the banked fill, then this
  run's part rising over it, with the total counting up. A death shows its
  cause and offers Play again (a new run, the fill kept) or Menu; a conquest
  shows CONQUERED! after the celebration (ADR 86) and offers Next level.
- **The HUD bar** shows the banked fill and this run's capture after it, and
  the total.

## Consequences

- Levels take several runs; the ramp in `winShare` sets how many.
- Revive (phase 3) keeps the run going, so it banks more.

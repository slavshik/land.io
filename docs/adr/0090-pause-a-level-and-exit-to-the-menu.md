# 90. Pause a level and exit to the menu

Date: 2026-10-02

## Status

Accepted

Amends [87. Countries fill run by run](0087-countries-fill-run-by-run.md)

## Context

A level had no way back to the start screen short of dying. The player asked
for a small exit button in the game.

## Decision

- A pause button (two ink bars) sits at the start of the level chip; Escape
  does the same. It enters lobby phase `paused`: no ticks, the pause menu
  over the held game, with Resume and Exit. A pause menu rather than a bare
  exit, so a stray tap cannot end a run.
- **Exit banks the run** (its capture beyond the starting circle, as a death
  would) and returns to the start screen with the human parked. No fill
  screen: the player asked to leave.
- The pause phase is the level's own. The pause-by-reason layer for ads
  (phase 2) builds on it.

## Consequences

- Leaving early is never worse than dying.

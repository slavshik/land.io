# 85. A tutorial first level and a bot respawn pool

Date: 2026-10-02

## Status

Accepted

Amends [84. Play campaign levels, built in place](0084-play-campaign-levels-built-in-place.md)

## Context

Playtest of ADR 84's level 1 (grid 40, 3 bots respawning forever, 70%):
too long and too hard for a first level. Autoplay needed 258–295 s even on a
24-cell field. Level 1 has to teach the controls.

## Decision

- **Bots respawn from a shared pool per level.** `configure_level` takes
  `bot_respawns`: every respawn spends one, and a bot that finds the pool
  empty stays dead. `None` (negative over WASM) is unlimited: endless play,
  unchanged, with the same checksums.
- **Level table:** grid 20 → 120 cells, bots 1 → 22, respawns `bots × (0 → 2)`.
  Level 1 is 20 cells (the start circle is ~9% of it) with one bot that stays
  dead once killed, and wins at 50% of the field. Levels 2–14 keep the
  70% → 90% ramp (level 2 is 72%). Level 1 takes about five loops.
- **Level 1 shows hints**, one at a time, each ending when it is done:
  *Steer* (drag on touch screens, arrows/WASD otherwise), *Leave your land*,
  *Back to your land* while a trail is out, then *Nice! Claim 50%…* for 3.5 s
  after the first capture. The steps are a pure function
  (`features/levels/tutorial.ts`), unit-tested.

## Consequences

- Later levels end sooner too: their bots run out of respawns.
- Win and death tests on level 1 need a target above ~9% to make a capture
  count.

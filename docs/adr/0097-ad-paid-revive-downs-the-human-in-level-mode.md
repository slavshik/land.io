# 97. An ad-paid revive downs the human in level mode

Date: 2026-10-03

## Status

Accepted

Amends [43. The simulation keeps running while the human is dead](0043-the-simulation-keeps-running-while-the-human-is-dead.md)

## Context

Phase 3 of the [levels plan](../LEVELS-PLAN.md): one revive per run, paid by a
rewarded ad, decided while the game holds still.

## Decision

- Rust: `configure_level(.., revives)`. While a level's main player has
  revives and still holds land, a death from a trail cut, its own crossing,
  or running out of trail downs it instead (`PlayerState.downed`,
  `LevelState::Down` = 3). Losing all its land is still a death.
- A downed player stays alive but does not move, push, cut, get cut or
  capture. It keeps its zone, and kill credit waits.
- `revive_human()` spends a revive, removes the trail, and puts the player
  back where the trail left its land: the trail's anchor, otherwise its
  start. The player is then uncuttable for `REVIVE_SHIELD` (2 s), its own
  crossing included.
- `finish_human_death()` is the original death: loot, kill credit, `Failed`.
- Web: on `Down`, pause with `revive` and show a 5 s offer, if a rewarded ad
  is ready. A fully watched ad revives the player. Declining, timing out,
  closing the ad early, or having no ad finishes the death. Frames ticked
  before the decision are ignored.
- `REVIVES_PER_RUN = 1` for every level. Retry builds a new game, so every
  run gets its own revive. Autoplay and attract mode are never downed.
- ADR 43 still holds outside the offer. The offer pauses the simulation in
  level mode only.

## Consequences

- Specs that die on purpose pass `ads=none` or decline the offer.
- No shield visual yet (phase 8).

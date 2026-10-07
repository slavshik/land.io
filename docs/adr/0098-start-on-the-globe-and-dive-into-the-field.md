# 98. Start on the globe, and dive into the field

Date: 2026-10-03

## Status

Accepted

Amended by [104. Smoke over the globe-to-level seam](0104-smoke-over-the-globe-to-level-seam.md)

Amended by [120. Start screen without the globe](0120-start-screen-without-the-globe.md)

Amends [61. Start in a lobby over a running bot game](0061-start-in-a-lobby-over-a-running-bot-game.md)

Amends [88. Pick levels on a globe](0088-pick-levels-on-a-globe.md)

## Context

The campaign starts from the globe, so a bot game behind the start screen
adds nothing. The cuts between screens should be smooth but quick, with as
little seam as possible between the globe and the field.

## Decision

- The start screen sits over the whole globe and the stars, turning
  slowly, with no input. The start-up game is parked and is neither ticked
  nor drawn in the `lobby` phase.
- Play zooms in from the whole globe to the focus level (1.3 s).
- The globe dive ends with the country's longer side, in degrees of arc
  (longitude scaled by cos latitude), filling `OVERVIEW_FILL` (0.8) of the
  screen's narrower side. The globe stays up through loading.
- The level opens looking straight down at the whole field, with its extent
  filling the same share. The globe fades over it (0.45 s), then the
  camera comes down to the follow view (1.4 s, eased). The camera's up is
  +z, which gives the same follow view and stays defined when looking
  straight down.
- Retry and `?level` skip the intro.

## Consequences

- No bot game draws behind the start screen. Specs that relied on it now
  use `?play` or the level.
- Countries data loads at start-up, not on first open of the globe.

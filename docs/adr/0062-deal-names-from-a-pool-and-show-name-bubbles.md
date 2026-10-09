# 62. Deal names from a pool and show name bubbles

Date: 2026-09-28

## Status

Accepted

Amended by [64. Restyle the HUD as the Candy design](0064-restyle-the-hud-as-the-candy-design.md)

Amended by [124. Coins on cell centres, a coin share per level, and one-word names](0124-coins-on-cell-centres-a-coin-share-per-level-and-one-word-names.md)

Amends [61. Start in a lobby over a running bot game](0061-start-in-a-lobby-over-a-running-bot-game.md)

Amends [60. Show a share leaderboard and a gain-only capture popup](0060-show-a-share-leaderboard-and-a-gain-only-capture-popup.md)

## Context

ADR 61 gave bots names from a list inside `names.ts`, left a first-time
player's name empty, and showed names only in the leaderboard. The player
wants one pool of funny names in its own file, a random name already in the
lobby field on a first visit, a bubble over each player saying who it is, and
a light blur behind the lobby.

## Decision

- `web/src/name-pool.ts` holds `NAME_POOL`, each name within the 16-character
  limit. It is shuffled once per page load. On a first visit the human's field
  is prefilled from it; a remembered name is used otherwise. That name is taken
  out of the deal so no bot shares it; bots take the rest by id.
- `ui/name-tags.tsx` draws a pill in the player's colour over every living
  player. It is plain DOM pooled by header index, moved by the render loop
  after `renderer.render` with a `translate3d` transform, and rewritten only
  when a name or colour changes. It does not rerender Preact per frame.
- The lobby backdrop blurs the game with `backdrop-filter: blur(4px)` and
  the `-webkit-` prefix. Browsers without it get a darker dim via `@supports`.
  The blur exists only while the lobby is shown.
- Kill-tail cubes ride low over open ground and ease up just above the zone
  slab while over anyone's zone. The check reads the grid ownership buffer the
  renderer already receives, so it is cell-accurate, not polygon-accurate.
- A human capture throws a cube burst from the player: 10–22 small pieces in
  the capturing player's colour, more for bigger gains, popping in and
  fading over 1.1 s. It is queued with the capture popup and drained by the
  render loop. Bot captures get no burst, for the same reason they get no
  popup (ADR 46).
- The bug-report button moves to the bottom-left corner, clear of the
  minimap, and the leaderboard takes the top-right corner itself.

## Consequences

- The lobby blur is re-applied every frame, because the canvas behind it
  redraws. If budget devices drop frames in the lobby, lower the radius.
- Tags follow the header position, the same one the cubes are drawn at.
- Typed names are still not moderated (ADR 61).

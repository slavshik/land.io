# 61. Start in a lobby over a running bot game

Date: 2026-09-28

## Status

Accepted

Amended by [98. Start on the globe, and dive into the field](0098-start-on-the-globe-and-dive-into-the-field.md)

Amended by [64. Restyle the HUD as the Candy design](0064-restyle-the-hud-as-the-candy-design.md)

Amended by [62. Deal names from a pool and show name bubbles](0062-deal-names-from-a-pool-and-show-name-bubbles.md)

Amends [43. The simulation keeps running while the human is dead](0043-the-simulation-keeps-running-while-the-human-is-dead.md)

Amended by [84. Play campaign levels, built in place](0084-play-campaign-levels-built-in-place.md)

## Context

The game dropped the player straight into play and respawned them one second
after each death. The player wants a start screen instead: a name field and
Play over a game the bots are already playing, joined on Play, and returned
to on death. Bots should carry names rather than numbers.

## Decision

- The engine gains `Game.leave()`: the human is taken out of play with no zone,
  no trail and `alive = false`, but no death is credited or shown. Autoplay's
  player is a bot and is left alone. `respawn()` brings the human back.
- `web/src/lobby.ts` holds the phase: `lobby`, `joining` (Play pressed, waiting
  for the frame that shows the human alive), `playing`. At start `main.ts`
  sends `leave`; Play sends `respawn`; 1.5 s after a death the phase returns to
  `lobby`. The bots never stop (ADR 43).
- In the lobby the camera follows one living bot, the one with the most ground
  when it picks, until that bot dies, easing across when it changes.
- The joystick is mounted only while playing and releases on unmount. Game keys
  and shortcuts ignore key events aimed at text inputs.
- `web/src/names.ts` deals bot names from a fixed list, shuffled per page load
  and keyed by player id. The human's name is typed in the lobby and kept in
  `localStorage` as a convenience; empty means "Player". Names are
  presentation only and stay in TypeScript.
- The leaderboard lists only living players, so the parked human is absent
  until Play.
- New URL parameter `?play` skips the lobby and keeps the old automatic
  respawn. Browser specs that need the human in play from the start use it.
  `?autoplay` also skips the lobby.
- Death detection seeds an entity's previous liveness from the first frame it
  is seen, so the parked human does not burst on arrival.

## Consequences

- A fresh page shows the start screen; players must press Play.
- Names are not checked. Moderating typed names needs a server-side check,
  which is not built yet.
- Names appear only in the leaderboard; there are no name tags over players.

# 64. Restyle the HUD as the Candy design

Date: 2026-09-28

## Status

Accepted

Amended by [65. Restyle the HUD as Pop Print](0065-restyle-the-hud-as-pop-print.md)

Amends [61. Start in a lobby over a running bot game](0061-start-in-a-lobby-over-a-running-bot-game.md)

Amends [62. Deal names from a pool and show name bubbles](0062-deal-names-from-a-pool-and-show-name-bubbles.md)

## Context

A design handoff ("Candy HUD") restyles the whole 2D layer: thick ink
outlines, hard bottom shadows, gloss strips and bouncy motion. It covers the
start screen, name tags, leaderboard, minimap, capture/kill/combo popups and a
game over screen, on desktop and on phones (≤ 480 px). The 3D world is out of
scope.

## Decision

- Fonts are Lilita One (display) and Nunito 800/900 (body), self-hosted
  through `@fontsource`, not fetched from Google. Platform builds (Yandex,
  FB Instant, Telegram) and offline play need no third-party request, and the
  browser loads only the unicode subsets a page uses. Lilita One has no
  Cyrillic, so Cyrillic names in display text fall back to the system font.
- Tokens live in `web/src/ui/candy.css`; each component keeps its own CSS
  module, keyframes included, ported from the handoff's `candy-ui.css`.
- The minimap moves out of the WebGL scene into a Canvas 2D panel
  (`ui/minimap.tsx`). It is redrawn every 100 ms from the zone polygons the
  worker bridge already receives (`minimap-data.ts`). It shows the camera's
  ground footprint as a dashed box and the human as a CSS-pulsed dot. `M`
  still toggles it. The renderer loses its second viewport pass.
- The leaderboard shows the top five with bars relative to the leader, plus
  the human as a sixth row when outside them. Phones show the top three plus
  the human.
- The human's kills raise a "SLICED!" banner. It is replaced, not queued, by
  the next kill, and shows a combo chip from the second kill within 4 s. Kills
  are read from growth in the human's kill list in the frame header.
- Death now leads to a game over card, not straight to the start screen: a new
  `over` lobby phase, 1 s after the death. The card shows the cause, best
  area, kills and time alive, with "Play again" (rejoin) and "Menu" (start
  screen). The engine gains `PlayerState.killed_by`, recorded when a player
  dies, exported as `Game.human_killed_by()` and sent with each frame while
  the human is dead. The design's "hit the edge" cause is omitted, because the
  field edge does not kill (ADR 47).
- Captured-ground popups are the design's yellow `+X.X%`, 3 s, lifted above
  the name tag and stacked 40 px apart.
- The start screen's blur follows the design on desktop (14 px, vignette).
  Phones get 6 px under a flat dim, keeping the per-frame cost of a
  backdrop-filter over a redrawing canvas low.

## Consequences

- `dying_killer` is now cleared when a player survives its grace period, so a
  later death by trail length is not credited to an old attacker.
- The kill list is capped at 64 in the engine. A kill past the cap does not
  grow the list, so it raises no banner.
- Browser specs check the game over flow (Menu, Play again) and the
  five-row board.

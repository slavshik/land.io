# 60. Show a share leaderboard and a gain-only capture popup

Date: 2026-09-28

## Status

Accepted

Amended by [62. Deal names from a pool and show name bubbles](0062-deal-names-from-a-pool-and-show-name-bubbles.md)

Amends [46. The captured share is computed in the engine and shown as a one-shot popup over the human](0046-the-captured-share-is-computed-in-the-engine-and-shown-as-a-one-shot-popup-over-the-human.md)

## Context

ADR 46 kept the total share out of the HUD and put it in the capture popup
as `+gain% → total%`. The player now wants standings in the top-right corner,
like the original game, and a popup that shows only what a capture added.

## Decision

- `web/src/leaderboard.ts` builds standings from `P.zoneShare` in the frame
  header, at most every 250 ms, into a Preact signal. No engine change.
- `ui/leaderboard.tsx` shows the top three by share, then the human's row
  (header index 0) if it is not among them. Rows are pills in the player's
  colour: rank, share, and `You` or `Bot <id>` until players have names.
- The board sits left of the bug-report button, which keeps the corner.
- The capture popup shows only `+gain%`, as plain text with no pill.

## Consequences

- The total share moves from the popup to the leaderboard.
- Ties keep header order, so equal shares do not shuffle.
- `leaderboard.spec.ts` checks the row count and that the human's row is last.

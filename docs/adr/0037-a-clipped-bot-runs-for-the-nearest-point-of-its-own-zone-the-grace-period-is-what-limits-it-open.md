# 37. A clipped bot runs for the nearest point of its own zone; the grace period is what limits it (open)

Date: 2026-09-14

## Status

Accepted

## Context

When something crossed a bot's trail it ray-cast and re-planned. 0.4% of clipped bots survived, and the median distance home at clip time was 36.1 units, because the bot had wandered that far.

## Decision

A clipped bot heads straight for the closest point on its own zone polygon.

## Consequences

It works, and the ceiling is elsewhere: `DYING_DURATION` is 0.3s, which at speed 8 covers 2.4 world units, while the median distance home at the moment of the clip is 4.3. Only 31% of clips are physically escapable and bots convert about half of those — 15.1% survive, up from 0.4%. Making rescues the norm rather than the exception means lengthening the grace period, which changes the game for the human player too, so it is measured and left to a deliberate balance decision.

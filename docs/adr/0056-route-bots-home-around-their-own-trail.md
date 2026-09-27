# 56. Route bots home around their own trail

Date: 2026-09-28

## Status

Accepted

Amends [55. Allow bot hunts outside home](0055-allow-bot-hunts-outside-home.md).

## Context

Bots sometimes cut their own trail, most visibly after a hunt outside home.
ADR 55 resumed the pre-hunt loop curve from wherever the attack left the bot,
so the stale curve could turn back through the trail. Loop curves, wall
turns, the home dive and hunt routes also ignored the bot's own trail, and
the hunt check tested a straight line although heading changes are smoothed.
The optional legacy checkout remains unavailable.

## Decision

- Check steering routes by replaying the engine's smoothed turn and speed
  against the bot's committed trail, skipping the newest segment like the
  engine's self-intersection rule. Hunt routes use the same check.
- A hunt made outside home ends that excursion's loop. The bot returns to
  the nearest home point (closest boundary projection or one of the eight
  nearest vertices) whose route is clear.
- The home dive only fires when its route is clear. If the next three units
  of the loop or wall heading would cross the trail, the bot also returns home.
  When every candidate is blocked, the previous heading is kept.

## Consequences

In the 20-bot, 510-second probe, self-inflicted clips fell from 122 (40 after
a hunt) to 24 (none after a hunt). Deaths fell from 3.29 to 2.71 per
bot-minute, captures rose from 13.70 to 14.42, and median sampled territory
rose from 207.0 to 226.0, with hunt counts unchanged (727 to 730). Loops
after a hunt are shorter and less varied. Returning bots run up to eight
short route predictions per tick; the probe now reports self-inflicted clips.

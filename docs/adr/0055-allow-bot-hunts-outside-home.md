# 55. Allow bot hunts outside home

Date: 2026-09-27

## Status

Accepted

Amended by [56. Route bots home around their own trail](0056-route-bots-home-around-their-own-trail.md).

Amends [52. Restore territory-bound bot hunting](0052-restore-territory-bound-bot-hunting.md)
and [54. Use 2D ray-trail crossings for hunting](0054-use-2d-ray-trail-crossings-for-hunting.md).

## Context

The requested behavior is to attack ray-detected enemy trails outside the bot's
own zone as well. The territory restriction introduced in ADR 52 prevented
acquisition outside home and stopped attacks from crossing the home boundary.
The optional legacy checkout remains unavailable; current tests and Git history
provide the algorithm reference.

## Decision

- Run the same 2D ray detector inside and outside home. Remove polygon ownership
  checks from target acquisition and pursuit. Hunting can interrupt enclosure.
- Keep clipped-trail escape and wall avoidance ahead of hunting, plus the existing
  one-second hunt limit, cooldown, and invalid-target cancellation.
- Reject direct attack routes crossing the hunter's own trail, using the existing
  self-intersection check. Pause enclosure turning during a hunt and synchronize
  its heading with the player's actual heading for resumption.

## Consequences

Bots can leave home to attack and acquire targets while already exposed. Tests
cover both cases through an actual kill and a completed return home, along with
rejection of attacks crossing the hunter's own trail.

The 20-bot, 510-second probe recorded 727 hunts versus 196 with the territory
restriction. Deaths rose from 2.42 to 3.29 per bot-minute and median sampled
territory fell from 278.2 to 207.0. This is the expected aggression trade-off in
one deterministic scenario, not a survival improvement.

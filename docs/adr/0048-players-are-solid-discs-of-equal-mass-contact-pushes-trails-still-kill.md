# 48. Players are solid discs of equal mass; contact pushes, trails still kill

Date: 2026-09-22

## Status

Accepted

Amends [47. The field is a convex polygon and its edge is a wall you slide along](0047-the-field-is-a-convex-polygon-and-its-edge-is-a-wall-you-slide-along.md)

## Context

Players drove straight through each other. The player wanted them to collide
and push each other like physical bodies, so that a head-on meeting becomes a
contest instead of a pass-through. The choice among the options was equal mass: nobody is heavier
for holding more ground, and there is no boost button.

CLAUDE.md listed "head-on collisions (both die if both have trails)" first in
the per-tick order. No code did that; the line is replaced.

## Decision

- A player's body is a disc of `PLAYER_RADIUS` 0.5 (half the unit cube).
  `EDGE_MARGIN` from ADR 47 is now that same constant.
- `resolve_body_collisions` runs between the movement pass and the trail/zone
  pass that ADR 47 split apart. Every overlapping pair of living players is
  pushed apart by half the overlap each, along the line between their centres,
  for up to three passes, and any body that was pushed is held inside the field
  again. It runs pairwise, with no spatial index, and reuses one scratch buffer.
- What equal mass means in play:
  - A player driving into one that is standing still shoves it at half speed.
  - Two players meeting dead on stall against each other. That balance is
    unstable, so after about a second they slide off sideways and go round
    each other. They never pass through.
  - A glancing hit deflects both.
- The push lands after `prev` is set, so it is part of the tick's movement and
  the trail rules apply to it unchanged. Shoved across someone's trail, you
  kill that trail's owner. Shoved back into your own trail, you start dying.
  Nothing else kills on contact.
- `prev` is now refreshed for every living player at the start of the tick,
  moving or not. Before, a player standing still (the human before their first
  input) kept a stale `prev`. The first time they were shoved, their "movement"
  ran from wherever they had last moved, and it killed the owner of any trail
  in between. The Rust test that shoves a standing player caught this.

## Consequences

- Cost: +8 µs per tick at 20 bots (tick_probe mean ≈81 → ≈90 µs), with no
  per-tick allocation.
- Bots know nothing about bodies; they bump and get shoved. `bot_quality_probe`
  (20 bots, 30k ticks): deaths 1.88 → 2.05 per bot-minute and captures per
  death 7.81 → 7.14, which puts them back about where they were before ADR 47
  (1.98 / 7.28). If that matters, the next step is bots that steer round a
  body ahead of them.
- The replay checksum (20 bots / 2000 ticks) is now `0ee76772cf50f453`.
- Shoving is now a way to kill: push someone back over their own trail. That
  is intended. It is the contest the feature asked for.

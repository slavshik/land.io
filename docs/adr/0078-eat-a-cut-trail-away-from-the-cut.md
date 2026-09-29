# 78. Eat a cut trail away from the cut

Date: 2026-09-29

## Status

Accepted

Amends [39. Death reads on the kill, not on the clip: the grace period is silent](0039-death-reads-on-the-kill-not-on-the-clip-the-grace-period-is-silent.md)

Amends [40. The trail and the zone clear away together, on one timer, and the skull is white](0040-the-trail-and-the-zone-clear-away-together-on-one-timer-and-the-skull-is-white.md)

## Context

The player wanted a better trail death. When a trail is cut, it should
vanish gradually from the cut in both directions, towards its base at the
zone and towards its head at the player, at the pace of the dying. When the
vanishing reaches the player, the player dies and its skull lands on the
field.

Before this, the dying grace period was silent (ADR 39). Nothing showed for
the 0.3 s between a cut and the death, and then the whole trail faded with
the zone over 0.45 s (ADR 40).

There were two readings. One makes death wait until an erasure travelling at
a fixed speed reaches the head, which turns the grace period into a
distance-based one. That changes how often cut players escape, a balance
change. The request was about the animation, so the grace period stays as it
is and the erasure is timed to it.

## Decision

- **The engine records where the cut landed.** `PlayerState.cut_at` is the arc
  length along the trail as drawn (`Trail::arc_to`: the render anchor's stub,
  then each segment). It is set wherever the grace period starts:
  - another player crossing a committed segment (`cut_arc`) or the live
    segment (`live_cut_arc`);
  - a shove across a trail, which goes through the same check;
  - crossing your own trail (`self_cut_arc`, which now reports where;
    `check_self_intersection_segment` stays for the tests).

  It is cleared on escape home, capture, and death. It travels as a 13th
  render-buffer float and as header `P.cutAt` (-1 when not dying).
- **The renderer eats the trail at the grace period's pace.** At progress
  `p`, the stretch `[cut·(1−p), cut + (L−cut)·p]` is gone, `L` being the
  trail's current length (`erasedSpan`). The base run shrinks back into the
  zone and the head run shrinks up to the player, and both vanish as `p`
  reaches 1. That is the tick on which the engine kills the player, so the
  erasure reaches the player just as its shatter and skull appear there.
- **Each eaten end thins to a point** over 0.6 units, with an exact point
  inserted where the thinning starts. The groove shadow under the erased
  stretch is blanked too: each groove point is placed along the trail by
  nearest-segment projection and broken out with NaN. This runs only for
  players who are dying.
- **At the death**, a trail that was being erased is cleared instead of faded.
  Only scraps of it are left. Deaths with no cut (running out of trail, a
  zone swallowed whole) fade as before, and the zone still sinks on
  `DEATH_FADE` for every death.
- A player who gets home inside the grace period keeps what was left until the
  engine clears the trail, which it does on that same tick.
- The pure pieces (`erasedSpan`, `arcLengths`, `sliceByArc`, `taperEaten`,
  `eraseGroove`) live in `features/trails/trail-erase.ts`, and
  `tests/e2e/trail-erase.spec.ts` tests them without WebGL.

## Consequences

- The grace period is visible now, which reverses ADR 39's "shows nothing".
  ADR 39's real concern still holds: no skull or shatter until the death
  itself, and at the player rather than at the cut.
- Gameplay is unchanged: same 0.3 s grace, same escape rule. The render-buffer
  checksum changes only because of the new float.
- A distance-paced grace period, where death waits for the erasure, would be a
  separate balance decision.

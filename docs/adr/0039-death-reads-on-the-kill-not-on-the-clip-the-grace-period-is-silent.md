# 39. Death reads on the kill, not on the clip: the grace period is silent

Date: 2026-09-20

## Status

Accepted

Amended by [40. The trail and the zone clear away together, on one timer, and the skull is white](0040-the-trail-and-the-zone-clear-away-together-on-one-timer-and-the-skull-is-white.md)

Amended by [71. Drop collectible 3D skulls on death](0071-drop-collectible-3d-skulls-on-death.md)

Amended by [78. Eat a cut trail away from the cut](0078-eat-a-cut-trail-away-from-the-cut.md)

## Context

The skull and the trail fade both fired on `dying_progress > 0`, which is the moment a trail is *cut*, not the moment a player dies — `DYING_DURATION` gives it 0.3s to get home and roughly one clipped bot in six makes it. So the skull went up 0.3s early, at the spot the trail was cut rather than where the player fell, and went up for every escape too.

## Decision

The grace period shows nothing at all, and the whole death — trail fade, an eight-piece cube shatter, and the skull — plays on the alive -> dead edge that `deathDetectionSystem` watches.

## Consequences

The trail cannot be animated from its own points there because `kill_entity` clears them on the tick it kills, so `trailRenderSystem` freezes the last ribbon it built and animates only the materials (`beginTrailDeathFade`); nothing is copied. The shards are pooled `BoxGeometry` halves sharing one material per burst, driven by the frame's own capped delta rather than the simulation step so they keep tumbling on frames where no tick landed, and they freeze with everything else when the game is paused.

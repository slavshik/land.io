# 40. The trail and the zone clear away together, on one timer, and the skull is white

Date: 2026-09-20

## Status

Accepted

Amends [39. Death reads on the kill, not on the clip: the grace period is silent](0039-death-reads-on-the-kill-not-on-the-clip-the-grace-period-is-silent.md)

Amended by [71. Drop collectible 3D skulls on death](0071-drop-collectible-3d-skulls-on-death.md)

Amended by [78. Eat a cut trail away from the cut](0078-eat-a-cut-trail-away-from-the-cut.md)

## Context

Two separate problems. The zone popped out the instant `kill_entity` cleared its polygon while the trail faded over 0.45s, so a dead player left a ribbon lying across bare ground with nothing under it. And the skull was tinted per player, which put a second set of player colours on the field, where a red skull over a red zone read as part of that territory rather than as something that had just happened.

## Decision

Both fades now read one `DEATH_FADE` from `death-fade.ts` — a single timer advanced once per frame, *after* the renderers have read it, so the first frame of a death draws whole and no frame draws a fade that has already finished. The zone collapses by scaling Y: the extrusion runs from y=0 to `ZONE_HEIGHT` and the mesh sits at y=0, so one float per frame sinks the territory into the ground it stood on, with no geometry rebuild and none of the render-order risk that making the zone material transparent would carry (see [RENDER-ZFIGHT.md](../RENDER-ZFIGHT.md)). Linear, not eased — easing was tried on the theory that a flattened slab is still a disc of solid colour and wants passing through fast, but the grid lines sit at y=0.01 against a slab 0.75 tall, so it only goes under them below scale 0.02, which is one frame either way; squaring made the collapse hard to see and cubing hid it entirely. The skull is white for everyone.

## Consequences

`DeathEvent.color` still carries the player colour — the cube shards use it.

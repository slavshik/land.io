# 54. Use 2D ray-trail crossings for hunting

Date: 2026-09-27

## Status

Accepted

Amended by [55. Allow bot hunts outside home](0055-allow-bot-hunts-outside-home.md).

Amends [52. Restore territory-bound bot hunting](0052-restore-territory-bound-bot-hunting.md).

## Context

The requested trigger is a ray crossing an enemy trail in simulation x/y.
The previous detector already ignored render height, but its capsule test also
accepted rays brushing the ribbon's width or round end caps without crossing
the trail centreline. Its attack target could lie off the detecting ray.
The optional legacy checkout remains unavailable; the earlier three-ray code
in Git history also used 2D segment intersections.

## Decision

- Intersect each finite 5/6/6-cube ray with committed and live trail segments
  using only x/y. Render height and ribbon width do not affect detection.
- Pick the nearest eligible intersection. Include endpoint and collinear
  overlap hits; reject zero-length segments, hits behind or beyond the ray,
  and hits already at the bot's feet.
- Aim one cube beyond the intersection along the detecting ray.
- Keep the territory restriction, safety priorities, hunt timeout, cooldown,
  and target invalidation from ADR 52. Physical collisions are unchanged.

## Consequences

The ray must meet the trail centreline to acquire a target. Nearby parallel
trails and near misses at an endpoint no longer trigger attacks. Regression
coverage includes diagonal rays, reversed waypoints, range limits, nearest-hit
selection, real trail kills, and return to expansion.

This corrects the detection rule; it does not establish the cause of the
reported spinning behavior.

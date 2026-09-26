# 52. Restore territory-bound bot hunting

Date: 2026-09-27

## Status

Accepted

Amended by [54. Use 2D ray-trail crossings for hunting](0054-use-2d-ray-trail-crossings-for-hunting.md).

Amended by [55. Allow bot hunts outside home](0055-allow-bot-hunts-outside-home.md).

Supersedes [36. Hunting is off](0036-hunting-is-off-because-it-was-the-single-biggest-thing-killing-bots.md).

Amends [51. Vary bot departures and enclosure curves](0051-vary-bot-departures-and-enclosure-curves.md).

## Context

Hunting was removed because chasing exposed trails displaced enclosure steering,
increased deaths, and reduced territory to nearly spawn size. Hunting is wanted
again, with rays measured against the unit player cube rather than grid cells.
The optional legacy checkout was unavailable; Git history preserves the previous
three-ray detector and its unbounded pursuit behavior.

## Decision

Restore opportunistic hunting only while the hunter is inside its own territory.

- Cast forward/left/right rays of 5/6/6 player diameters. Detect the visible trail
  width, including round caps and live segments; ignore self, dead, safe, and
  already-dying owners. Choose the nearest eligible ray hit.
- Aim one cube width beyond the trail centreline so movement crosses it. Require
  the whole direct route to stay inside the hunter's polygon, including in concave
  territories. Recheck this route while hunting; steering drift or a shove outside
  home cancels hunting and resumes ordinary enclosure steering on the next tick.
- Hold the selected point rather than chasing a moving player. Cancel after one
  second, on arrival, target death/capture/new excursion, hunter death/respawn,
  unsafe territory, or wall proximity. Apply a one-second cooldown after a hunt.
- Preserve the usual departure plan, escape, capture banking, and wall priority.
  Outside bots finish their loops instead of acquiring new targets.
- Borrow existing trails and use segment bounds to reject distant candidates;
  detection introduces no per-tick allocations. Also remove the former per-bot
  zone clone from the steering pass.
- Serialize the new state under `hunt`, leaving old snapshots' obsolete boolean
  `hunting` field ignored. Populate the existing render-buffer hunting flag.

## Consequences

Bots defend their ground with deliberate kills without resuming map-wide chases.
They do not pursue opportunities outside their own territory. The visible debug
rays describe detection range, not whether a target satisfies the safety rules.

Tests exercise actual kills and resumption of expansion, side turns, thick and
live segments, invalid targets, timeout/cooldown, concave routes, safety priority,
legacy snapshots, deterministic hunt continuation, and the render flag.

The existing 20-bot, 30,000-tick quality probe recorded 200 hunts (0.82% of bot
time). Compared with hunting disabled, mean exposed trail length was 12.72 vs
12.60, median sampled territory 271.7 vs 315.9, deaths per bot-minute 2.51 vs
2.21, and the probe's capture count per bot-minute 14.73 vs 15.20. These are one
repeatable scenario, not a general improvement claim: deliberate attacks trade
some territory and survival for aggression, without the former collapse to
spawn-sized zones. The separate 20-bot timing probe averaged about 90 microseconds
per tick, including 15.5 microseconds in bot steering, on the development machine.

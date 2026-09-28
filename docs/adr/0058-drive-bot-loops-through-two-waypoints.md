# 58. Drive bot loops through two waypoints

Date: 2026-09-28

## Status

Accepted

Amends [35. Bots close loops by turning at a constant rate, not by following A* waypoints](0035-bots-close-loops-by-turning-at-a-constant-rate-not-by-following-a-waypoints.md),
[51. Vary bot departures and enclosure curves](0051-vary-bot-departures-and-enclosure-curves.md)
and [57. Show bot waypoints as debug cubes](0057-show-bot-waypoints-as-debug-cubes.md).

## Context

The ADR 57 overlay showed each excursion having a single turn point, after
which a constant-rate curl had to find home on its own. The requested
behavior is two waypoints outside home, followed without cutting the bot's
own trail. ADR 35 rejected a planner built on random zone vertices, random
wander points and A*; that failure came from those random targets, not from
waypoints themselves. The optional legacy checkout remains unavailable.

## Decision

- On leaving home, plan waypoint A straight ahead at the sampled reach
  (boldness and 40% jitter, as before). Plan waypoint B from A: a 70–110°
  corner toward home's side, across 0.5–1.2× the reach, with a per-bot
  width trait. Pull both in from walls; flip the corner if its side has no room.
- Steer at the current waypoint; reaching it (within one unit) or passing it
  advances to the next. After B, return by ADR 56's trail-clear home route.
- Only dive at home via the forward ray once A is reached, so every loop
  turns before banking. Hunts, escapes and the trail guard still override.
- Remove the curl rates. The overlay shows pending waypoints as kind 0.

## Consequences

In the 20-bot, 510-second probe, compared with ADR 56: self-inflicted clips
24 to 3, deaths 2.71 to 2.18 per bot-minute, captures 14.42 to 18.92,
median sampled territory 226.0 to 243.6, and mean exposed trail 12.6 to 9.9.
Captures are smaller (59.8 to 38.8 area) but more frequent. Loops are
straight-edged polygons rather than petals.

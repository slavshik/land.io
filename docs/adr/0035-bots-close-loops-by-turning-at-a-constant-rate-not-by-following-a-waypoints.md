# 35. Bots close loops by turning at a constant rate, not by following A* waypoints

Date: 2026-09-14

## Status

Accepted

Amended by [58. Drive bot loops through two waypoints](0058-drive-bot-loops-through-two-waypoints.md)

Amended by [38. Each bot gets a `boldness` trait, because one set of constants makes one bot](0038-each-bot-gets-a-boldness-trait-because-one-set-of-constants-makes-one-bot.md)

Amended by [51. Vary bot departures and enclosure curves](0051-vary-bot-departures-and-enclosure-curves.md)

## Context

The old AI planned four keypoints per excursion — a random zone vertex to leave by, two random wander points 3-8 units apart, and *another random zone vertex* to come back through — then A*'d between them. Measured over 20 bots and 8.5 minutes of game time it played terribly: bots were outside their zone **83.9%** of the time, died **6.55 times per bot per minute**, and their median zone was 110.2 against a spawn circle of ~111, i.e. eight minutes of play produced no net territory at all.

## Decision

Replace it with the rule from the legacy `LandioBotMovementComponent`, which is the bot this game originally shipped and which has no pathfinding whatsoever: outside your zone, drive straight until your trail is longer than `ENCLOSE_AFTER`, then turn at a constant `ENCLOSE_TURN_RATE` until the arc carries you home; if a forward ray finds your own boundary, dive in and bank it. Constants swept — 6.0 units and 2.6 rad/s won on trail length and deaths at 10, 20 and 40 bots.

## Consequences

Median zone 110.2 -> 356.4, map held 7.7% -> 32.2%, deaths 6.55 -> 1.85 per bot per minute, captures per death 1.13 -> 7.92, mean trail while exposed 29.6 -> 12.2, longest trail 168.8 -> 51.4. The A* module and the keypoint planner are deleted; the arc is the plan.

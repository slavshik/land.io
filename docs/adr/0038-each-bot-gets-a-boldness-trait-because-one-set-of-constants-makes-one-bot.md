# 38. Each bot gets a `boldness` trait, because one set of constants makes one bot

Date: 2026-09-14

## Status

Accepted

Amends [35. Bots close loops by turning at a constant rate, not by following A* waypoints](0035-bots-close-loops-by-turning-at-a-constant-rate-not-by-following-a-waypoints.md)

Amended by [51. Vary bot departures and enclosure curves](0051-vary-bot-departures-and-enclosure-curves.md)

## Context

With `ENCLOSE_AFTER` and `ENCLOSE_TURN_RATE` global, every bot carved an identical loop — a field of them drawing the same keyhole, which reads as a machine rather than as opponents. Measured: per-bot mean trail length spanned 11.73 to 12.53, a spread of 0.80, and even that was circumstance rather than character.

## Decision

Both numbers are now per-bot, interpolated across a single `boldness` drawn from the bot's seed — a timid bot bites tight and close (reach 4.0, turn 3.2 rad/s), a bold one sweeps wide (9.0, 2.0) — plus a 30% jitter per excursion so one bot's successive loops differ too. The midpoint of each range is the value the sweep chose when there was only one.

## Consequences

The population plays at least as well: per-bot trail spread 0.80 -> 5.40, median zone 356.4 -> 358.1, share of the map held 32.2% -> 38.2%, deaths 1.85 -> 1.92 per bot per minute. The last of the old navigation state (`BotState`, keypoints, waypoints, `needs_plan`/`needs_path`, `fallback_angle`, `hunting`) went with it — all written and never read since the rewrite.

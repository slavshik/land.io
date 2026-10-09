# 123. A wall turn becomes the bot's way out

Date: 2026-10-09

## Status

Accepted

## Context

Bots sometimes span in place inside their own zone near the field's edge.
This happened mostly on country fields, after spawning or capturing by a wall.
`steer_inside` holds one exit heading per crossing of home. Wall avoidance
overrode it only inside the margin. A heading into the wall turned the bot
away inside the margin and back once it was out. The smoothed turn joined the
two into a circle that never ended. A 60 s run of every level field found
such bots in Estonia, Romania, the Netherlands, Belarus, Germany and France.

## Decision

When wall avoidance changes the heading inside home, that heading replaces
the held exit heading. The bot keeps going away from the wall until it
leaves its zone.

## Consequences

- No bot circles on any level field in the 60 s run. The level field test
  now fails on circling as well as on sticking to walls.
- Exits from homes by a wall point straight away from it, so they vary
  less there.

# 93. Steer along closing walls, not opening ones

Date: 2026-10-02

## Status

Accepted

Amends [47. The field is a convex polygon and its edge is a wall you slide along](0047-the-field-is-a-convex-polygon-and-its-edge-is-a-wall-you-slide-along.md)

## Context

The wall projection let a player slide, but its heading stayed into the
wall: straight at it, it stood still; at a slant it slid slowly. The player
asked for the heading to come round along the wall, then reported in turn:
turning on every contact stuck players to walls; judging the side by the
heading made them follow curving walls far from the steering and swing back
across their trail; snapping square-on hits to the steering stuck them on
corners. The ask that settled it: steer on closing angles, not on opening
ones.

## Decision

- On contact (the field clamp changed a moving step) the heading eases round
  along the wall by `1 − exp(−speed·dt)` of the shortest arc. A fresh contact
  goes the way the target leans, else the way the heading leans; only a dead
  square-on hit, within 2°, is left alone.
- **The turn holds** (`Steering::wall_hold`): it records the target and the
  way round the field it chose. While the target stays within 0.15 rad of
  that, the heading is not pulled back toward the target, and later contacts
  keep the same way round. So the player rounds closing corners, never turns
  back along its trail, and leaves a wall that falls away going straight.
  Moving the target hands the heading back to it.
- Humans and bots share it, on convex and concave fields.

## Consequences

- Holding the joystick into a wall runs the player along it, round closing
  corners, until the joystick moves; a full lap of the field meets its own
  trail.
- Tests: a closing square corner is rounded, not stuck in; on an L the
  player goes straight past the end of a wall the input still leans toward,
  and takes the input once it moves; a round wall is followed without turning
  back; leaning the other way slides the other way; held input in eight
  directions on every level never cuts its trail in eight seconds.
- Bots rarely touch walls: render checksums are unchanged.

# 70. Spawn at the most open cell inside the field

Date: 2026-09-28

## Status

Accepted

## Context

With many bots (`?bots=N`) some bots spawned on the same spot and killed each
other. `spawn_point` took up to 64 grid picks, each a cell with a clear
exclusion square, and fell back to the field's centre when none lay inside
the field. The default field is now round (ADR 66). With about 20 bots the
only clear cells left were in the grid's corners, outside the circle, so
every later spawn landed on the centre. A test showed 5 bots on the centre
at 20 bots and 35 at 50.

## Decision

- `Grid::spawn_position_where(seed, fits)` replaces the pick-then-check loop.
  `fits` marks cells whose whole starting zone lies inside the field. The
  engine keeps it as `spawn_fits`, rebuilt when the field changes.
- One Chebyshev distance transform gives each free cell its openness: the
  largest free square around it that fits the grid. The first choice is
  unchanged: the first allowed cell from a seeded start with the full
  `max(size / 8, 6)` clearance. When none is left, the spawn takes the most
  open allowed cell rather than a fixed point. The field's centre is used
  only when no allowed cell is free.

## Consequences

- Spawns stay separate and inside the field up to the URL maximum of 50 bots
  (`many_bots_on_a_round_field_spawn_apart`).
- A spawn costs about 0.17 ms on a crowded map (release, 100×100), against
  0.06 ms for the old fallback. Spawns are rare, so it stays well inside a
  frame.
- `Grid::spawn_position(seed)` stays as a test-only wrapper for the existing
  grid tests.

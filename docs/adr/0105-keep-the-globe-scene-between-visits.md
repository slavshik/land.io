# 105. Keep the globe scene between visits

Date: 2026-10-03

## Status

Accepted

## Context

Each return from a level to the globe rebuilt its scene: every country
meshed, a new WebGL context, shader compiles, the star map uploaded. At
6x CPU throttle that froze the screen for about 330 ms and 80 ms on every
Next. Each globe frame also read the canvas box once per pin, after the
last pin moved, forcing a layout per pin.

## Decision

- `GlobeView` builds one `GlobeScene` on first open and keeps it for the
  session. Leaving the globe calls `suspend()` (no drawing, any dive,
  turn or touch dropped) and detaches its canvas; the next visit attaches
  it and calls `resume()`, from the whole globe as before. A failed load
  is tried again next visit.
- `GlobeScene` reads the canvas box once per frame, before the pins move.
- The game is not drawn while a dived globe still covers a loading level;
  it starts drawing behind the smoke once the level is in (ADR 104).

## Consequences

- Level-to-globe at 6x throttle: 52 to 60 fps, no long tasks (was
  250/100/56 ms).
- The globe's WebGL context, geometry and star texture stay alive in GPU
  memory while a level plays.

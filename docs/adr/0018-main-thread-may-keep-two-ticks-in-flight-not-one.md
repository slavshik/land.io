# 18. Main thread may keep two ticks in flight, not one

Date: 2026-09-13

## Status

Accepted

## Context

A boolean `tickInFlight` was cleared only when the worker's reply was *processed*, and that reply runs as its own task after the current rAF callback. Landing a fraction late shut the gate and skipped the frame, pushing the next tick out a whole frame — ~18% of frames. Combined with carrying unspent time forward in `pendingDt`, a skipped frame produced one double-sized movement step, which is the lurch users reported while the FPS counter read a clean 60.

## Decision

Allow two ticks in flight.

## Consequences

`dt` max 16.8ms with two allowed, against 33.4ms with one.

# 19. Dev FPS meter shows worker tick cost and payload size

Date: 2026-09-13

## Status

Accepted

## Context

An FPS counter structurally cannot show a stall in the simulation: rAF keeps firing at 60 while the worker is late, and the same positions are simply drawn twice.

## Decision

The meter carries the WASM tick average, its per-window peak, frame bytes, and a second graph line scaled to the 16.7ms budget.

## Consequences

Safari clamps `performance.now()` to 1ms, so individual samples there read 0 or 1 — the window average is meaningful, a single sample is not.

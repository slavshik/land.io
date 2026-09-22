# 8. unionPolygonAndTrail ported from legacy

Date: 2026-03-07

## Status

Accepted

## Context

Territory capture has to merge a closed trail into the zone polygon, and legacy `Geometry.ts` already does it.

## Decision

Port the core capture algorithm, `unionPolygonAndTrail`, from legacy `Geometry.ts`.

## Consequences

The trail's exit and entry points on the polygon boundary determine which side is kept: the player's head must be inside.

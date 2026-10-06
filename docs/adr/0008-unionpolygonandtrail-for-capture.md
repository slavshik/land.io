# 8. unionPolygonAndTrail for capture

Date: 2026-03-07

## Status

Accepted

## Context

Territory capture has to merge a closed trail into the zone polygon.

## Decision

Implement the core capture algorithm as `unionPolygonAndTrail`.

## Consequences

The trail's exit and entry points on the polygon boundary determine which side is kept: the player's head must be inside.

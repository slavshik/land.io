# 7. Zone = polygon + grid cells

Date: 2026-03-07

## Status

Accepted

## Context

Rendering wants smooth zone boundaries like the original game's. Gameplay wants fast spatial queries such as `is_in_own_zone`.

## Decision

A zone has two representations: a smooth polygon boundary, built from trail points, for rendering; and grid cell ownership for O(1) spatial queries.

## Consequences

Boundaries are smooth like the original game's, and `is_in_own_zone` stays a cell lookup.

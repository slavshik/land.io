# 9. Rich Cell struct (cell.rs) added

Date: 2026-03-07

## Status

Accepted

## Context

Multiplayer collision detection will need a cell-centric game loop, with zones/players/trailRanges per cell.

## Decision

Add a rich `Cell` struct in `cell.rs`.

## Consequences

It is not wired into the game loop yet; it prepares for the cell-centric loop.

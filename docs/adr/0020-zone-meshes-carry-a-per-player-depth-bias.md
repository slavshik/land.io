# 20. Zone meshes carry a per-player depth bias

Date: 2026-09-13

## Status

Accepted

## Context

Every zone's top face sits at exactly `y = ZONE_HEIGHT` and every zone material used the same `polygonOffset`, so two zones claiming the same ground had nothing to separate them in the depth test. The winner then depended on how each polygon happened to be triangulated, which changes as the camera moves: **51% of pixels flipped zone ownership under a 0.3px camera nudge**, 68895 in a single step. That is the flicker players called z-fighting.

## Decision

`polygonOffsetUnits = 1 + ((id - 1) % 16) * 4`.

## Consequences

The tie resolves identically from every angle (0.21%, the same noise floor as zones that merely abut) without moving any geometry. Lower player id wins, so the human's zone is on top.

# 17. Zone polygons for the groove pass are collected once per tick

Date: 2026-09-13

## Status

Accepted

## Context

`update_render_buffer` built its foreign-zone list inside the per-player loop, cloning every other player's polygon for every player: ~2550 heap allocations and ~35k point copies per tick at 51 players. Phase timing put it at **96.9%** of the whole tick (1172us of 1185us at 50 bots) while all game logic — bots, movement, collisions — came to 38us.

## Decision

Collect the polygons once per tick into a flat point buffer with (owner, range, bbox) metadata, rejected by bounding box per trail and per segment, with the `near`/`hits` buffers reused.

## Consequences

1172us -> 20.9us. Output verified bit-for-bit identical by `render_buffer_checksum`. This is what CLAUDE.md's "keep allocations out of the hot path" is for.

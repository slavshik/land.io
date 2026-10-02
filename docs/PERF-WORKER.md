# Performance Reference: Spatial Index Duplication

Archived investigation of worker CPU scaling during extended player movement.

## Symptom: Growing Tick Latency (`dt`)
During extended gameplay with active trails, worker round-trip latency (`dt`) grew steadily, dropping back to baseline only when players died or completed captures.

## Root Cause: Trail Index Duplication
1. **Collinear Extension:** When moving in a straight line, `trail.add_point()` stretches the existing segment rather than creating a new one, repeatedly returning the same `segment_index`.
2. **Registration Redundancy:** With `TRAIL_SAMPLE_DIST = 0.3` and cell size `2.0`–`5.0`, traversing a single grid cell triggered ~16 registration calls.
3. **Array Inflation:** Each call pushed `(player_id, segment_index)` into `trail_index[cell]`, resulting in ~16 identical entries per cell per straight crossing.
4. **Hot-Path Multiplication:**
   - Per-tick `check_trail_collisions` iterated over every duplicate entry in each traversed cell, performing redundant intersection checks.
   - `clear_player_trail` incurred $O(N \times M)$ overhead filtering bloated vectors on captures and deaths.

## Invariant & Fix
- **Index Deduplication:** `grid.rs::register_trail_segment` verifies that `(player_id, segment_index)` is not already present in the target cell before pushing.
- **Result:** Keeps cell segment lists bounded, eliminating tick cost inflation on long trails.

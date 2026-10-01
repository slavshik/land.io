# 79. Make the tick cheaper without changing its output

Date: 2026-09-29

## Status

Accepted

## Context

The player saw a lag after zone expansions. With 15 bots, the on-screen meter
showed the WASM tick in red: about 5 ms on average on their device, with
peaks of 10 ms or more.

Before changing anything, we profiled the native build of the 510 s,
15-bot `tick_probe` with macOS `sample`, using release symbols.

- `point_in_polygon` was 26% of engine time. Most of it came from
  `Zone::update_grid_cells`, which re-stamps the capturer's whole bounding
  box on every capture and tests every cell against every edge. That was
  2.4 ms of a 3 ms capture tick for a zone a third of the field, and it grows
  with the zone: the lag after an expansion.
- The groove pass in `update_render_buffer` redid every trail segment against
  every edge of every nearby zone on every tick, although only a trail's tip
  changes between ticks.
- Bot hunting cast 3 rays against every segment of every other trail, per bot
  per tick.
- A capture ran `cut_trail_from_polygon` against every other zone, including
  ones nowhere near the trail.
- Component lookups (`hecs` type-map searches) were about 18%.
- The probe itself never took the zone updates, as the worker does each
  frame, so it copied every polygon out on every tick and overstated the
  render phase.

## Decision

Only optimisations that keep the output bit-identical. Each was checked
against the render-buffer checksum on three runs: 20 bots / 2,000 ticks,
40 bots / 6,000 ticks, and 15 bots / 20,000 ticks. All three stayed
identical, and the test suite passed.

- **Scanline grid stamping** (`Zone::update_grid_cells`). Per row, find the
  edges crossing the row's centre line once, then test each cell against
  just those, with `point_in_polygon`'s own crossing rule and arithmetic. A
  test compares it with `point_in_polygon` cell by cell on 40 outlines.
- **Banded point-in-polygon** (`geometry::BandedPolygon`). A polygon's edges
  are binned into 2-unit horizontal bands, so a point walks only the edges
  that span it. Used by `collect_enclosed` for the coins in a big zone. A
  test compares it with `point_in_polygon` on 120,000 points.
- **Skip unreachable victims.** A capture skips any zone whose box does not
  touch the trail's box. Such a zone cannot yield the two crossings a cut
  needs, and `cut_trail_from_polygon` hands it back unchanged.
- **Cached grooves.** A trail's groove over its settled segments (all but
  the last two points) is kept per player. Only the tip is worked out each
  tick. The cache is keyed on the settled points, the owner and a zone
  generation. The generation changes when any zone changes, which is
  detected by checking a persistent copy of the zones in place, with no
  per-tick copy. The per-segment logic moved into `groove_segment`, run the
  same way for cached and live segments, and each segment reuses the
  previous segment's end-point inside test. The pass's scratch vectors are
  reused instead of reallocated each tick.
- **Trail boxes for hunting.** `tick_bots` works out each huntable trail's
  box once per tick. A bot farther than the longest ray (6 units) outside it
  skips the trail, and its component lookups, entirely. That is exact
  because float subtraction rounds monotonically, so every `attack_point`
  would have rejected it.
- **Edge box pre-filter.** In `segment_polygon_hits` and
  `segment_polygon_intersection`, an edge whose box is more than 0.01 units
  from the query segment's box is skipped before the division-heavy test.
  The tests' own tolerance (`EPS` of a segment's length past either end) is
  far inside that margin. The one theoretical exception is a nearly parallel,
  ill-conditioned pair, where the old test could report a spurious hit
  between segments that do not touch.
- **One lookup per step.** `integrate_motion` fetches Transform, Steering
  and PlayerState in one `query_one_mut` instead of seven `get`s.
- **The probe takes zone updates** each tick, like the worker, so its render
  phase measures a real game.

We rejected spreading capture work over animation frames. After these
changes a capture tick is well under 1 ms, even for a zone a third of the
field with 3,000 coins on it. Deferring it would show the capture late for
no gain.

## Consequences

- Native, 15 bots, 510 s (`tick_probe`, same probe before and after):

  | | Before | After |
  |---|---|---|
  | Mean | 63 µs | 26 µs |
  | Median | 48 µs | 22 µs |
  | p99 | 411 µs | 150 µs |
  | p99.9 | 738 µs | 244 µs |
  | Bots | 18.0 µs | 5.6 µs |
  | Movement and capture | 20.2 µs | 8.4 µs |
  | Render buffer | 21.8 µs | 9.6 µs |

- A capture tick for a zone of about 30% of the field: 3.03 → 0.04 ms, and
  3.85 → 0.18 ms with 3,000 coins in it.
- In Chromium with 15 bots over 90 s, the WASM tick mean went from 0.41 to
  0.21 ms and p99 from 1.7 to 0.8 ms. The tail no longer grows over a
  session: at 60–90 s, p99 went from 2.2 to 0.5 ms and the max from 4.3 to
  1.1 ms. A device about ten times slower should see its peaks fall the same
  way.
- The WASM grew by about 7 KB, to 208.8 KB.
- Remaining costs are spread thinly. `update_trail_and_zone` still does 16
  component lookups per player per tick, and moving players still test their
  own zone every tick. Both were left alone: they are small, and the first
  would need restructuring code that calls back into the engine.

# Rust Engine Test Ledger

Append-only log for the test-coverage loop. **One target per iteration.**

## Loop protocol
1. Pick the highest-risk **Not covered** target below (top of the list wins ties).
2. Read the legacy reference (`../paper-io-legacy/source/src/utils/Geometry.ts` and friends
   per the table in [AGENTS.md](../AGENTS.md)) for edge cases discovered in production.
3. Write focused unit tests in a `#[cfg(test)] mod tests` block at the bottom of that module.
4. Run `cargo test -p paper-io-engine`. Everything must be green before the iteration ends.
5. If a test exposes a real bug: fix it, and record the bug in the log below.
6. Move the target to **Covered** and append a log entry. Then stop the iteration.

Run tests with:
```bash
PATH="$HOME/.cargo/bin:$PATH" cargo test -p paper-io-engine
```

## Conventions
- Floats: compare with an epsilon helper, never `==`.
- Name tests for the behaviour, not the function: `union_keeps_winding_when_trail_reenters`.
- Prefer a handful of sharp cases over exhaustive permutations.
- Degenerate input is in scope: empty polygons, collinear points, zero-length segments,
  duplicate vertices, NaN guards, trail endpoints exactly on a polygon edge.

## Targets

### geometry.rs — highest risk, do first
- [x] `union_polygon_and_trail` — territory capture core
- [x] `cut_trail_from_polygon` — zone-cut / PTI pairing (largest fn in the file, ~147 lines)
- [x] `find_all_pti` — ordered polygon-trail intersection pairing
- [x] `point_in_polygon` — used everywhere; boundary + on-edge cases
- [x] `segments_intersect` + `orientation` + `on_segment` — collinear/touching cases
- [x] `line_intersection`
- [x] `seg_seg_t` / `segment_polygon_hits` / `segment_polygon_intersection`
- [x] `polygon_area` — shoelace sign/winding
- [x] `closest_edge_projection` / `project_point_on_segment`
- [x] `find_point_on_polygon_edge` / `on_segment_loose`
- [x] `dedup_polygon`
- [x] `is_aligned` / `get_poly`
- [x] `circle_path`

**✅ geometry.rs complete — all 13 targets covered, 107 tests, 3 bugs fixed.**

### zone.rs
- [x] `Zone::union_with_trail`
- [x] `capture_territory`
- [x] `Zone::update_grid_cells`
- [x] `Zone::contains_point` / `init_circle`
- [x] `create_initial_zone`

**✅ zone.rs complete — all 5 targets covered, 31 tests, 1 bug fixed.**

### trail.rs
- [x] `check_self_intersection_segment` — death condition
- [x] `add_point` — collinear merge optimisation
- [x] `check_segment_intersection` / `check_live_segment_intersection`
- [x] `length` / `write_to_buffer`
- [x] `start` / `set_anchor` / `clear`

**✅ trail.rs complete — all 5 targets covered, 46 tests, 0 bugs.**

### grid.rs
- [x] `get_cells_line` — DDA rasterisation (~114 lines)
- [x] `spawn_position` — ~76 lines, seeded placement
- [x] `register_trail_segment` / `has_player_trail` / `trail_segments_at`
- [x] `world_to_cell` / `cell_to_world` round-trip
- [x] `in_bounds` / `world_extent` / `idx` / `get` / `set`
- [x] `clear_player_trail` / `clear_owner`

**✅ grid.rs complete — all 6 targets covered, 49 tests, 1 bug fixed.**

---

# 🏁 LEDGER COMPLETE — all 29 targets covered

**233 tests, from 0. Five bugs found and fixed. Nine leads open.**

| Module | Tests | Bugs |
|---|---|---|
| `geometry.rs` | 107 | 3 |
| `zone.rs` | 31 | 1 |
| `trail.rs` | 46 | 0 |
| `grid.rs` | 49 | 1 |

Run everything with:
```bash
PATH="$HOME/.cargo/bin:$PATH" cargo test -p paper-io-engine
```

**What is NOT covered:** `engine.rs` (43KB), `bot.rs` (22KB), `pathfinding.rs`,
`components.rs`, `render_buffer.rs`, `lib.rs`. Several open leads point into `engine.rs`
specifically — it is the obvious next ledger.

## Covered

- `geometry::union_polygon_and_trail` — 10 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::cut_trail_from_polygon` — 8 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::find_all_pti` — 7 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::point_in_polygon` — 6 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::orientation` / `on_segment` / `segments_intersect` — 10 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::line_intersection` — 9 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::seg_seg_t` / `segment_polygon_hits` / `segment_polygon_intersection` — 11 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::polygon_area` — 7 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::closest_edge_projection` / `project_point_on_segment` — 7 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::find_point_on_polygon_edge` / `on_segment_loose` — 9 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::dedup_polygon` — 7 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::is_aligned` / `get_poly` — 9 tests in `crates/engine/src/geometry/tests.rs`
- `geometry::circle_path` — 7 tests in `crates/engine/src/geometry/tests.rs`
- `zone::Zone::union_with_trail` — 6 tests in `crates/engine/src/zone/tests.rs`
- `zone::capture_territory` — 6 tests in `crates/engine/src/zone/tests.rs`
- `zone::Zone::update_grid_cells` — 6 tests in `crates/engine/src/zone/tests.rs`
- `zone::Zone::init_circle` / `contains_point` — 7 tests in `crates/engine/src/zone/tests.rs`
- `zone::create_initial_zone` — 6 tests in `crates/engine/src/zone/tests.rs`
- `trail::Trail::check_self_intersection_segment` — 9 tests in `crates/engine/src/trail/tests.rs`
- `trail::Trail::add_point` — 10 tests in `crates/engine/src/trail/tests.rs`
- `trail::Trail::check_segment_intersection` / `check_live_segment_intersection` — 9 tests in `crates/engine/src/trail/tests.rs`
- `trail::Trail::length` / `write_to_buffer` — 10 tests in `crates/engine/src/trail/tests.rs`
- `trail::Trail::start` / `set_anchor` / `clear` — 8 tests in `crates/engine/src/trail/tests.rs`
- `grid::Grid::get_cells_line` — 9 tests in `crates/engine/src/grid/tests.rs`
- `grid::Grid::spawn_position` — 8 tests in `crates/engine/src/grid/tests.rs`
- `grid::Grid::register_trail_segment` / `has_player_trail` / `trail_segments_at` — 9 tests in `crates/engine/src/grid/tests.rs`
- `grid::Grid::world_to_cell` / `cell_to_world` — 7 tests in `crates/engine/src/grid/tests.rs`
- `grid::Grid::new` / `world_extent` / `in_bounds` / `idx` / `get` / `set` — 8 tests in `crates/engine/src/grid/tests.rs`

## Invariants discovered (worth keeping true)
- **`point_in_polygon` treats edges as half-open**: the bottom and left edges read as
  *inside*, the top and right edges as *outside*. Confirmed by test, not by accident of
  the algorithm — this is the property that lets adjacent zones tile the grid without a
  cell being claimed by two owners. Any rewrite of this function must preserve it.
- **PTIs are emitted in polygon-edge order, not trail order.** Callers must sort by
  position along the trail before pairing intersections.
- **`clear()` drops the anchor; `start()` deliberately keeps it.** Not an oversight — the
  source says so and `engine.rs` depends on it: when a player leaves their zone it calls
  `set_anchor(prev)` and then `start(exit_point)` on the very next line. The anchor is what
  closes the visual gap between the zone polygon and the head of the ribbon, so a "tidy-up"
  that made `start()` reset it would detach every trail from its zone. The ordering
  consequence: **`set_anchor` must be called after any `clear()`, never before.**
- **One shared threshold decides whether a live stretch exists: squared distance > 1e-8
  (i.e. 1e-4 apart).** `write_to_buffer` uses it to suppress a duplicate terminal point
  that would destabilise the ribbon geometry, and `check_live_segment_intersection` uses
  the same value to decide there is nothing to collide with. Keeping them equal is what
  stops the renderer from drawing a stretch the collision code cannot see, or vice versa.
  **If one is retuned, retune both.**
- **The render buffer layout is `[anchor?] + waypoints + [live position?]`,** flat `(x,y)`
  pairs. Both bracketed parts are conditional: the anchor only when set, the live position
  only when it clears the threshold above. An empty trail with an anchor therefore emits a
  single point — two floats — which is a degenerate ribbon the renderer has to tolerate.
- **`Trail.cumulative_length` must always equal the sum of its waypoint segments.**
  It is patched incrementally in both `add_point` branches so `length()` stays O(1); if it
  drifts, every length-based rule silently misreads. A test walks a mixed run of merges and
  turns, asserting the two agree after *every* step. Same class of invariant as
  `Zone.area` vs `Zone.points`.
- **The collinear-merge tolerance is scale-dependent.** `add_point` compares an
  *unnormalised* cross product against a fixed `1e-4`, and that quantity grows with segment
  length. The same shape therefore merges at small scale and not at large: a 1e-5 kink over
  10 units reads as straight, while the same 1e-5 *relative* kink over 1000 units reads as a
  turn. Anyone retuning that constant should know it is not an angle threshold.
- **Self-intersection never inspects the segment the head is attached to.** Both the
  movement check and the head check scan segments `0..=n-3`, skipping the last committed
  segment — it shares an endpoint with the head and would otherwise register as a permanent
  collision. The consequence: **reversing straight back down the segment you are currently
  on is not fatal.** Nothing in `trail.rs` prevents a 180° turn; input handling has to.
  If direction input ever allows a reversal, this becomes a way to walk through your own
  trail.
- **Self-intersection has no grazing tolerance — touching is fatal.** A head that stops
  exactly *on* an earlier segment reports a collision just as a crossing does.
- **A stationary player skips the movement check.** When `prev == cur` only the head
  segment is tested. Two separate checks run in the moving case: the movement segment
  (`prev→cur`) and the live head (`last waypoint→cur`); neither subsumes the other, and
  a test isolates each.
- **Cell boundaries are half-open, matching `point_in_polygon`.** A cell owns its lower
  edge and not its upper one, so `world_to_cell` maps exactly `1.0` to cell 6 and `0.999`
  to cell 5 on a unit grid. Same convention as the polygon test, and for the same reason:
  it lets cells tile without any position belonging to two of them.
- **`cell_to_world` returns the cell CENTRE, and the round trip is asymmetric.**
  `cell → world → cell` is exact for every cell; `world → cell → world` quantises to the
  centre and loses the original point. Anything that round-trips a player position through
  the grid will snap it.
- **Zone ownership and trail occupancy are fully independent layers.** `clear_owner` zeroes
  `cells` and leaves `trail_index` untouched; `clear_player_trail` empties the trail index and
  leaves `cells` untouched. Neither implies the other, which is why `engine.rs` has to call
  both — and why the one site that calls only `trail.start()` (see the Leads) stands out.
- **Grid stamping is additive only; releasing cells is a separate mechanism.**
  `Zone::update_grid_cells` walks the polygon's bounding box and calls `grid.set(...)` for
  every cell centre inside — it never writes 0 and never clears. A zone therefore *cannot*
  give up grid cells through the capture path, no matter how the polygon changes. Cells are
  only released by `grid.clear_owner()` / `transfer_cut_cells()` on the cut path in
  `engine.rs`. Two tests pin both halves: capture takes a cell from another owner inside the
  new zone, and leaves a far-away cell of theirs alone.
  ⚠️ The consequence is that **polygon and grid can disagree**: shrinking a polygon without
  an explicit clear leaves stale owned cells behind. Anything that reduces a zone must
  clear before stamping.
- **`Zone.area` must always equal `polygon_area(&Zone.points)`.** The area field is the
  player's score; if it drifts from the boundary it describes, the score silently stops
  matching the territory. `union_with_trail` recomputes it on every successful union, and
  a test now asserts the two agree.
- **`Zone.head` is a fixed anchor, not the player's position.** It is set once by
  `init_circle` to the spawn centre and is never moved by `union_with_trail`. Cut decisions
  use it as the "which side is mine" reference, so it must stay inside the zone as the zone
  grows. Do not repurpose it for the live player position.
- **`circle_path` is centred on the ORIGIN and winds counter-clockwise.** Callers
  translate it themselves (`Zone::init_circle` adds the spawn centre). Anything new that
  builds a ring must do the same.
- **The starting zone's reach depends on direction.** Vertices sit at
  `INITIAL_ZONE_RADIUS = 6.0`, but edge midpoints only reach the apothem
  `6·cos(π/16) ≈ 5.885` — a 1.9% shortfall. A point at radius 5.95 is *inside* toward a
  vertex and *outside* toward an edge midpoint. Anything reasoning about "distance from
  spawn" (safe-spawn radius, initial collision immunity, bot target selection) must use
  the apothem as the guaranteed-inside radius, not the nominal 6.0.
- **The starting zone is an inscribed 16-gon, not a circle.** At `INITIAL_ZONE_RADIUS = 6.0`
  and `ZONE_TESSELLATION = 16` it encloses ≈110.21, about 2.6% under the true circle area
  of 113.10. `init_circle` records that polygon area as the opening score, so the shortfall
  is the game's real starting territory — not a rounding artefact to "correct" later.
- **`on_segment_loose` is a bounding-box test, never a containment test.** It answers
  "is this point inside the segment's box", not "is it on the segment", and is only sound
  when paired with an `orientation(...) == 0` collinearity check. Both bug #2 and bug #3
  were failures to respect this. A test now asserts the box-only behaviour explicitly so
  the pairing requirement is impossible to miss when reading the suite.
- **"On an edge" means essentially exact.** `find_point_on_polygon_edge` inherits
  `orientation`'s EPS on a cross product, so a point 0.001 off a 10-unit edge already
  reads as off it. That is why `union_polygon_and_trail` falls back to
  `closest_edge_projection` — float-drifted trail endpoints routinely miss.
- **`polygon_area` is unsigned** (`.abs()` is applied), so winding can never leak a
  negative score into the game. It is also independent of which vertex the ring starts at.
- **The world is centred on the origin** — `Grid::in_bounds` spans `±extent/2`, so zone
  coordinates stay modest and shoelace precision is not a practical concern.
- **A PTI at `trail_index = t` lies on segment `trail[t]..trail[t+1]`.** The vertices
  between an entry and an exit are therefore `in.trail_index + 1 ..= out.trail_index`,
  inclusive at both ends. Getting this wrong was bug #1.

## Leads to chase
- ~~Suspected bug in `geometry::on_segment`~~ — **confirmed and fixed in iteration 5.**
  See "Bugs fixed #2".
- **`is_aligned` compares direction signs with no tolerance.** Outside its vertical
  special case it evaluates `(dx1 > 0.0) == (dx2 > 0.0) && (dy1 > 0.0) == (dy2 > 0.0)`.
  Exact zero versus 1e-7 therefore reads as *opposite* directions —
  `is_aligned([0,0],[10,0], [2,0],[6,1e-7])` is `false` (asserted by
  `is_aligned_compares_signs_exactly_with_no_tolerance`).

  Its docstring says the inputs are collinear, which would make this fine, but callers
  feed it live trail endpoints against polygon edges, and axis-aligned keyboard movement
  produces edges with `dy` of exactly 0 — so near-collinear-but-not-exact is a realistic
  input.

  **Downstream effect — HYPOTHESIS, not verified.** In `union_polygon_and_trail` the
  `in_index == out_index` branch reverses the trail when `is_aligned` says false. Because
  the indices are equal, swapping them is a no-op, so the sole effect is the trail's
  direction. The two-iteration loop then offers "reversed trail + full ring" first instead
  of "forward trail + full ring". Those are different polygons and one of them is likely
  self-intersecting; `point_in_polygon` uses even-odd and could still accept it, yielding
  a malformed zone boundary. I have **not** constructed a failing case that reaches a bad
  zone — only shown the sign flip. Verify before changing anything: adding an epsilon here
  is a behavioural change that the Playwright snapshots should gate.
- **A zone smaller than 0.1 units is silently deleted, and its owner is killed.**
  `dedup_polygon` merges any vertex within 0.1 world units of the last survivor, so a ring
  whose vertices all fall inside that radius collapses to an **empty** `Vec` (asserted by
  `dedup_polygon_can_erase_a_polygon_smaller_than_the_threshold`). Traced through both
  callers:
  - Union side is **safe**: `Zone::union_with_trail` requires `new_poly.len() >= 3`, and
    `capture_territory` restores `old_points` otherwise. A degenerate result is discarded.
  - Cut side is **not**: `engine.rs:768` treats `new_poly.len() < 3` as "zone destroyed"
    and pushes the victim onto `to_kill`. That branch exists deliberately (the function
    returns `Some(vec![])` when the head is inside the capturer's zone), so an *accidental*
    collapse is indistinguishable from an *intentional* destruction — and it kills a player.

  Not necessarily wrong (a sub-0.1-unit zone is arguably unviable), but it is a lethal
  outcome reached by a cleanup pass rather than by gameplay, and nothing marks the two
  cases apart. Reachable after repeated cuts whittle a zone down. Worth deciding
  explicitly: either have `cut_trail_from_polygon` distinguish "destroyed" from
  "degenerate", or floor the zone size before dedup runs.
- **`in_bounds` and `world_to_cell` disagree about the far edge.**
  `in_bounds` accepts `x <= half`; `world_to_cell` floors `x + half` and rejects the result
  when it reaches `size`. A position of exactly `+half` on either axis is therefore *on the
  map* but *has no cell* — asserted by
  `world_to_cell_and_in_bounds_disagree_on_the_far_edge`. The near edge agrees, because
  `floor()` maps `-half` to cell 0.

  Consequence: `engine.rs:419` uses `in_bounds` to **kill** an out-of-bounds player rather
  than to clamp one, so a player landing exactly on the far edge survives while every cell
  lookup for them returns `None`. Requires exact float equality with `half` after
  `transform.x += fx * speed * dt`, so it is unlikely rather than impossible, and **not
  observed in play**. The clean fix is to make `in_bounds` exclusive on the upper edge so
  the two agree by construction.
- **Cell queries range-check the flattened index, not the column.**
  `has_player_trail`, `trail_segments_at` and `cell_owner` all compute `row * size + col`
  and test only that against the array length. An out-of-range **column** therefore wraps
  into the next row rather than being rejected: on a 10-wide grid,
  `has_player_trail(15, 0, p)` answers for cell `(5, 1)` — asserted by
  `trail_queries_do_not_range_check_the_column`.

  Latent: every current caller feeds in-range cells (`get_cells_line` clamps, and the
  collision loops iterate `0..size`). Left unchanged deliberately — `trail_segments_at` runs
  per cell inside the per-tick collision loop, and a correct check costs one extra
  comparison there, which is a call the owner should make rather than the loop.

  **Extent confirmed (iteration 28):** the same flaw reaches `Grid::get`, `set`, `idx` and
  `cell_owner`, which share the `row * size + col` computation —
  `get_does_not_range_check_the_column_either` shows `get(15, 0)` returning the value stored
  at `(5, 1)` on a 10-wide grid. Those four differ from the trail queries in one way that
  makes them worse: they index `self.cells` directly, so an index past the end **panics**
  rather than wrapping. Any fix should cover all six functions together.
- **`closest_edge_projection` panics on an empty polygon.** It initialises
  `best_proj = poly[0]` with no length check, so an empty slice is an index-out-of-bounds
  panic. Verified by grep that all three current callers (`geometry.rs:325`, `:327`, `:433`)
  sit behind a `polygon.len() < 3` guard, so it is **not reachable today** — but it is a
  `pub fn`, and `cut_trail_from_polygon` can itself *return* `Some(vec![])` when a zone is
  destroyed, so an empty polygon is a value that genuinely circulates. Left unchanged
  rather than inventing a return value for the empty case; the right fix is probably to
  make it take a `&[[f32;2]]` guaranteed non-empty by the caller, or return `Option`.
- **`unwrap()` in a game-loop path** — `segment_polygon_hits` sorts with
  `a.0.partial_cmp(&b.0).unwrap()` (`geometry.rs`), and it is called from
  `engine.rs:1028`, inside the tick. CLAUDE.md says "No `unwrap()` in game loop".
  A NaN coordinate would panic the whole engine. `cut_trail_from_polygon` already uses
  `.unwrap_or(std::cmp::Ordering::Equal)` for the same sort, so the in-repo fix is
  obvious. **Found by inspection, not by a failing test** — left unfixed so it does not
  ride along with an unrelated iteration. Worth a small dedicated pass, ideally
  alongside a repo-wide `unwrap()` audit of the tick path.
  **Update (iteration 11):** this is not an isolated instance. The zone-cut path in
  `engine.rs` alone has several more — e.g. `self.world.get::<&PlayerState>(victim_entity).unwrap()`
  at `:758` and `self.world.get::<&mut Zone>(victim_entity).unwrap()` at `:773`. The audit
  is a real task, not a one-liner.
- **`trail.start()` at `engine.rs:525`/`:527` is not paired with `grid.clear_player_trail()`.**
  Every *other* site that empties a trail clears the grid's segment index in the same
  breath — `engine.rs` 359/361, 683/685, 859/861, 900/902. The "just left the zone" branch
  calls `trail.start(...)`, which does `self.points.clear()` internally, with no matching
  grid clear.

  Why it matters: `seg_idx` reaches `check_segment_intersection` from
  `Grid::trail_segments_at`. Its length guard rejects an index that no longer *exists*, but
  cannot reject one that still exists and now names **different geometry** — asserted by
  `check_segment_intersection_only_guards_against_out_of_range_staleness`. A stale in-range
  index would test the wrong segment and could kill a player who crossed nothing.

  **Reachability NOT traced.** For this to bite, the grid must still hold indices for that
  player when they leave their zone, which depends on the enter/exit state machine in
  `engine.rs` — a module the loop has not reached. Either confirm the grid is always empty
  at that point, or add the missing `clear_player_trail` for symmetry with the other four
  sites.
- **A 180° reversal is unhandled across the whole trail layer.** Two independent findings
  compound:
  1. `check_self_intersection_segment` skips the segment the head is attached to, so
     reversing into it is not a collision (iteration 19).
  2. `add_point` sees a reversal as *collinear* and merges it, pulling the segment end
     backwards — so the trail gets **shorter**. Walking 10 units out and 5 back leaves
     `cumulative_length == 5`, not 15 (iteration 20,
     `add_point_shrinks_the_segment_when_walked_backwards`).

  Neither is wrong in isolation; together they mean nothing in `trail.rs` notices a
  doubling-back. The guarantee rests entirely on input handling rejecting a 180° turn.
  **Worth confirming `web/src/input.ts` / `keyboard.ts` actually does** — and note the
  engine takes a free angle, not a 4-way enum, so "reversal" may be a spectrum rather than
  a single forbidden case.
- **RESOLVED (iteration 25): spawn separation holds on the primary path, and is abandoned
  by the fallback.**
  The iteration-18 question was whether `Grid::spawn_position` enforces the ≥12.0 world-unit
  separation that `create_initial_zone` needs (it stamps last-writer-wins, so anything closer
  silently steals territory).

  **Primary path: yes, with room to spare.** Shipping parameters are
  `DEFAULT_GRID_SIZE = 30`, `DEFAULT_CELL_SIZE = 5.0`, giving
  `clear_radius = max(30/8, 6) = 6` cells = **30 world units** of required clearance against
  the 12 needed. `is_spawn_area_free` demands the whole ±6-cell square be free of both zone
  ownership and trail occupancy, and demands it fit on the grid (no corner spawns). Verified
  by test against zones and trails, and by measuring actual centre-to-centre distances.

  **Fallback path: no guarantee at all.** If no cell has a clear exclusion square,
  `spawn_position` takes *any* unowned, untrailed cell with **no distance check whatsoever**,
  and a final fallback returns `(0,0)` unchecked. Asserted by
  `spawn_position_abandons_separation_once_the_map_is_crowded`: it hands back a cell whose
  immediate neighbour is owned.

  **Is the fallback reachable?** A candidate needs a clear 13×13 square that fits inside the
  30×30 grid, so only columns/rows 6..23 qualify — 324 candidates, and a single occupied cell
  invalidates up to 169 of them. A handful of players plus their trails can plausibly exhaust
  it. **Not confirmed against a real match** — worth reproducing with the bot count the game
  actually ships before deciding whether to (a) shrink `clear_radius` progressively instead of
  giving up, or (b) accept the overlap and make `create_initial_zone` refuse rather than
  silently overwrite.

  **Update (2026-09-28): reproduced and fixed** ([ADR 70](adr/0070-spawn-at-the-most-open-cell-inside-the-field.md)).
  On the round field, 20+ bots exhausted the clear cells inside the circle, and the engine
  put the rest on the field's centre, on top of each other. `spawn_position_where` now
  keeps spawns inside the field and falls back to the most open free cell;
  `many_bots_on_a_round_field_spawn_apart` covers 50 bots.
- **Duplicate axis-ordering idiom may exist elsewhere.** The `on_segment` bug came from
  hand-rolling a containment test instead of comparing per-axis min/max. When covering
  `grid.rs` and `bot.rs`, grep for similar hand-rolled bounding-box checks
  (`< EPS &&` chains over both axes) before trusting them.

## Notes for future iterations
- **No local legacy checkout.** `../paper-io-legacy` is not present in this worktree, so
  edge cases are derived from the code's own contract rather than the legacy source.
  Clone https://github.com/slavshik/flime-paper-io if a parity check is needed.
- Tests live in `src/<module>/tests.rs` submodule files (declared with `#[cfg(test)] mod tests;`),
  not inline, to keep the large engine modules readable.
- **Open issue, not yet fixed:** `cargo` warns that `[profile.release]` in
  `crates/engine/Cargo.toml` is ignored because the crate is not the workspace root —
  so `opt-level = "s"` and `lto = true` are NOT applied to the WASM release build.
  This works against the `<500KB WASM` target in CLAUDE.md. Fix by moving the profile
  to the root `Cargo.toml`. Worth its own iteration.

## Log

| Date | Target | Tests added | Bugs found |
|---|---|---|---|
| 2026-09-07 | `geometry::union_polygon_and_trail` | 10 | None in the function. Found unrelated: engine `[profile.release]` is silently ignored (see Notes). |
| 2026-09-07 | `geometry::cut_trail_from_polygon` | 8 | **BUG FIXED** — off-by-one dropped the last interior trail vertex of every cut (see below). |
| 2026-09-07 | `geometry::find_all_pti` | 7 | None. Pinned the `trail_index` semantics that iteration 2's bug hinged on, and the out-of-trail-order emission that forces callers to sort. Logged a lead on `on_segment`. |
| 2026-09-07 | `geometry::point_in_polygon` | 6 | None. Correct on concave notches, vertex-grazing rays and either winding. Documented the half-open edge rule (see Invariants). |
| 2026-09-08 | `geometry::orientation` / `on_segment` / `segments_intersect` | 10 | **BUG FIXED** — `on_segment` missed every negative-slope segment (see below). Lead from iteration 3 confirmed. |
| 2026-09-08 | `geometry::line_intersection` | 9 | **BUG FIXED** — parallel-but-offset segments reported phantom intersections; reachable ungated from bot raycasting and zone entry/exit (see below). |
| 2026-09-08 | `geometry::seg_seg_t` / `segment_polygon_hits` / `segment_polygon_intersection` | 11 | None. Added a verified regression test for bug #3. Logged an `unwrap()` convention violation (see Leads). |
| 2026-09-08 | `geometry::polygon_area` | 7 | None. Unsigned, winding- and rotation-independent, correct on concave shapes and collinear degenerates. |
| 2026-09-08 | `geometry::closest_edge_projection` / `project_point_on_segment` | 7 | None. Pinned the lowest-index tie-break that `add_if_needed` relies on. Logged a latent empty-slice panic (see Leads). |
| 2026-09-08 | `geometry::find_point_on_polygon_edge` / `on_segment_loose` | 9 | None. Pinned "box-only" semantics as an explicit test, plus the shared-vertex tie-break and the exactness of the on-edge tolerance. |
| 2026-09-08 | `geometry::dedup_polygon` | 7 | None. Pinned the 0.1 threshold and ring-wrap behaviour. Traced a sub-threshold-collapse hazard to a player death in `engine.rs` (see Leads). |
| 2026-09-08 | `geometry::is_aligned` / `get_poly` | 9 | None. Pinned all four `get_poly` branches including the `start == end` pair. Logged an exact-sign-comparison fragility in `is_aligned` (see Leads). |
| 2026-09-08 | `geometry::circle_path` | 7 | None. **geometry.rs complete.** Pinned origin-centring, CCW winding, even spacing, and the inscribed-polygon area shortfall. |
| 2026-09-08 | `zone::Zone::union_with_trail` | 6 | None. Pinned the area/points consistency invariant and that `head` is never moved. Deleted a stale comment claiming Chaikin smoothing that the function does not do. |
| 2026-09-08 | `zone::capture_territory` | 6 | None. First tests with a real `Grid`; all predicted cell claims matched. Pinned the additive-only stamping asymmetry (see Invariants). |
| 2026-09-08 | `zone::Zone::update_grid_cells` | 6 | **BUG FIXED** — one-sided bbox clamping turned an off-grid zone into a ~4-billion-iteration hang (see below). |
| 2026-09-08 | `zone::Zone::init_circle` / `contains_point` | 7 | None. Pinned head-inside-zone at creation, boundary replacement, and the 16-gon apothem gap (see Invariants). |
| 2026-09-08 | `zone::create_initial_zone` | 6 | None. **zone.rs complete.** Pinned cell-count ≈ area sampling, player independence, and last-writer-wins on overlapping spawns (see Leads). |
| 2026-09-08 | `trail::check_self_intersection_segment` | 9 | None. Isolated the movement check from the head check with a discriminating case. Pinned the excluded-last-segment rule and touch-is-fatal (see Invariants). |
| 2026-09-08 | `trail::add_point` | 10 | None. Verified the collinearity cross product is algebraically the standard one. Pinned the cumulative-length invariant, the scale-dependent merge tolerance, and backwards shrinking (see Leads). |
| 2026-09-08 | `trail::check_segment_intersection` / `check_live_segment_intersection` | 9 | None. Pinned segment addressing, the stale-index guard's limits, and the 1e-4 live-stretch floor. Found an unpaired `trail.start()` in `engine.rs` (see Leads). |
| 2026-09-08 | `trail::length` / `write_to_buffer` | 10 | None. Pinned the buffer layout and the shared live-stretch threshold (see Invariants), plus `length`'s under-report after a doubling-back. |
| 2026-09-08 | `trail::start` / `set_anchor` / `clear` | 8 | None. **trail.rs complete.** Pinned the clear-vs-start anchor asymmetry and the set_anchor-after-clear ordering (see Invariants). |
| 2026-09-08 | `grid::get_cells_line` | 9 | **BUG FIXED** — every leftward/downward line emitted its starting cell twice, double-registering the segment in the trail index (see below). |
| 2026-09-08 | `grid::spawn_position` | 8 | None. **Answers the iteration-18 separation question** (see Leads). Two initial failures were a bad Chebyshev helper in the test, not the code. |
| 2026-09-08 | `grid::register_trail_segment` / `has_player_trail` / `trail_segments_at` | 9 | None. Added a consumer-level regression for bug #5. Logged an unchecked-column indexing hazard (see Leads). |
| 2026-09-08 | `grid::world_to_cell` / `cell_to_world` | 7 | None. Round-trip verified for all 100 cells. Found an `in_bounds` vs `world_to_cell` disagreement on the far edge (see Leads). |
| 2026-09-08 | `grid::new` / `world_extent` / `in_bounds` / `idx` / `get` / `set` | 8 | None. Confirmed the unchecked-column read reaches `get` as well, extending the iteration-26 lead. |
| 2026-09-08 | `grid::clear_player_trail` / `clear_owner` | 8 | None. **grid.rs and the whole ledger complete.** Pinned the independence of the zone and trail layers. |

## Bugs fixed

### 1. `cut_trail_from_polygon` short-cut the last interior trail vertex
**Found:** iteration 2, by `cut_follows_every_interior_trail_vertex`.

A PTI at `trail_index = t` lies on segment `trail[t]..trail[t+1]`, so the trail vertices
between an entry and an exit intersection are `in.trail_index + 1 ..= out.trail_index`.
The code used the **exclusive** range `start_t..end_t`, dropping `trail[out.trail_index]`
— the final vertex before the trail leaves the polygon.

Effect: every zone cut was made along a straight chord that skipped the trail's last
corner, so victims kept territory the attacker had actually enclosed. In the regression
test the victim kept 40 units instead of 30 — a 33% error on a single cut. The error
scales with how sharp that last corner is.

**Fix:** `for t in start_t..=end_t` in `crates/engine/src/geometry.rs`.

### 2. `geometry::on_segment` missed every negative-slope segment
**Found:** iteration 5, by `on_segment_accepts_points_on_any_slope` — predicted as a lead
in iteration 3 and confirmed test-first.

The containment check was two clauses, each requiring `x` **and** `y` to be ordered the
same way between the segment's endpoints:
```rust
(q[1]-p[1]) < EPS && (p[1]-r[1]) < EPS && (q[0]-p[0]) < EPS && (p[0]-r[0]) < EPS
|| (r[1]-p[1]) < EPS && (p[1]-q[1]) < EPS && (r[0]-p[0]) < EPS && (p[0]-q[0]) < EPS
```
A segment whose `x` rises while `y` falls satisfies neither clause, so
`on_segment([0,10], [10,0], [5,5])` returned `false` for a point sitting exactly on the
segment. Horizontal, vertical and positive-slope segments all worked, which is why it
survived: the failure is invisible on three of the four cases you would try by hand.

Effect: `segments_intersect` and `line_intersection` reach `on_segment` only in their
collinear/parallel branches, so ordinary crossings were unaffected. What was missed is
*collinear overlap on an anti-diagonal* — a trail running along a zone edge that heads
down-right or up-left registered as no intersection at all.

**Fix:** `on_segment` now delegates to `on_segment_loose`, which already did the correct
per-axis min/max containment. The duplicate logic is gone, so the two cannot drift again.

**Checked and clean:** `trail.rs` has its own separate `on_segment`; it uses per-axis
`min`/`max` and is correct. The bug was confined to `geometry.rs`.

### 3. `geometry::line_intersection` reported phantom hits between parallel segments
**Found:** iteration 6, by `line_intersection_returns_none_for_parallel_offset_segments`
and `line_intersection_handles_degenerate_zero_length_segments`.

When `denom ≈ 0` (parallel), the function fell through to four `on_segment` calls to find
an overlapping endpoint. But `on_segment` is a *bounding-box* containment test, and it was
never established that the two segments are **collinear**. Two parallel segments offset
perpendicular to each other have overlapping boxes, so:
`line_intersection([0,0],[10,10], [1,0],[11,10])` returned `Some([10,10])` — a point lying
on neither segment (the second is `y = x - 1`). A zero-length segment anywhere inside the
other's bounding box did the same.

**Reachability — this was the worst-placed of the three.** `line_intersection` is called
*ungated* from the hottest paths; only the territory-cut path checked `segments_intersect`
first:
| Call site | Path | Gated? |
|---|---|---|
| `bot.rs:260`, `bot.rs:286` | bot obstacle raycasting | **no** |
| `geometry.rs:373` in `segment_polygon_intersection` → `bot.rs:357/359/379` | bot vision | **no** |
| ↳ also → `engine.rs:463`, `engine.rs:515` | zone entry/exit detection | **no** |
| `geometry.rs:577` in `find_all_pti` | territory cuts | yes |

So a bot casting a ray parallel to a trail or zone edge could see a phantom obstacle at a
bogus location, and a player moving parallel to their own zone edge could produce a phantom
entry/exit point feeding capture logic.

**Fix:** the parallel branch now requires `orientation(p1,q1,p2) == 0 && orientation(p2,q2,p1) == 0`
before any containment test. Both directions are needed — a zero-length segment is
trivially collinear with everything, so a single check does not catch it.

### 4. `Zone::update_grid_cells` hung on a zone lying off the world edge
**Found:** iteration 16, by reading the bound arithmetic and confirming it numerically
before running the function (deliberately — the failure mode is a hang, not a panic).

The four bounds each clamped one end only:
```rust
let col_min = (((min_x + half) / cs).floor() as i32).max(0) as u32;              // low end only
let col_max = (((max_x + half) / cs).ceil() as i32).min(grid.size as i32 - 1) as u32; // high end only
```
For a polygon entirely left of the world (x in [-100,-90], half=10, cs=1), `col_max`
evaluates to `-80i32`, which `.min(19)` leaves at `-80`, and `as u32` turns into
**4 294 967 216**. The stamping loop then runs `0..=4_294_967_216`, calling
`point_in_polygon` each time. It never panics and never finishes — it locks the engine.
The mirror case (entirely *right* of the world) was already safe by luck: `col_min` ends
up above `col_max`, and a reversed Rust range is simply empty.

**Fix:** clamp both ends of every bound with `.clamp(0, last)`, plus an early return for
`grid.size == 0` (which would otherwise make `clamp(0, -1)` panic). No behavioural change
for in-bounds polygons — clamping is a no-op when the value is already in range.

**Reachability: NOT demonstrated.** I did not find a live path that produces an off-grid
zone polygon. Zone growth is driven by in-bounds trails, and although `Zone` derives
`Deserialize`, the engine exposes no `serde_json::from_*` entry point — snapshots are
serialised *out* for bug reports and reloaded through the normal API in TypeScript. Treat
this as a latent robustness hole that was worth closing because the fix is a no-op for
valid input and the failure mode is unusually bad.

⚠️ **The regression test cannot be validated by reverting the fix** — reverting makes the
suite hang rather than fail. The evidence is the arithmetic, confirmed numerically in
isolation before the fix went in.

### 5. `Grid::get_cells_line` emitted the starting cell twice for leftward/downward lines
**Found:** iteration 24, by `get_cells_line_walks_a_horizontal_run_right_to_left` and three
sibling tests.

The traversal sets `shift = 1` when the dominant delta is positive and `0` when it is
negative:
```rust
let shift = if dx > 0.0 { 1 } else { 0 };
let mut ci = i + shift;
```
So a rightward line starts its loop on the cell *after* the origin, while a leftward line
starts on the origin itself. That first iteration exists for a reason — it computes where
the line leaves the starting cell, and legitimately emits a new cell when the row changes
— but when the row does **not** change (every axis-aligned move, and shallow diagonals) it
re-emits the cell already pushed as the start. Same story for `dy < 0` in the vertical
branch.

Observed: `(4,0) → (0,0)` returned `[(4,0), (4,0), (3,0), (2,0), (1,0), (0,0)]`.

Effect: `Grid::register_trail_segment` writes one `(player_id, segment_index)` entry into
`trail_index` **per returned cell**, and one key into `player_trail_cells`. A duplicate
therefore double-registers the segment in the collision index and double-counts the cleanup
key. Not corrupting — `check_segment_intersection` just runs twice on the same geometry,
and `clear_player_trail` uses `retain` so removal is still complete — but it is wasted work
and wasted memory in the per-tick hot path that CLAUDE.md explicitly asks to keep lean, on
half of all movement directions.

**Fix:** guard the in-loop push against repeating the previous cell, matching the guard the
final push already used. Suppresses only *consecutive* duplicates, so the positive-direction
paths are unchanged.

⚠️ **Verification still owed:** this changes gameplay-visible zone geometry. The Playwright
snapshot baselines in `web/tests/__screenshots__/` were recorded against the buggy
behaviour and may legitimately need re-recording. This worktree has no `node_modules`
or `crates/engine/pkg`, so the suite was not run here. Before merging:
```bash
cd crates/engine && wasm-pack build --target web --out-dir pkg
cd web && bun install && npx playwright install chromium && npx playwright test
```

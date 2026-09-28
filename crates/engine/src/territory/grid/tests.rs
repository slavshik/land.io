//! Unit tests for `grid`. See `docs/TEST-LEDGER.md`.

use super::*;

/// 10x10 grid of 1.0-unit cells: world spans [-5, 5], and cell `i` covers
/// world `[i-5, i-4)`. Cell (col,row) has its centre at (col-4.5, row-4.5).
fn test_grid() -> Grid {
    Grid::new(10, 1.0)
}

/// World coordinate of a cell centre, for writing readable line endpoints.
fn centre(col: i32, row: i32) -> (f32, f32) {
    (col as f32 - 4.5, row as f32 - 4.5)
}

fn manhattan(a: (u32, u32), b: (u32, u32)) -> u32 {
    a.0.abs_diff(b.0) + a.1.abs_diff(b.1)
}

// =====================================================================
// Grid::clear_player_trail / clear_owner
//
// Two independent layers: `cells` holds zone ownership, `trail_index` +
// `trail_cells` hold trail occupancy. Each clear touches exactly one.
// =====================================================================

#[test]
fn clear_player_trail_removes_every_trace_of_that_player() {
    let mut g = test_grid();
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));
    assert!(g.has_player_trail(2, 0, 1));

    g.clear_player_trail(1);
    for col in 0..10u32 {
        assert!(
            !g.has_player_trail(col, 0, 1),
            "cell ({col},0) still holds player 1's trail"
        );
    }
}

#[test]
fn clear_player_trail_spares_the_other_players_in_a_shared_cell() {
    let mut g = test_grid();
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));
    g.register_trail_segment(2, 0, centre(2, 4), centre(2, 0));
    assert_eq!(g.trail_segments_at(2, 0).len(), 2);

    g.clear_player_trail(1);
    assert_eq!(
        g.trail_segments_at(2, 0),
        &[(2u8, 0usize)],
        "only player 2 should be left in the contested cell"
    );
}

#[test]
fn clear_player_trail_updates_the_debug_layer() {
    let mut g = test_grid();
    g.register_trail_segment(4, 0, centre(0, 0), centre(4, 0));
    g.register_trail_segment(6, 0, centre(2, 4), centre(2, 0));
    let shared = g.idx(2, 0);
    assert_eq!(g.trail_cells[shared], 255, "contested");

    g.clear_player_trail(6);
    assert_eq!(g.trail_cells[shared], 4, "back to a single owner");

    g.clear_player_trail(4);
    assert_eq!(g.trail_cells[shared], 0, "and then empty");
}

#[test]
fn clear_player_trail_is_idempotent_and_safe_for_unknown_players() {
    let mut g = test_grid();
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));

    g.clear_player_trail(1);
    g.clear_player_trail(1); // second call has no bookkeeping left to find
    g.clear_player_trail(200); // never had a trail at all

    assert!(g.trail_segments_at(2, 0).is_empty());
}

#[test]
fn clear_player_trail_leaves_zone_ownership_alone() {
    let mut g = test_grid();
    g.set(2, 0, 1);
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));

    g.clear_player_trail(1);
    assert_eq!(
        g.get(2, 0),
        1,
        "clearing a trail must not surrender the zone underneath it"
    );
}

#[test]
fn clear_owner_zeroes_only_that_owners_cells() {
    let mut g = test_grid();
    g.set(1, 1, 1);
    g.set(2, 2, 1);
    g.set(3, 3, 2);

    g.clear_owner(1);
    assert_eq!(g.get(1, 1), 0);
    assert_eq!(g.get(2, 2), 0);
    assert_eq!(g.get(3, 3), 2, "player 2 keeps their territory");
}

#[test]
fn clear_owner_is_a_no_op_for_a_player_holding_nothing() {
    let mut g = test_grid();
    g.set(1, 1, 1);
    g.clear_owner(9);
    assert_eq!(g.get(1, 1), 1);
}

#[test]
fn clear_owner_leaves_the_trail_layer_alone() {
    // The counterpart to the additive-stamping invariant: releasing zone cells
    // says nothing about trails, so the engine has to clear both explicitly.
    let mut g = test_grid();
    g.set(2, 0, 1);
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));

    g.clear_owner(1);
    assert_eq!(g.get(2, 0), 0, "the zone cell was released");
    assert!(
        g.has_player_trail(2, 0, 1),
        "but the trail through it survives — the two layers are independent"
    );
}

// =====================================================================
// Grid::new / world_extent / in_bounds / idx / get / set
// =====================================================================

#[test]
fn new_allocates_an_empty_grid_of_the_requested_size() {
    let g = test_grid();
    assert_eq!(g.cells_len(), 100, "10x10 cells");
    assert_eq!(g.trail_cells_len(), 100, "the trail layer matches");
    for row in 0..10u32 {
        for col in 0..10u32 {
            assert_eq!(g.get(col, row), 0, "cell ({col},{row}) should start unowned");
        }
    }
}

#[test]
fn world_extent_is_size_times_cell_size() {
    assert_eq!(test_grid().world_extent(), 10.0);
    assert_eq!(prod_grid().world_extent(), 200.0, "100 cells of 2.0 units");
    assert_eq!(Grid::new(0, 5.0).world_extent(), 0.0);
}

#[test]
fn in_bounds_accepts_the_whole_closed_square() {
    let g = test_grid();
    assert!(g.in_bounds(0.0, 0.0), "centre");
    assert!(g.in_bounds(-5.0, -5.0), "lower-left corner is inside");
    assert!(g.in_bounds(5.0, 5.0), "upper-right corner is inside — see the Leads note");
    assert!(g.in_bounds(5.0, -5.0));
}

#[test]
fn in_bounds_rejects_anything_past_the_edge() {
    let g = test_grid();
    assert!(!g.in_bounds(5.001, 0.0));
    assert!(!g.in_bounds(-5.001, 0.0));
    assert!(!g.in_bounds(0.0, 5.001));
    assert!(!g.in_bounds(0.0, -5.001));
    assert!(!g.in_bounds(100.0, 100.0));
}

#[test]
fn idx_is_row_major() {
    let g = test_grid();
    assert_eq!(g.idx(0, 0), 0);
    assert_eq!(g.idx(1, 0), 1, "the next column is the next slot");
    assert_eq!(g.idx(0, 1), 10, "the next row is a whole stride away");
    assert_eq!(g.idx(9, 9), 99, "the last cell");
}

#[test]
fn set_then_get_round_trips_and_touches_nothing_else() {
    let mut g = test_grid();
    g.set(3, 7, 42);
    assert_eq!(g.get(3, 7), 42);

    let mut others = 0;
    for row in 0..10u32 {
        for col in 0..10u32 {
            if (col, row) != (3, 7) && g.get(col, row) != 0 {
                others += 1;
            }
        }
    }
    assert_eq!(others, 0, "{others} unrelated cells were disturbed");
}

#[test]
fn set_overwrites_a_previous_owner() {
    let mut g = test_grid();
    g.set(4, 4, 1);
    g.set(4, 4, 2);
    assert_eq!(g.get(4, 4), 2, "last writer wins, with no merge or refusal");
}

#[test]
fn get_does_not_range_check_the_column_either() {
    // HAZARD, same shape as the trail queries (iteration 26): `idx` is
    // `row * size + col` with no per-axis check, so an out-of-range column
    // silently reads the next row. Unlike the trail queries, an index past
    // the end of `cells` would panic outright rather than wrap.
    let mut g = test_grid();
    g.set(5, 1, 77);
    assert_eq!(g.get(5, 1), 77);
    assert_eq!(
        g.get(15, 0),
        77,
        "column 15 on a 10-wide grid is answered as (5,1)"
    );
}

// =====================================================================
// Grid::world_to_cell / cell_to_world
// =====================================================================

#[test]
fn cell_to_world_returns_the_centre_of_the_cell() {
    let g = test_grid();
    assert_eq!(g.cell_to_world(0, 0), (-4.5, -4.5), "lower-left cell");
    assert_eq!(g.cell_to_world(9, 9), (4.5, 4.5), "upper-right cell");
    assert_eq!(g.cell_to_world(5, 5), (0.5, 0.5));
}

#[test]
fn cell_to_world_then_world_to_cell_round_trips_every_cell() {
    let g = test_grid();
    for row in 0..10u32 {
        for col in 0..10u32 {
            let (x, y) = g.cell_to_world(col, row);
            assert_eq!(
                g.world_to_cell(x, y),
                Some((col, row)),
                "cell ({col},{row}) did not survive the round trip via ({x}, {y})"
            );
        }
    }
}

#[test]
fn world_to_cell_then_cell_to_world_snaps_to_the_cell_centre() {
    // The reverse trip is lossy by design — it quantises to the grid.
    let g = test_grid();
    let (col, row) = g.world_to_cell(1.2, 3.7).unwrap();
    assert_eq!((col, row), (6, 8));
    assert_eq!(
        g.cell_to_world(col, row),
        (1.5, 3.5),
        "the original point is not recovered, only its cell centre"
    );
}

#[test]
fn world_to_cell_treats_cell_boundaries_as_half_open() {
    // A cell owns its lower edge and not its upper one — the same convention
    // point_in_polygon uses, which is what lets cells tile without overlap.
    let g = test_grid();
    assert_eq!(g.world_to_cell(1.0, 0.0).unwrap().0, 6, "exactly on cell 6's edge");
    assert_eq!(
        g.world_to_cell(0.999, 0.0).unwrap().0,
        5,
        "a hair below belongs to cell 5"
    );
}

#[test]
fn world_to_cell_rejects_points_outside_the_grid() {
    let g = test_grid();
    assert_eq!(g.world_to_cell(-5.0, -5.0), Some((0, 0)), "the lower edge is inside");
    assert!(g.world_to_cell(-5.001, 0.0).is_none());
    assert!(g.world_to_cell(0.0, -5.001).is_none());
    assert!(g.world_to_cell(50.0, 0.0).is_none());
}

#[test]
fn world_to_cell_and_in_bounds_disagree_on_the_far_edge() {
    // HAZARD, asserted as observed behaviour. `in_bounds` accepts the upper
    // edge (`x <= half`), while `world_to_cell` floors it to `col == size` and
    // rejects it. A position of exactly +half is therefore "on the map" but
    // has no cell. The engine used in_bounds to kill players; now the field
    // (`field.rs`) holds every player EDGE_MARGIN inside the edge, so no
    // player can stand on it and in_bounds is test-only. The disagreement is
    // kept pinned for anything that queries the edge itself. See Leads in
    // docs/TEST-LEDGER.md.
    let g = test_grid();
    let half = g.world_extent() * 0.5;

    assert!(g.in_bounds(half, 0.0), "in_bounds accepts the far edge");
    assert!(
        g.world_to_cell(half, 0.0).is_none(),
        "but there is no cell there"
    );

    // The near edge agrees, because floor() maps it to cell 0.
    assert!(g.in_bounds(-half, 0.0));
    assert!(g.world_to_cell(-half, 0.0).is_some());
}

#[test]
fn cell_to_world_does_not_range_check_its_input() {
    // Pure arithmetic: an out-of-range cell yields a position outside the
    // world rather than a panic or a clamp.
    let g = test_grid();
    let (x, y) = g.cell_to_world(20, 20);
    assert_eq!((x, y), (15.5, 15.5));
    assert!(!g.in_bounds(x, y));
}

// =====================================================================
// Grid::register_trail_segment / has_player_trail / trail_segments_at
//
// The spatial index behind trail collision: a segment is rasterised to
// cells, and each cell records (player_id, segment_index).
// =====================================================================

#[test]
fn register_trail_segment_marks_every_cell_the_segment_crosses() {
    let mut g = test_grid();
    let a = centre(0, 0);
    let b = centre(4, 0);
    let expected = g.get_cells_line(a.0, a.1, b.0, b.1);

    g.register_trail_segment(1, 0, a, b);
    for &(col, row) in &expected {
        assert!(
            g.has_player_trail(col, row, 1),
            "cell ({col},{row}) is on the segment but has no trail"
        );
    }
    assert!(!g.has_player_trail(9, 9, 1), "a cell nowhere near it stays clear");
}

#[test]
fn register_trail_segment_records_the_segment_index() {
    let mut g = test_grid();
    g.register_trail_segment(3, 7, centre(0, 0), centre(2, 0));
    assert_eq!(g.trail_segments_at(1, 0), &[(3u8, 7usize)]);
}

#[test]
fn register_trail_segment_writes_one_entry_per_cell_even_walking_left() {
    // Regression for bug #5 at the consumer: the duplicate cell that
    // get_cells_line used to emit for leftward lines became a duplicate
    // (player, segment) entry right here.
    let mut g = test_grid();
    g.register_trail_segment(1, 0, centre(4, 0), centre(0, 0));
    for col in 0..=4u32 {
        assert_eq!(
            g.trail_segments_at(col, 0).len(),
            1,
            "cell ({col},0) holds {:?}",
            g.trail_segments_at(col, 0)
        );
    }
}

#[test]
fn register_trail_segment_accumulates_several_segments_in_one_cell() {
    let mut g = test_grid();
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));
    g.register_trail_segment(1, 1, centre(2, 4), centre(2, 0));

    let shared = g.trail_segments_at(2, 0);
    assert_eq!(shared.len(), 2, "both segments pass through here: {:?}", shared);
    assert!(shared.contains(&(1, 0)) && shared.contains(&(1, 1)));
}

#[test]
fn has_player_trail_distinguishes_between_players() {
    let mut g = test_grid();
    g.register_trail_segment(1, 0, centre(0, 0), centre(4, 0));
    g.register_trail_segment(2, 0, centre(0, 5), centre(4, 5));

    assert!(g.has_player_trail(2, 0, 1));
    assert!(!g.has_player_trail(2, 0, 2), "player 2 is not on this row");
    assert!(g.has_player_trail(2, 5, 2));
    assert!(!g.has_player_trail(2, 5, 1));
}

#[test]
fn trail_cells_debug_value_flags_contested_cells() {
    let mut g = test_grid();
    g.register_trail_segment(4, 0, centre(0, 0), centre(4, 0));
    let solo = g.idx(2, 0);
    assert_eq!(g.trail_cells[solo], 4, "one owner is reported by id");

    g.register_trail_segment(6, 0, centre(2, 4), centre(2, 0));
    assert_eq!(
        g.trail_cells[solo], 255,
        "two owners in a cell are reported as contested"
    );
}

#[test]
fn trail_queries_are_empty_for_a_grid_with_no_trails() {
    let g = test_grid();
    assert!(g.trail_segments_at(5, 5).is_empty());
    assert!(!g.has_player_trail(5, 5, 1));
}

#[test]
fn register_trail_segment_ignores_geometry_outside_the_world() {
    let mut g = test_grid();
    g.register_trail_segment(1, 0, (-500.0, -500.0), (-400.0, -400.0));
    for row in 0..10u32 {
        for col in 0..10u32 {
            assert!(
                !g.has_player_trail(col, row, 1),
                "cell ({col},{row}) picked up an off-world segment"
            );
        }
    }
}

#[test]
fn trail_queries_do_not_range_check_the_column() {
    // HAZARD, asserted as observed behaviour. Both queries compute
    // `row * size + col` and only check the result against the array length,
    // so an out-of-range COLUMN silently wraps into the next row instead of
    // being rejected. Every current caller feeds them in-range cells, so this
    // is latent — see Leads in docs/TEST-LEDGER.md.
    let mut g = test_grid();
    let c = centre(5, 1);
    g.register_trail_segment(1, 0, c, (c.0 + 0.1, c.1));
    assert!(g.has_player_trail(5, 1, 1), "the trail really is at (5,1)");

    // (15, 0) is off the grid, but 0*10 + 15 == 1*10 + 5, so it answers for (5,1).
    assert!(
        g.has_player_trail(15, 0, 1),
        "an out-of-range column is answered as if it were the next row"
    );
    assert_eq!(g.trail_segments_at(15, 0), g.trail_segments_at(5, 1));
}

// =====================================================================
// Grid::spawn_position
//
// Production runs DEFAULT_GRID_SIZE = 100 at DEFAULT_CELL_SIZE = 2.0, so
// clear_radius = max(100/8, 6) = 12 cells = 24 world units. Two initial
// zones need 2 x INITIAL_ZONE_RADIUS = 12 world units between centres to
// avoid overlapping, so the margin is wide — while the primary scan
// succeeds. See the fallback test at the end.
// =====================================================================

/// A grid with the shipping parameters.
fn prod_grid() -> Grid {
    Grid::new(
        crate::engine::DEFAULT_GRID_SIZE,
        crate::engine::DEFAULT_CELL_SIZE,
    )
}

fn clear_radius_of(g: &Grid) -> i32 {
    (g.size as i32 / 8).max(6)
}

/// Chebyshev distance in cells from a world point to the nearest owned or
/// trail-occupied cell. `None` when the grid is completely empty.
fn cells_to_nearest_occupant(g: &Grid, x: f32, y: f32) -> Option<i32> {
    let (col, row) = g.world_to_cell(x, y)?;
    let mut best: Option<i32> = None;
    for r in 0..g.size {
        for c in 0..g.size {
            let i = g.idx(c, r);
            if g.cells[i] != 0 || g.trail_cells[i] != 0 {
                let d = (c as i32 - col as i32)
                    .abs()
                    .max((r as i32 - row as i32).abs());
                best = Some(best.map_or(d, |b: i32| b.min(d)));
            }
        }
    }
    best
}

#[test]
fn spawn_position_is_deterministic_for_a_given_seed() {
    let g = prod_grid();
    assert_eq!(g.spawn_position(7), g.spawn_position(7));
    assert_eq!(g.spawn_position(0), g.spawn_position(0));
}

#[test]
fn spawn_position_returns_a_point_inside_the_world() {
    let g = prod_grid();
    for seed in 0..40u32 {
        let (x, y) = g.spawn_position(seed);
        assert!(
            g.in_bounds(x, y),
            "seed {seed} spawned at ({x}, {y}), outside the world"
        );
    }
}

#[test]
fn spawn_position_keeps_the_whole_clear_radius_on_the_grid() {
    // No corner spawns: the entire exclusion square has to fit.
    let g = prod_grid();
    let r = clear_radius_of(&g);
    for seed in 0..40u32 {
        let (x, y) = g.spawn_position(seed);
        let (col, row) = g.world_to_cell(x, y).expect("spawn must be on the grid");
        assert!(
            col as i32 - r >= 0 && col as i32 + r < g.size as i32,
            "seed {seed} spawned at column {col}, too close to a vertical edge"
        );
        assert!(
            row as i32 - r >= 0 && row as i32 + r < g.size as i32,
            "seed {seed} spawned at row {row}, too close to a horizontal edge"
        );
    }
}

#[test]
fn spawn_position_stays_clear_of_existing_zones() {
    let mut g = prod_grid();
    let first = g.spawn_position(1);
    crate::territory::zone::create_initial_zone(&mut g, first.0, first.1, 1);

    let r = clear_radius_of(&g);
    let second = g.spawn_position(2);
    let gap = cells_to_nearest_occupant(&g, second.0, second.1)
        .expect("the first zone occupies cells");
    assert!(
        gap > r,
        "the new spawn sits {gap} cells from an occupied cell, inside the {r}-cell exclusion"
    );
}

#[test]
fn spawn_position_separates_zones_by_more_than_two_radii() {
    // The guarantee zone.rs depends on: create_initial_zone stamps
    // last-writer-wins, so anything closer than 2 x INITIAL_ZONE_RADIUS
    // (12.0 world units) would silently steal territory.
    let mut g = prod_grid();
    let a = g.spawn_position(11);
    crate::territory::zone::create_initial_zone(&mut g, a.0, a.1, 1);
    let b = g.spawn_position(29);
    crate::territory::zone::create_initial_zone(&mut g, b.0, b.1, 2);
    let c = g.spawn_position(53);

    for (name, p) in [("a-b", (a, b)), ("a-c", (a, c)), ("b-c", (b, c))]
        .map(|(n, (p, q))| (n, (p.0 - q.0, p.1 - q.1)))
    {
        let d = (p.0 * p.0 + p.1 * p.1).sqrt();
        assert!(
            d > 12.0,
            "{name} spawned {d} apart; two zones of radius 6 would overlap"
        );
    }
}

#[test]
fn spawn_position_avoids_cells_occupied_by_a_trail() {
    let mut g = prod_grid();
    // Lay a trail straight across the middle of the map.
    g.register_trail_segment(9, 0, (-70.0, 0.0), (70.0, 0.0));

    let r = clear_radius_of(&g);
    for seed in 0..20u32 {
        let (x, y) = g.spawn_position(seed);
        let gap = cells_to_nearest_occupant(&g, x, y).expect("the trail occupies cells");
        assert!(
            gap > r,
            "seed {seed} spawned {gap} cells from the trail, inside the {r}-cell exclusion"
        );
    }
}

#[test]
fn spawn_position_returns_the_origin_for_a_zero_sized_grid() {
    let g = Grid::new(0, 5.0);
    assert_eq!(g.spawn_position(3), (0.0, 0.0), "no cells, no panic");
}

#[test]
fn spawn_position_takes_the_last_free_cell_once_the_map_is_crowded() {
    // When no cell has a clear exclusion square, the fallback takes the most
    // open free cell. With one free cell left, that is the one, hemmed in.
    let mut g = prod_grid();
    for row in 0..g.size {
        for col in 0..g.size {
            g.set(col, row, 1);
        }
    }
    // Leave exactly one free cell, hemmed in on every side.
    g.set(5, 5, 0);

    let (x, y) = g.spawn_position(4);
    assert_eq!(
        g.world_to_cell(x, y),
        Some((5, 5)),
        "the fallback should find the only free cell"
    );

    let gap = cells_to_nearest_occupant(&g, x, y).expect("everything else is owned");
    assert_eq!(
        gap, 1,
        "and it hands back a cell with an owned neighbour — no separation whatsoever"
    );
}

// =====================================================================
// Grid::get_cells_line
//
// "Exact grid traversal, no gaps" — the spatial index for trail
// collision is built from this, so every cell the segment touches must
// appear, and none must appear twice.
// =====================================================================

#[test]
fn get_cells_line_returns_one_cell_when_both_ends_share_it() {
    let g = test_grid();
    let cells = g.get_cells_line(-4.5, -4.5, -4.4, -4.4);
    assert_eq!(cells, vec![(0, 0)]);
}

#[test]
fn get_cells_line_walks_a_horizontal_run_left_to_right() {
    let g = test_grid();
    let (ax, ay) = centre(0, 0);
    let (bx, by) = centre(4, 0);
    assert_eq!(
        g.get_cells_line(ax, ay, bx, by),
        vec![(0, 0), (1, 0), (2, 0), (3, 0), (4, 0)]
    );
}

#[test]
fn get_cells_line_walks_a_horizontal_run_right_to_left() {
    let g = test_grid();
    let (ax, ay) = centre(4, 0);
    let (bx, by) = centre(0, 0);
    assert_eq!(
        g.get_cells_line(ax, ay, bx, by),
        vec![(4, 0), (3, 0), (2, 0), (1, 0), (0, 0)],
        "the reverse of a run must be the reverse of its cells"
    );
}

#[test]
fn get_cells_line_walks_a_vertical_run_upward() {
    let g = test_grid();
    let (ax, ay) = centre(0, 0);
    let (bx, by) = centre(0, 4);
    assert_eq!(
        g.get_cells_line(ax, ay, bx, by),
        vec![(0, 0), (0, 1), (0, 2), (0, 3), (0, 4)]
    );
}

#[test]
fn get_cells_line_walks_a_vertical_run_downward() {
    let g = test_grid();
    let (ax, ay) = centre(0, 4);
    let (bx, by) = centre(0, 0);
    assert_eq!(
        g.get_cells_line(ax, ay, bx, by),
        vec![(0, 4), (0, 3), (0, 2), (0, 1), (0, 0)]
    );
}

#[test]
fn get_cells_line_never_emits_the_same_cell_twice_in_a_row() {
    // Duplicates are not cosmetic: register_trail_segment records one
    // (player, segment) entry per returned cell, so a repeat double-registers
    // the segment in the collision index and double-counts the cleanup key.
    let g = test_grid();
    let probes = [
        (centre(0, 0), centre(4, 0)),
        (centre(4, 0), centre(0, 0)),
        (centre(0, 0), centre(0, 4)),
        (centre(0, 4), centre(0, 0)),
        (centre(0, 0), centre(4, 1)),
        (centre(4, 1), centre(0, 0)),
        (centre(1, 4), centre(4, 1)),
        (centre(4, 1), centre(1, 4)),
    ];
    for (a, b) in probes {
        let cells = g.get_cells_line(a.0, a.1, b.0, b.1);
        assert!(
            cells.windows(2).all(|w| w[0] != w[1]),
            "{:?} -> {:?} repeated a cell: {:?}",
            a,
            b,
            cells
        );
    }
}

#[test]
fn get_cells_line_leaves_no_gaps() {
    // Consecutive cells must be 4-connected, or a trail could pass through a
    // cell that never learns about it.
    let g = test_grid();
    let probes = [
        (centre(0, 0), centre(4, 1)),
        (centre(4, 1), centre(0, 0)),
        (centre(1, 4), centre(4, 1)),
        (centre(0, 0), centre(9, 9)),
        (centre(9, 0), centre(0, 9)),
    ];
    for (a, b) in probes {
        let cells = g.get_cells_line(a.0, a.1, b.0, b.1);
        for w in cells.windows(2) {
            assert_eq!(
                manhattan(w[0], w[1]),
                1,
                "{:?} -> {:?} jumped from {:?} to {:?}: {:?}",
                a,
                b,
                w[0],
                w[1],
                cells
            );
        }
    }
}

#[test]
fn get_cells_line_starts_and_ends_on_the_endpoint_cells() {
    let g = test_grid();
    for (a, b) in [
        (centre(0, 0), centre(4, 1)),
        (centre(4, 1), centre(0, 0)),
        (centre(2, 7), centre(8, 3)),
    ] {
        let cells = g.get_cells_line(a.0, a.1, b.0, b.1);
        let first = g.world_to_cell(a.0, a.1).unwrap();
        let last = g.world_to_cell(b.0, b.1).unwrap();
        assert_eq!(cells.first(), Some(&first), "wrong opening cell");
        assert_eq!(cells.last(), Some(&last), "wrong closing cell");
    }
}

#[test]
fn get_cells_line_emits_only_cells_inside_the_grid() {
    // A segment reaching in from outside the world must contribute only the
    // part that exists.
    let g = test_grid();
    let cells = g.get_cells_line(-20.0, -4.5, -2.5, -4.5);
    assert!(!cells.is_empty(), "the in-world part should still be walked");
    for &(col, row) in &cells {
        assert!(col < 10 && row < 10, "cell ({col},{row}) is off the grid");
    }
    assert_eq!(cells.last(), Some(&(2, 0)));
}

#[test]
fn spawn_position_where_prefers_the_most_open_cell_when_crowded() {
    // Two free pockets, neither wide enough for the exclusion square: the
    // spawn goes to the roomier one, whatever the seed.
    let mut g = prod_grid();
    for row in 0..g.size {
        for col in 0..g.size {
            g.set(col, row, 1);
        }
    }
    for row in 20..23 {
        for col in 20..23 {
            g.set(col, row, 0);
        }
    }
    for row in 60..69 {
        for col in 60..69 {
            g.set(col, row, 0);
        }
    }
    for seed in 0..20u32 {
        let (x, y) = g.spawn_position_where(seed, &[]).expect("free cells exist");
        assert_eq!(g.world_to_cell(x, y), Some((64, 64)), "seed {seed} missed the roomy pocket's centre");
    }
}

#[test]
fn spawn_position_where_only_uses_allowed_cells() {
    let g = prod_grid();
    let n = g.size as usize;
    // Allow a single cell, well inside the grid.
    let mut fits = vec![false; n * n];
    fits[g.idx(40, 55)] = true;
    for seed in 0..10u32 {
        let (x, y) = g.spawn_position_where(seed, &fits).expect("one allowed cell");
        assert_eq!(g.world_to_cell(x, y), Some((40, 55)));
    }
    assert_eq!(g.spawn_position_where(3, &vec![false; n * n]), None, "nothing allowed");
}

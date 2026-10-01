//! Unit tests for `zone`. See `docs/TEST-LEDGER.md`.

use super::*;

/// A 10x10 zone polygon, counter-clockwise, area 100.
const SQUARE: [[f32; 2]; 4] = [[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]];

fn approx(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-3
}

/// A square zone owned by player 1, with its anchor at the centre.
fn square_zone() -> Zone {
    let mut z = Zone::new(1);
    z.points = SQUARE.to_vec();
    z.area = geometry::polygon_area(&z.points);
    z.head = [5.0, 5.0];
    z
}

/// Leaves and re-enters the bottom edge, enclosing a 4x3 rectangle outside.
const BULGE: [(f32, f32); 4] = [(2.0, 0.0), (2.0, -3.0), (6.0, -3.0), (6.0, 0.0)];

// --- grid fixtures ----------------------------------------------------
//
// A 20x20 grid of 1.0-unit cells spans world [-10, 10]. Cell (col,row) has
// its centre at (col - 9.5, row - 9.5), so cell (10,10) sits at (0.5, 0.5).

fn test_grid() -> Grid {
    Grid::new(20, 1.0)
}

/// A 4x4 world square centred on the origin, area 16. Covers cells 8..=11
/// on both axes.
const CENTRED_SQUARE: [[f32; 2]; 4] = [[-2.0, -2.0], [2.0, -2.0], [2.0, 2.0], [-2.0, 2.0]];

fn centred_zone(owner: u8) -> Zone {
    let mut z = Zone::new(owner);
    z.points = CENTRED_SQUARE.to_vec();
    z.area = geometry::polygon_area(&z.points);
    z.head = [0.0, 0.0];
    z
}

/// Leaves and re-enters the bottom edge, enclosing a 2x2 block below it.
const DOWNWARD_BULGE: [(f32, f32); 4] =
    [(-1.0, -2.0), (-1.0, -4.0), (1.0, -4.0), (1.0, -2.0)];

fn owned_cell_count(grid: &Grid, owner: u8) -> usize {
    let mut n = 0;
    for row in 0..20 {
        for col in 0..20 {
            if grid.get(col, row) == owner {
                n += 1;
            }
        }
    }
    n
}

// =====================================================================
// Zone::union_with_trail
// =====================================================================

#[test]
fn union_with_trail_ignores_trails_shorter_than_two_points() {
    for trail in [vec![], vec![(2.0, 0.0)]] {
        let mut z = square_zone();
        z.union_with_trail(&trail, [5.0, 5.0]);
        assert_eq!(z.points, SQUARE.to_vec(), "polygon must be untouched");
        assert!(approx(z.area, 100.0), "area must be untouched, got {}", z.area);
    }
}

#[test]
fn union_with_trail_ignores_a_zone_without_a_polygon() {
    let mut z = Zone::new(1);
    z.head = [5.0, 5.0];
    z.union_with_trail(&BULGE, [5.0, 5.0]);
    assert!(z.points.is_empty(), "a zone with no boundary cannot be unioned");
    assert!(approx(z.area, 0.0));
}

#[test]
fn union_with_trail_grows_the_zone_and_updates_the_area() {
    let mut z = square_zone();
    z.union_with_trail(&BULGE, [5.0, 5.0]);

    assert!(
        approx(z.area, 112.0),
        "square (100) plus the bulge (12) expected, got {}",
        z.area
    );
    assert!(
        geometry::point_in_polygon(4.0, -1.5, &z.points),
        "the newly enclosed strip must now be inside the zone"
    );
}

#[test]
fn union_with_trail_keeps_the_recorded_area_consistent_with_the_polygon() {
    // `area` is the score. It must never drift from the boundary it describes.
    let mut z = square_zone();
    z.union_with_trail(&BULGE, [5.0, 5.0]);
    assert!(
        approx(z.area, geometry::polygon_area(&z.points)),
        "recorded area {} does not match the polygon's {}",
        z.area,
        geometry::polygon_area(&z.points)
    );
}

#[test]
fn union_with_trail_leaves_the_zone_untouched_when_the_union_fails() {
    // A head outside both candidate polygons makes union_polygon_and_trail
    // return None; the old boundary must survive intact.
    let mut z = square_zone();
    z.union_with_trail(&BULGE, [50.0, 50.0]);
    assert_eq!(z.points, SQUARE.to_vec());
    assert!(approx(z.area, 100.0), "got {}", z.area);
}

// =====================================================================
// create_initial_zone
// =====================================================================

#[test]
fn create_initial_zone_returns_a_ring_owned_by_the_requested_player() {
    let mut grid = test_grid();
    let z = create_initial_zone(&mut grid, 0.0, 0.0, 3);

    assert_eq!(z.owner, 3);
    assert_eq!(z.points.len(), ZONE_TESSELLATION);
    assert_eq!(z.head, [0.0, 0.0]);
    assert!(z.contains_point(0.0, 0.0));
}

#[test]
fn create_initial_zone_stamps_its_footprint_onto_the_grid() {
    let mut grid = test_grid();
    let z = create_initial_zone(&mut grid, 0.0, 0.0, 3);

    assert_eq!(grid.get(10, 10), 3, "the centre cell belongs to the new zone");
    assert_eq!(grid.get(0, 0), 0, "a far corner does not");

    // Sampling unit cells by their centres approximates the polygon area; the
    // error scales with the perimeter, not the area.
    let claimed = owned_cell_count(&grid, 3) as f32;
    assert!(
        (claimed - z.area).abs() < 15.0,
        "claimed {claimed} cells for an area of {} — too far apart to be sampling error",
        z.area
    );
}

#[test]
fn create_initial_zone_claims_only_cells_within_reach_of_the_centre() {
    let mut grid = test_grid();
    create_initial_zone(&mut grid, 0.0, 0.0, 3);

    for row in 0..20u32 {
        for col in 0..20u32 {
            if grid.get(col, row) == 3 {
                let (wx, wy) = grid.cell_to_world(col, row);
                let r = (wx * wx + wy * wy).sqrt();
                assert!(
                    r <= INITIAL_ZONE_RADIUS,
                    "cell ({col},{row}) at radius {r} cannot be inside a zone of radius {}",
                    INITIAL_ZONE_RADIUS
                );
            }
        }
    }
}

#[test]
fn create_initial_zone_keeps_separated_players_independent() {
    let mut grid = test_grid();
    let a = create_initial_zone(&mut grid, -6.5, 0.0, 1);
    let b = create_initial_zone(&mut grid, 6.5, 0.0, 2);

    assert!(owned_cell_count(&grid, 1) > 0);
    assert!(owned_cell_count(&grid, 2) > 0);
    assert!(
        !a.contains_point(b.head[0], b.head[1]),
        "spawns 13 units apart must not overlap at radius 6"
    );
    assert!(!b.contains_point(a.head[0], a.head[1]));
}

#[test]
fn create_initial_zone_lets_a_later_spawn_overwrite_an_overlapping_one() {
    // Stamping is last-writer-wins, so overlapping spawns silently transfer
    // cells. Spawn placement is what has to prevent this — see grid::spawn_position.
    let mut grid = test_grid();
    create_initial_zone(&mut grid, 0.0, 0.0, 1);
    let before = owned_cell_count(&grid, 1);

    create_initial_zone(&mut grid, 2.0, 0.0, 2);
    let after = owned_cell_count(&grid, 1);

    assert!(
        after < before,
        "player 1 held {before} cells and still holds {after} — the overlap should \
         have been taken"
    );
    assert_eq!(grid.get(12, 10), 2, "a cell deep in the overlap went to player 2");
}

#[test]
fn create_initial_zone_off_the_world_stamps_nothing_and_terminates() {
    // Composition-level regression for bug #4.
    let mut grid = test_grid();
    let z = create_initial_zone(&mut grid, -100.0, -100.0, 1);
    assert_eq!(z.points.len(), ZONE_TESSELLATION, "the polygon is still built");
    assert_eq!(
        owned_cell_count(&grid, 1),
        0,
        "but nothing inside the world is claimed"
    );
}

// =====================================================================
// Zone::init_circle / Zone::contains_point
// =====================================================================

fn dist(a: [f32; 2], b: [f32; 2]) -> f32 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)).sqrt()
}

#[test]
fn init_circle_builds_a_ring_around_the_requested_centre() {
    let mut z = Zone::new(1);
    z.init_circle(-30.0, 12.0);

    assert_eq!(z.points.len(), ZONE_TESSELLATION);
    for p in &z.points {
        assert!(
            approx(dist(*p, [-30.0, 12.0]), INITIAL_ZONE_RADIUS),
            "vertex {:?} is {} from the centre, expected {}",
            p,
            dist(*p, [-30.0, 12.0]),
            INITIAL_ZONE_RADIUS
        );
    }
}

#[test]
fn init_circle_anchors_the_head_at_the_centre_and_inside_the_zone() {
    let mut z = Zone::new(1);
    z.init_circle(-30.0, 12.0);

    assert_eq!(z.head, [-30.0, 12.0]);
    assert!(
        z.contains_point(z.head[0], z.head[1]),
        "the cut-side reference point must start inside its own zone"
    );
}

#[test]
fn init_circle_records_the_polygon_area_as_the_opening_score() {
    let mut z = Zone::new(1);
    z.init_circle(0.0, 0.0);
    assert!(
        approx(z.area, geometry::polygon_area(&z.points)),
        "area {} does not match the polygon {}",
        z.area,
        geometry::polygon_area(&z.points)
    );
    assert!(
        (z.area - 110.213).abs() < 0.05,
        "the inscribed 16-gon at r=6 encloses ≈110.21, got {}",
        z.area
    );
}

#[test]
fn init_circle_replaces_any_previous_boundary() {
    let mut z = Zone::new(1);
    z.init_circle(0.0, 0.0);
    z.init_circle(50.0, 50.0);

    assert_eq!(z.points.len(), ZONE_TESSELLATION, "no leftover vertices");
    assert!(
        !z.contains_point(0.0, 0.0),
        "the old centre must no longer be inside"
    );
    assert!(z.contains_point(50.0, 50.0));
}

#[test]
fn contains_point_separates_inside_from_outside() {
    let mut z = Zone::new(1);
    z.init_circle(0.0, 0.0);

    assert!(z.contains_point(0.0, 0.0), "centre");
    assert!(!z.contains_point(20.0, 0.0), "well outside");
    assert!(!z.contains_point(0.0, -20.0), "well outside, other axis");
}

#[test]
fn contains_point_returns_false_for_a_zone_with_no_boundary() {
    let z = Zone::new(1);
    assert!(!z.contains_point(0.0, 0.0), "an empty zone contains nothing");
}

#[test]
fn contains_point_follows_the_tessellation_not_a_true_circle() {
    // The zone is an inscribed 16-gon: vertices sit at r = 6.0, but edge
    // midpoints only reach the apothem, r·cos(π/16) ≈ 5.885. So a point at
    // radius 5.95 is inside or outside depending purely on its direction.
    let mut z = Zone::new(1);
    z.init_circle(0.0, 0.0);

    let apothem = INITIAL_ZONE_RADIUS * (std::f32::consts::PI / 16.0).cos();
    assert!(
        (apothem - 5.8847).abs() < 0.001,
        "apothem should be ≈5.885, got {apothem}"
    );

    // Straight at a vertex (angle 0): 5.95 is still inside.
    assert!(
        z.contains_point(5.95, 0.0),
        "radius 5.95 toward a vertex is inside"
    );

    // Straight at an edge midpoint (angle π/16): 5.95 is already outside.
    let mid = std::f32::consts::PI / 16.0;
    assert!(
        !z.contains_point(5.95 * mid.cos(), 5.95 * mid.sin()),
        "the same radius toward an edge midpoint is outside — the corners \
         of the polygon are the only places reaching r"
    );
    assert!(
        z.contains_point(5.8 * mid.cos(), 5.8 * mid.sin()),
        "inside the apothem it is inside again"
    );
}

// =====================================================================
// Zone::update_grid_cells
// =====================================================================

#[test]
fn update_grid_cells_ignores_a_zone_with_no_boundary() {
    let mut grid = test_grid();
    let z = Zone::new(1);
    z.update_grid_cells(&mut grid);
    assert_eq!(owned_cell_count(&grid, 1), 0);
}

#[test]
fn update_grid_cells_ignores_a_zero_sized_grid() {
    let mut grid = Grid::new(0, 1.0);
    let z = centred_zone(1);
    z.update_grid_cells(&mut grid);
    assert_eq!(grid.cells_len(), 0, "nothing to stamp, and no panic");
}

#[test]
fn update_grid_cells_terminates_for_a_polygon_entirely_off_the_left_edge() {
    // REGRESSION for bug #4. The bounds are derived by clamping into the grid;
    // clamping only one end let this polygon produce col_max ≈ 4.29e9, and the
    // stamping loop ran that many times instead of doing nothing.
    let mut grid = test_grid();
    let mut z = Zone::new(1);
    z.points = vec![
        [-100.0, -100.0],
        [-90.0, -100.0],
        [-90.0, -90.0],
        [-100.0, -90.0],
    ];
    z.update_grid_cells(&mut grid);
    assert_eq!(
        owned_cell_count(&grid, 1),
        0,
        "a zone outside the world claims nothing"
    );
}

#[test]
fn update_grid_cells_terminates_for_a_polygon_entirely_off_the_right_edge() {
    let mut grid = test_grid();
    let mut z = Zone::new(1);
    z.points = vec![[90.0, 90.0], [100.0, 90.0], [100.0, 100.0], [90.0, 100.0]];
    z.update_grid_cells(&mut grid);
    assert_eq!(owned_cell_count(&grid, 1), 0);
}

#[test]
fn update_grid_cells_clips_a_zone_straddling_the_world_edge() {
    // Spans x from -12 (outside) to -8 (inside); only the in-world part counts.
    let mut grid = test_grid();
    let mut z = Zone::new(1);
    z.points = vec![[-12.0, -2.0], [-8.0, -2.0], [-8.0, 2.0], [-12.0, 2.0]];
    z.update_grid_cells(&mut grid);

    assert!(owned_cell_count(&grid, 1) > 0, "the in-world part must be claimed");
    // Cells 0 and 1 have centres at x = -9.5 and -8.5, both inside the polygon.
    assert_eq!(grid.get(0, 8), 1);
    assert_eq!(grid.get(1, 8), 1);
    // Cell 2's centre is x = -7.5, outside the polygon's right edge.
    assert_eq!(grid.get(2, 8), 0);
}

#[test]
fn update_grid_cells_claims_a_cell_by_its_centre_not_its_overlap() {
    // A zone can overlap part of a cell without claiming it: only the centre
    // is tested. This polygon covers x in [8.0, 8.4] — cell 18 spans
    // [8.0, 9.0] with centre 8.5, which the polygon does not reach.
    let mut grid = test_grid();
    let mut z = Zone::new(1);
    z.points = vec![[8.0, -2.0], [8.4, -2.0], [8.4, 2.0], [8.0, 2.0]];
    z.update_grid_cells(&mut grid);
    assert_eq!(
        owned_cell_count(&grid, 1),
        0,
        "overlapping a cell is not enough — the centre must be inside"
    );
}

// =====================================================================
// capture_territory
// =====================================================================

#[test]
fn capture_territory_ignores_short_trails() {
    let mut grid = test_grid();
    let mut z = centred_zone(1);
    capture_territory(&mut grid, &mut z, &[(0.0, -2.0)], [0.0, 0.0]);

    assert_eq!(z.points, CENTRED_SQUARE.to_vec(), "polygon untouched");
    assert!(approx(z.area, 16.0), "area untouched, got {}", z.area);
    assert_eq!(owned_cell_count(&grid, 1), 0, "grid must not be stamped");
}

#[test]
fn update_grid_cells_stamps_the_zone_footprint() {
    let mut grid = test_grid();
    let z = centred_zone(1);
    z.update_grid_cells(&mut grid);
    assert_eq!(
        owned_cell_count(&grid, 1),
        16,
        "the 4x4 world square should claim cells 8..=11 on both axes"
    );
    assert_eq!(grid.get(8, 8), 1);
    assert_eq!(grid.get(11, 11), 1);
    assert_eq!(grid.get(7, 8), 0, "just outside the square");
    assert_eq!(grid.get(12, 11), 0);
}

#[test]
fn capture_territory_grows_the_polygon_and_claims_the_new_cells() {
    let mut grid = test_grid();
    let mut z = centred_zone(1);
    z.update_grid_cells(&mut grid);

    capture_territory(&mut grid, &mut z, &DOWNWARD_BULGE, [0.0, 0.0]);

    assert!(
        approx(z.area, 20.0),
        "16 plus the 2x2 bulge expected, got {}",
        z.area
    );
    // The bulge covers world x in (-1,1), y in (-4,-2) → cells 9..=10 x 6..=7.
    for (col, row) in [(9, 6), (9, 7), (10, 6), (10, 7)] {
        assert_eq!(
            grid.get(col, row),
            1,
            "cell ({col},{row}) is inside the captured bulge"
        );
    }
    assert_eq!(owned_cell_count(&grid, 1), 20, "16 original + 4 captured");
}

#[test]
fn capture_territory_restores_the_polygon_when_the_union_fails() {
    let mut grid = test_grid();
    let mut z = centred_zone(1);
    // A head outside both candidates makes the union return None.
    capture_territory(&mut grid, &mut z, &DOWNWARD_BULGE, [50.0, 50.0]);

    assert_eq!(z.points, CENTRED_SQUARE.to_vec(), "the old boundary must survive");
    assert!(
        approx(z.area, geometry::polygon_area(&z.points)),
        "area {} drifted from the restored polygon's {}",
        z.area,
        geometry::polygon_area(&z.points)
    );
}

#[test]
fn capture_territory_overwrites_other_owners_inside_the_new_zone() {
    let mut grid = test_grid();
    let mut z = centred_zone(1);
    // Player 2 holds a cell that the capture will engulf.
    grid.set(10, 6, 2);

    capture_territory(&mut grid, &mut z, &DOWNWARD_BULGE, [0.0, 0.0]);
    assert_eq!(
        grid.get(10, 6),
        1,
        "stamping the new zone must take the cell from its previous owner"
    );
}

#[test]
fn capture_territory_never_clears_cells_outside_the_zone() {
    let mut grid = test_grid();
    let mut z = centred_zone(1);
    // Player 2 holds a far-away cell, well outside the zone's bounding box.
    grid.set(2, 2, 2);

    capture_territory(&mut grid, &mut z, &DOWNWARD_BULGE, [0.0, 0.0]);
    assert_eq!(
        grid.get(2, 2),
        2,
        "update_grid_cells only ADDS — a zone can never release cells here"
    );
}

#[test]
fn union_with_trail_does_not_move_the_head_anchor() {
    // `head` is the fixed interior reference used later to decide which side
    // of a cut to keep. Growing the zone must not disturb it.
    let mut z = square_zone();
    let before = z.head;
    z.union_with_trail(&BULGE, [5.0, 5.0]);
    assert_eq!(z.head, before, "the anchor must stay where init_circle put it");
    assert!(
        geometry::point_in_polygon(z.head[0], z.head[1], &z.points),
        "and must remain inside the grown zone"
    );
}

#[test]
fn stamping_by_scanline_marks_exactly_the_cells_point_in_polygon_does() {
    // Wobbly outlines of many sizes and offsets, including ones hanging off
    // the grid and ones with a vertex exactly on a cell-centre line.
    for k in 0..40u32 {
        let mut grid = Grid::new(60, 2.0);
        let n = 12 + (k as usize * 37) % 400;
        let r = 3.0 + (k as f32 * 7.3) % 55.0;
        let (cx, cy) = (((k * 13) % 40) as f32 - 20.0, ((k * 29) % 40) as f32 - 20.0);
        let points: Vec<[f32; 2]> = (0..n)
            .map(|i| {
                let a = i as f32 / n as f32 * std::f32::consts::TAU;
                let rr = r * (1.0 + 0.2 * (a * (3 + k % 5) as f32).sin());
                [cx + rr * a.cos(), cy + (rr * a.sin()).round()]
            })
            .collect();
        let mut zone = Zone::new(7);
        zone.points = points.clone();
        zone.update_grid_cells(&mut grid);
        for row in 0..grid.size {
            for col in 0..grid.size {
                let (x, y) = grid.cell_to_world(col, row);
                let want = crate::geometry::point_in_polygon(x, y, &points);
                assert_eq!(grid.get(col, row) == 7, want, "outline {k}, cell {col},{row}");
            }
        }
    }
}

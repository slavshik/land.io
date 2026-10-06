//! Unit tests for `geometry`. See `docs/TEST-LEDGER.md`.

use super::*;

/// Unit square, counter-clockwise. Edge i runs SQUARE[i] -> SQUARE[(i+1)%4]:
/// 0 = bottom, 1 = right, 2 = top, 3 = left.
const SQUARE: [[f32; 2]; 4] = [[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]];

fn approx(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-3
}

fn has_point(poly: &[[f32; 2]], p: [f32; 2]) -> bool {
    poly.iter().any(|q| approx(q[0], p[0]) && approx(q[1], p[1]))
}

// --- degenerate input -------------------------------------------------

#[test]
fn union_rejects_polygon_with_fewer_than_three_vertices() {
    let trail = [[0.0, 5.0], [10.0, 5.0]];
    assert!(union_polygon_and_trail(&[], &trail, [5.0, 5.0]).is_none());
    assert!(union_polygon_and_trail(&[[0.0, 0.0]], &trail, [5.0, 5.0]).is_none());
    assert!(
        union_polygon_and_trail(&[[0.0, 0.0], [1.0, 1.0]], &trail, [5.0, 5.0]).is_none(),
        "a 2-vertex polygon has no interior and must not produce a zone"
    );
}

#[test]
fn union_rejects_trail_with_fewer_than_two_points() {
    assert!(union_polygon_and_trail(&SQUARE, &[], [5.0, 5.0]).is_none());
    assert!(union_polygon_and_trail(&SQUARE, &[[0.0, 5.0]], [5.0, 5.0]).is_none());
}

// --- head selection: a trail crossing the zone splits it in two -------

#[test]
fn union_keeps_the_half_containing_the_head() {
    // Trail cuts straight across the square from the left edge to the right edge.
    let trail = [[0.0, 5.0], [10.0, 5.0]];

    let top = union_polygon_and_trail(&SQUARE, &trail, [5.0, 8.0])
        .expect("head above the cut must select a half");
    assert!(
        point_in_polygon(5.0, 8.0, &top),
        "returned polygon must contain the head"
    );
    assert!(
        !point_in_polygon(5.0, 2.0, &top),
        "the half on the far side of the cut must be discarded"
    );
    assert!(approx(polygon_area(&top), 50.0), "area was {}", polygon_area(&top));

    let bottom = union_polygon_and_trail(&SQUARE, &trail, [5.0, 2.0])
        .expect("head below the cut must select the other half");
    assert!(point_in_polygon(5.0, 2.0, &bottom));
    assert!(!point_in_polygon(5.0, 8.0, &bottom));
    assert!(
        approx(polygon_area(&bottom), 50.0),
        "area was {}",
        polygon_area(&bottom)
    );
}

#[test]
fn union_halves_partition_the_original_area() {
    let trail = [[0.0, 5.0], [10.0, 5.0]];
    let top = union_polygon_and_trail(&SQUARE, &trail, [5.0, 8.0]).unwrap();
    let bottom = union_polygon_and_trail(&SQUARE, &trail, [5.0, 2.0]).unwrap();
    assert!(
        approx(polygon_area(&top) + polygon_area(&bottom), polygon_area(&SQUARE)),
        "a cut must conserve area: {} + {} != {}",
        polygon_area(&top),
        polygon_area(&bottom),
        polygon_area(&SQUARE)
    );
}

#[test]
fn union_returns_none_when_head_is_in_neither_candidate() {
    let trail = [[0.0, 5.0], [10.0, 5.0]];
    assert!(
        union_polygon_and_trail(&SQUARE, &trail, [50.0, 50.0]).is_none(),
        "an unreachable head must leave the caller's old polygon untouched"
    );
}

// --- outward bulge: both endpoints on the same edge -------------------

#[test]
fn union_grows_the_zone_when_the_trail_bulges_outward() {
    // Leaves and re-enters the bottom edge, enclosing a 4x3 rectangle outside.
    let trail = [[2.0, 0.0], [2.0, -3.0], [6.0, -3.0], [6.0, 0.0]];
    let result = union_polygon_and_trail(&SQUARE, &trail, [5.0, 5.0]).unwrap();

    assert!(
        approx(polygon_area(&result), 112.0),
        "square (100) plus the bulge (12) expected, got {}",
        polygon_area(&result)
    );
    assert!(
        point_in_polygon(4.0, -1.5, &result),
        "the newly enclosed area must become part of the zone"
    );
}

#[test]
fn union_is_independent_of_trail_direction_on_a_single_edge() {
    // Same bulge, walked the other way round: the alignment check should
    // reverse the trail and produce the same zone.
    let forward = [[2.0, 0.0], [2.0, -3.0], [6.0, -3.0], [6.0, 0.0]];
    let backward = [[6.0, 0.0], [6.0, -3.0], [2.0, -3.0], [2.0, 0.0]];

    let a = union_polygon_and_trail(&SQUARE, &forward, [5.0, 5.0]).unwrap();
    let b = union_polygon_and_trail(&SQUARE, &backward, [5.0, 5.0]).unwrap();

    assert!(
        approx(polygon_area(&a), polygon_area(&b)),
        "direction changed the captured area: {} vs {}",
        polygon_area(&a),
        polygon_area(&b)
    );
    assert_eq!(a.len(), b.len());
}

// --- trail geometry is preserved --------------------------------------

#[test]
fn union_preserves_the_trail_vertices_in_the_result() {
    let trail = [[2.0, 0.0], [2.0, -3.0], [6.0, -3.0], [6.0, 0.0]];
    let result = union_polygon_and_trail(&SQUARE, &trail, [5.0, 5.0]).unwrap();
    for p in trail.iter() {
        assert!(
            has_point(&result, *p),
            "trail vertex {:?} was dropped from the new boundary",
            p
        );
    }
}

#[test]
fn union_drops_near_duplicate_consecutive_vertices() {
    // The repeated midpoint must not survive into the zone boundary.
    let trail = [[0.0, 5.0], [5.0, 5.0], [5.0, 5.0], [10.0, 5.0]];
    let result = union_polygon_and_trail(&SQUARE, &trail, [5.0, 8.0]).unwrap();

    let repeats = result
        .windows(2)
        .filter(|w| approx(w[0][0], w[1][0]) && approx(w[0][1], w[1][1]))
        .count();
    assert_eq!(repeats, 0, "duplicate vertices survived: {:?}", result);
    assert!(approx(polygon_area(&result), 50.0));
}

// --- the captured piece ------------------------------------------------

#[test]
fn capture_piece_is_exactly_the_ground_the_trail_won() {
    // Out of the top edge, a square bulge above the zone, back in.
    let trail = [[3.0, 10.0], [3.0, 14.0], [7.0, 14.0], [7.0, 10.0]];
    let union = union_polygon_and_trail_parts(&SQUARE, &trail, [5.0, 5.0])
        .expect("a bulge outside the zone must capture");

    let grown = polygon_area(&union.zone);
    let piece = polygon_area(&union.piece);
    assert!(
        approx(grown - polygon_area(&SQUARE), piece),
        "the piece must account for the whole gain: {} - {} != {}",
        grown,
        polygon_area(&SQUARE),
        piece
    );
    assert!(approx(piece, 16.0), "4x4 bulge, area was {}", piece);

    // It is the new ground and only the new ground.
    assert!(
        point_in_polygon(5.0, 12.0, &union.piece),
        "the bulge must be inside the piece"
    );
    assert!(
        !point_in_polygon(5.0, 5.0, &union.piece),
        "ground the player already held must not be in the piece"
    );
}

#[test]
fn capture_piece_and_zone_split_the_two_candidate_loops() {
    // The head decides which loop is the zone; the other one is the piece, so
    // swapping the head must swap the two.
    let trail = [[0.0, 5.0], [10.0, 5.0]];
    let top = union_polygon_and_trail_parts(&SQUARE, &trail, [5.0, 8.0]).unwrap();
    let bottom = union_polygon_and_trail_parts(&SQUARE, &trail, [5.0, 2.0]).unwrap();

    assert!(point_in_polygon(5.0, 8.0, &top.zone));
    assert!(point_in_polygon(5.0, 2.0, &top.piece));
    assert!(point_in_polygon(5.0, 2.0, &bottom.zone));
    assert!(point_in_polygon(5.0, 8.0, &bottom.piece));
}

#[test]
fn capture_piece_is_empty_when_the_union_fails() {
    // A head outside both loops has no answer, and must not hand back a piece.
    let trail = [[0.0, 5.0], [10.0, 5.0]];
    assert!(union_polygon_and_trail_parts(&SQUARE, &trail, [50.0, 50.0]).is_none());
}

// --- endpoints that miss the boundary ---------------------------------

#[test]
fn union_projects_endpoints_that_lie_off_the_boundary() {
    // Float drift puts both endpoints just outside the polygon; the
    // closest-edge fallback must still find the left and right edges.
    let trail = [[-0.5, 5.0], [10.5, 5.0]];
    let result = union_polygon_and_trail(&SQUARE, &trail, [5.0, 8.0])
        .expect("endpoints slightly off the boundary must still capture");
    assert!(point_in_polygon(5.0, 8.0, &result));
    assert!(!point_in_polygon(5.0, 2.0, &result));
}

// =====================================================================
// cut_trail_from_polygon
//
// `polygon` is the victim's zone, `trail` the attacker's slice through it,
// `cut_polygon` the attacker's resulting zone, and `head` the victim's
// position — which decides the surviving piece.
// =====================================================================

/// An attacker zone nowhere near SQUARE, so the "head swallowed" check stays inert.
const FAR: [[f32; 2]; 4] = [
    [100.0, 100.0],
    [110.0, 100.0],
    [110.0, 110.0],
    [100.0, 110.0],
];

#[test]
fn cut_rejects_degenerate_input() {
    let trail = [[-2.0, 5.0], [12.0, 5.0]];
    assert!(cut_trail_from_polygon(&[], &trail, &FAR, [5.0, 8.0]).is_none());
    assert!(
        cut_trail_from_polygon(&[[0.0, 0.0], [1.0, 1.0]], &trail, &FAR, [5.0, 8.0]).is_none(),
        "a 2-vertex victim polygon has no interior to cut"
    );
    assert!(cut_trail_from_polygon(&SQUARE, &[], &FAR, [5.0, 8.0]).is_none());
    assert!(cut_trail_from_polygon(&SQUARE, &[[5.0, 5.0]], &FAR, [5.0, 8.0]).is_none());
}

#[test]
fn cut_leaves_the_polygon_untouched_when_the_trail_misses_it() {
    // Fewer than two intersections means there is nothing to sever.
    let trail = [[20.0, 20.0], [30.0, 30.0]];
    let result = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 5.0])
        .expect("a miss is not an error");
    assert_eq!(result, SQUARE.to_vec(), "an unrelated trail must not alter the zone");
}

#[test]
fn cut_keeps_the_side_containing_the_victim_head() {
    // Attacker slices clean through, entering the left edge and exiting the right.
    let trail = [[-2.0, 5.0], [12.0, 5.0]];

    let above = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 8.0]).unwrap();
    assert!(
        point_in_polygon(5.0, 8.0, &above),
        "the victim must keep the piece they are standing in"
    );
    assert!(
        !point_in_polygon(5.0, 2.0, &above),
        "the severed piece must be gone"
    );
    assert!(approx(polygon_area(&above), 50.0), "area was {}", polygon_area(&above));

    let below = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 2.0]).unwrap();
    assert!(point_in_polygon(5.0, 2.0, &below));
    assert!(!point_in_polygon(5.0, 8.0, &below));
    assert!(approx(polygon_area(&below), 50.0), "area was {}", polygon_area(&below));
}

#[test]
fn cut_pieces_conserve_the_original_area() {
    let trail = [[-2.0, 5.0], [12.0, 5.0]];
    let above = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 8.0]).unwrap();
    let below = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 2.0]).unwrap();
    assert!(
        approx(polygon_area(&above) + polygon_area(&below), polygon_area(&SQUARE)),
        "a cut must neither create nor destroy area: {} + {} != {}",
        polygon_area(&above),
        polygon_area(&below),
        polygon_area(&SQUARE)
    );
}

#[test]
fn cut_destroys_the_zone_when_the_head_is_swallowed_by_the_attacker() {
    // The attacker's new zone covers where the victim is standing.
    let trail = [[-2.0, 5.0], [12.0, 5.0]];
    let result = cut_trail_from_polygon(&SQUARE, &trail, &SQUARE, [5.0, 2.0]).unwrap();
    assert!(
        result.is_empty(),
        "a head inside the attacker's zone must wipe the victim's zone, got {:?}",
        result
    );
}

#[test]
fn cut_synthesizes_an_intersection_when_the_trail_starts_inside_the_zone() {
    // Inside-endpoint path: trail[0] lies inside the victim polygon, so no real
    // edge crossing exists for it and one must be projected onto the boundary.
    // The trail then exits through the right edge, shearing off a corner.
    let trail = [[2.0, 2.0], [2.0, 1.0], [12.0, 1.0]];

    // The severed region is bounded by the real trail, not a straight chord:
    // (2,0)->(2,1)->(10,1)->(10,0), an 8-unit rectangle.
    let kept = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 8.0]).unwrap();
    assert!(
        approx(polygon_area(&kept), 92.0),
        "the 8-unit strip below the trail should be shorn off, leaving 92; got {}",
        polygon_area(&kept)
    );
    assert!(point_in_polygon(5.0, 8.0, &kept));
    assert!(
        !point_in_polygon(9.0, 0.5, &kept),
        "the severed corner must not remain part of the zone"
    );

    // Standing in the corner instead means the corner is what survives.
    let corner = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [9.0, 0.5]).unwrap();
    assert!(point_in_polygon(9.0, 0.5, &corner));
    assert!(
        approx(polygon_area(&kept) + polygon_area(&corner), polygon_area(&SQUARE)),
        "the two sides of the shear must still sum to the original: {} + {}",
        polygon_area(&kept),
        polygon_area(&corner)
    );
}

#[test]
fn cut_follows_every_interior_trail_vertex() {
    // The trail enters the left edge, turns a hard corner at (5,5)->(5,9),
    // then exits the right edge. The severed boundary must trace BOTH interior
    // vertices; short-cutting the corner would hand the victim area the
    // attacker actually enclosed.
    let trail = [[-2.0, 5.0], [5.0, 5.0], [5.0, 9.0], [12.0, 9.0]];
    let kept = cut_trail_from_polygon(&SQUARE, &trail, &FAR, [5.0, 9.5]).unwrap();

    assert!(
        has_point(&kept, [5.0, 9.0]),
        "interior trail vertex (5,9) was dropped from the cut: {:?}",
        kept
    );
    assert!(
        approx(polygon_area(&kept), 30.0),
        "cutting along the real trail leaves 30; short-cutting the corner leaves 40. Got {}",
        polygon_area(&kept)
    );
}

// =====================================================================
// orientation / on_segment / segments_intersect
//
// The primitives underneath every intersection test in the engine.
// `orientation` returns 0 for collinear, and the two non-zero codes for
// the two turn directions; callers only care that collinear is 0 and that
// opposite sides differ.
// =====================================================================

#[test]
fn orientation_reports_collinear_as_zero() {
    assert_eq!(orientation([0.0, 0.0], [2.0, 0.0], [1.0, 0.0]), 0, "horizontal");
    assert_eq!(orientation([0.0, 0.0], [0.0, 2.0], [0.0, 1.0]), 0, "vertical");
    assert_eq!(orientation([0.0, 0.0], [2.0, 2.0], [1.0, 1.0]), 0, "diagonal");
    assert_eq!(
        orientation([0.0, 10.0], [10.0, 0.0], [5.0, 5.0]),
        0,
        "anti-diagonal"
    );
    assert_eq!(
        orientation([0.0, 0.0], [2.0, 0.0], [5.0, 0.0]),
        0,
        "collinear but beyond the segment is still collinear"
    );
}

#[test]
fn orientation_distinguishes_the_two_sides_of_a_line() {
    let left = orientation([0.0, 0.0], [1.0, 0.0], [0.0, 1.0]);
    let right = orientation([0.0, 0.0], [1.0, 0.0], [0.0, -1.0]);
    assert_ne!(left, 0, "a point off the line is not collinear");
    assert_ne!(right, 0);
    assert_ne!(
        left, right,
        "opposite sides must differ — segments_intersect keys on o1 != o2"
    );
}

#[test]
fn on_segment_accepts_points_on_any_slope() {
    // `on_segment` is only consulted once orientation has established
    // collinearity, so it is purely a containment test.
    assert!(on_segment([0.0, 0.0], [10.0, 0.0], [5.0, 0.0]), "horizontal");
    assert!(on_segment([0.0, 0.0], [0.0, 10.0], [0.0, 5.0]), "vertical");
    assert!(on_segment([0.0, 0.0], [10.0, 10.0], [5.0, 5.0]), "positive slope");
    assert!(
        on_segment([10.0, 10.0], [0.0, 0.0], [5.0, 5.0]),
        "positive slope, endpoints given in reverse"
    );
    assert!(
        on_segment([0.0, 10.0], [10.0, 0.0], [5.0, 5.0]),
        "NEGATIVE slope: x rises while y falls — containment must not depend on \
         both axes ordering the same way"
    );
    assert!(
        on_segment([10.0, 0.0], [0.0, 10.0], [5.0, 5.0]),
        "negative slope, endpoints given in reverse"
    );
    assert!(on_segment([0.0, 0.0], [10.0, 10.0], [0.0, 0.0]), "endpoint counts");
}

#[test]
fn on_segment_rejects_points_beyond_the_ends() {
    assert!(!on_segment([0.0, 0.0], [10.0, 10.0], [15.0, 15.0]));
    assert!(!on_segment([0.0, 0.0], [10.0, 10.0], [-5.0, -5.0]));
    assert!(!on_segment([0.0, 10.0], [10.0, 0.0], [15.0, -5.0]));
    assert!(!on_segment([0.0, 10.0], [10.0, 0.0], [-5.0, 15.0]));
}

#[test]
fn segments_intersect_detects_a_clean_crossing() {
    assert!(segments_intersect(
        [0.0, 0.0],
        [10.0, 10.0],
        [0.0, 10.0],
        [10.0, 0.0]
    ));
}

#[test]
fn segments_intersect_rejects_disjoint_segments() {
    assert!(
        !segments_intersect([0.0, 0.0], [10.0, 0.0], [0.0, 5.0], [10.0, 5.0]),
        "parallel and apart"
    );
    assert!(
        !segments_intersect([0.0, 0.0], [1.0, 1.0], [5.0, 0.0], [6.0, 5.0]),
        "skew and apart"
    );
}

#[test]
fn segments_intersect_detects_a_t_junction() {
    // One segment's endpoint lands in the middle of the other.
    assert!(segments_intersect(
        [0.0, 0.0],
        [10.0, 0.0],
        [5.0, 5.0],
        [5.0, 0.0]
    ));
}

#[test]
fn segments_intersect_detects_collinear_overlap_on_either_diagonal() {
    // Same configuration mirrored. If only the positive-slope case passes,
    // containment is being decided by axis ordering rather than by geometry.
    assert!(
        segments_intersect([0.0, 0.0], [10.0, 10.0], [4.0, 4.0], [14.0, 14.0]),
        "collinear overlap, positive slope"
    );
    assert!(
        segments_intersect([0.0, 10.0], [10.0, 0.0], [4.0, 6.0], [14.0, -4.0]),
        "collinear overlap, NEGATIVE slope — same geometry, mirrored"
    );
}

#[test]
fn segments_intersect_detects_collinear_containment() {
    assert!(
        segments_intersect([0.0, 10.0], [10.0, 0.0], [3.0, 7.0], [7.0, 3.0]),
        "a shorter collinear segment lying wholly inside a longer one"
    );
}

#[test]
fn segments_intersect_rejects_collinear_but_separated_segments() {
    // Both lie on x + y = 10, but their spans do not overlap.
    assert!(!segments_intersect(
        [0.0, 10.0],
        [10.0, 0.0],
        [12.0, -2.0],
        [20.0, -10.0]
    ));
}

// =====================================================================
// circle_path
//
// Builds the starting zone ring. Note it is centred on the ORIGIN —
// `Zone::init_circle` translates it to the spawn point afterwards.
// Production uses 16 steps at radius 6.0.
// =====================================================================

#[test]
fn circle_path_returns_the_requested_number_of_points() {
    assert_eq!(circle_path(16, 6.0).len(), 16);
    assert_eq!(circle_path(3, 1.0).len(), 3);
    assert_eq!(circle_path(1, 1.0).len(), 1);
}

#[test]
fn circle_path_handles_zero_steps_without_panicking() {
    // TAU / 0 is infinity, but the loop body never runs.
    assert!(
        circle_path(0, 6.0).is_empty(),
        "zero steps must yield an empty ring, not a panic"
    );
}

#[test]
fn circle_path_starts_at_angle_zero_and_winds_counter_clockwise() {
    let ring = circle_path(4, 1.0);
    assert!(
        approx(ring[0][0], 1.0) && approx(ring[0][1], 0.0),
        "first point should be (r,0), got {:?}",
        ring[0]
    );
    assert!(
        approx(ring[1][0], 0.0) && approx(ring[1][1], 1.0),
        "second point should be (0,r) — counter-clockwise — got {:?}",
        ring[1]
    );
    assert!(approx(ring[2][0], -1.0), "got {:?}", ring[2]);
    assert!(approx(ring[3][1], -1.0), "got {:?}", ring[3]);
}

#[test]
fn circle_path_places_every_point_on_the_circle() {
    let ring = circle_path(16, 6.0);
    for p in &ring {
        let r = (p[0] * p[0] + p[1] * p[1]).sqrt();
        assert!(approx(r, 6.0), "point {:?} is at radius {}", p, r);
    }
}

#[test]
fn circle_path_is_centred_on_the_origin() {
    // Callers must translate. Zone::init_circle does; anything new must too.
    let ring = circle_path(16, 6.0);
    let n = ring.len() as f32;
    let cx: f32 = ring.iter().map(|p| p[0]).sum::<f32>() / n;
    let cy: f32 = ring.iter().map(|p| p[1]).sum::<f32>() / n;
    assert!(
        approx(cx, 0.0) && approx(cy, 0.0),
        "centroid should sit at the origin, got ({cx}, {cy})"
    );
}

#[test]
fn circle_path_spaces_its_vertices_evenly() {
    // Every chord, including the closing one, is 2r·sin(π/n).
    let ring = circle_path(16, 6.0);
    let expected = 2.0 * 6.0 * (std::f32::consts::PI / 16.0).sin();
    for i in 0..ring.len() {
        let a = ring[i];
        let b = ring[(i + 1) % ring.len()];
        let chord = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt();
        assert!(
            approx(chord, expected),
            "chord {i} was {chord}, expected {expected}"
        );
    }
}

#[test]
fn circle_path_area_is_the_inscribed_polygon_not_the_circle() {
    // A 16-gon inscribed at r=6 encloses (1/2)·n·r²·sin(2π/n) ≈ 110.21,
    // about 2.6% under the true circle area of 113.10. Zone::init_circle
    // records this polygon area as the starting score, so the shortfall is
    // the game's actual starting territory.
    let area = polygon_area(&circle_path(16, 6.0));
    assert!(
        (area - 110.213).abs() < 0.05,
        "expected the inscribed 16-gon area ≈110.21, got {}",
        area
    );
    assert!(
        area < std::f32::consts::PI * 36.0,
        "an inscribed polygon must under-approximate the circle"
    );
}

// =====================================================================
// is_aligned / get_poly
//
// `is_aligned` decides whether a trail runs the same way round as the
// polygon edge it shares, which picks the winding for the new boundary.
// `get_poly` then walks the polygon from `start+1` to `end`, wrapping
// when needed, and appends it to the trail.
// =====================================================================

#[test]
fn is_aligned_matches_horizontal_directions() {
    assert!(
        is_aligned([0.0, 0.0], [10.0, 0.0], [2.0, 0.0], [6.0, 0.0]),
        "both point +x"
    );
    assert!(
        !is_aligned([0.0, 0.0], [10.0, 0.0], [6.0, 0.0], [2.0, 0.0]),
        "second points -x"
    );
}

#[test]
fn is_aligned_uses_a_dedicated_path_for_vertical_pairs() {
    // When both vectors have ~zero dx the x-sign comparison is meaningless,
    // so only the y direction is consulted.
    assert!(
        is_aligned([0.0, 0.0], [0.0, 10.0], [0.0, 2.0], [0.0, 6.0]),
        "both point +y"
    );
    assert!(
        !is_aligned([0.0, 0.0], [0.0, 10.0], [0.0, 6.0], [0.0, 2.0]),
        "second points -y"
    );
}

#[test]
fn is_aligned_matches_diagonal_directions() {
    assert!(is_aligned([0.0, 0.0], [10.0, 10.0], [2.0, 2.0], [6.0, 6.0]));
    assert!(!is_aligned([0.0, 0.0], [10.0, 10.0], [6.0, 6.0], [2.0, 2.0]));

    // Negative slope: x rises while y falls — both signs must still agree.
    assert!(is_aligned([0.0, 10.0], [10.0, 0.0], [2.0, 8.0], [6.0, 4.0]));
    assert!(!is_aligned([0.0, 10.0], [10.0, 0.0], [6.0, 4.0], [2.0, 8.0]));
}

#[test]
fn is_aligned_compares_signs_exactly_with_no_tolerance() {
    // HAZARD, asserted as observed behaviour rather than endorsed. Outside the
    // vertical special case the test is a bare `(a > 0.0) == (b > 0.0)`, so two
    // vectors pointing essentially the same way disagree if one has a hair of
    // y and the other has exactly zero. The precondition says "collinear", but
    // callers feed it live trail endpoints against polygon edges, and
    // axis-aligned keyboard movement produces edges with dy of exactly 0.
    // See Leads in docs/TEST-LEDGER.md.
    assert!(
        !is_aligned([0.0, 0.0], [10.0, 0.0], [2.0, 0.0], [6.0, 1e-7]),
        "a 1e-7 drift in y currently flips the verdict to 'not aligned'"
    );
}

#[test]
fn get_poly_walks_forward_when_start_precedes_end() {
    let trail = [[99.0, 99.0], [98.0, 98.0]];
    let poly = get_poly(1, 3, &trail, &SQUARE, 0);
    assert_eq!(
        poly,
        vec![[99.0, 99.0], [98.0, 98.0], [10.0, 10.0], [0.0, 10.0]],
        "trail first, then polygon[2..=3]"
    );
}

#[test]
fn get_poly_wraps_when_start_follows_end() {
    let trail = [[99.0, 99.0]];
    let poly = get_poly(3, 1, &trail, &SQUARE, 0);
    assert_eq!(
        poly,
        vec![[99.0, 99.0], [0.0, 0.0], [10.0, 0.0]],
        "past the end of the ring and back round to polygon[0..=1]"
    );
}

#[test]
fn get_poly_takes_the_whole_ring_on_the_first_pass_of_a_shared_edge() {
    // start == end && iter == 0: the trail leaves and re-enters the same edge,
    // so the new boundary is the trail plus every polygon vertex.
    let trail = [[99.0, 99.0]];
    let poly = get_poly(0, 0, &trail, &SQUARE, 0);
    assert_eq!(
        poly,
        vec![
            [99.0, 99.0],
            [10.0, 0.0],
            [10.0, 10.0],
            [0.0, 10.0],
            [0.0, 0.0]
        ],
        "all four vertices, starting after the shared edge"
    );
}

#[test]
fn get_poly_takes_only_the_trail_on_the_second_pass_of_a_shared_edge() {
    // start == end && iter == 1 falls to the direct branch, whose range
    // (start+1)..=end is empty. The result is the bare trail — the loop's
    // way of offering "just the bulge" as the alternative candidate.
    let trail = [[99.0, 99.0], [98.0, 98.0]];
    let poly = get_poly(0, 0, &trail, &SQUARE, 1);
    assert_eq!(poly, vec![[99.0, 99.0], [98.0, 98.0]]);
}

#[test]
fn get_poly_always_puts_the_trail_first() {
    let trail = [[99.0, 99.0], [98.0, 98.0]];
    for (start, end, iter) in [(1, 3, 0), (3, 1, 0), (0, 0, 0), (0, 0, 1), (3, 3, 0)] {
        let poly = get_poly(start, end, &trail, &SQUARE, iter);
        assert_eq!(
            &poly[..2],
            &trail[..],
            "trail must lead the result for ({start},{end},{iter})"
        );
    }
}

// =====================================================================
// dedup_polygon
//
// Both zone-boundary producers (`union_polygon_and_trail` and
// `cut_trail_from_polygon`) pass their result through this. It merges
// points closer than 0.1 world units, treating the polygon as a ring.
// =====================================================================

#[test]
fn dedup_polygon_leaves_short_inputs_alone() {
    assert_eq!(dedup_polygon(vec![]), Vec::<[f32; 2]>::new());
    assert_eq!(dedup_polygon(vec![[1.0, 2.0]]), vec![[1.0, 2.0]]);
}

#[test]
fn dedup_polygon_keeps_a_well_spaced_ring_untouched() {
    let kept = dedup_polygon(SQUARE.to_vec());
    assert_eq!(kept, SQUARE.to_vec(), "nothing here is within 0.1 of anything");
}

#[test]
fn dedup_polygon_collapses_a_repeated_vertex() {
    let kept = dedup_polygon(vec![
        [0.0, 0.0],
        [10.0, 0.0],
        [10.0, 0.0],
        [10.0, 10.0],
    ]);
    assert_eq!(kept, vec![[0.0, 0.0], [10.0, 0.0], [10.0, 10.0]]);
}

#[test]
fn dedup_polygon_collapses_a_whole_run_against_the_last_kept_point() {
    // Each near point is compared to the last SURVIVOR, not to its immediate
    // predecessor, so a drifting run cannot sneak through in 0.02 steps.
    let kept = dedup_polygon(vec![
        [0.0, 0.0],
        [0.02, 0.0],
        [0.04, 0.0],
        [0.06, 0.0],
        [10.0, 0.0],
        [10.0, 10.0],
    ]);
    assert_eq!(kept, vec![[0.0, 0.0], [10.0, 0.0], [10.0, 10.0]]);
}

#[test]
fn dedup_polygon_treats_the_polygon_as_a_ring() {
    // `prev` starts at the LAST vertex, so a first vertex that duplicates the
    // last one is dropped — closing the ring without leaving a seam.
    let kept = dedup_polygon(vec![
        [0.0, 0.0],
        [10.0, 0.0],
        [10.0, 10.0],
        [0.05, 0.02],
    ]);
    assert_eq!(
        kept,
        vec![[10.0, 0.0], [10.0, 10.0], [0.05, 0.02]],
        "the opening vertex sits within 0.1 of the closing one and must go"
    );
}

#[test]
fn dedup_polygon_threshold_sits_at_one_tenth_of_a_unit() {
    // Below the threshold: merged.
    let merged = dedup_polygon(vec![[0.0, 0.0], [0.05, 0.0], [10.0, 0.0], [10.0, 10.0]]);
    assert_eq!(merged.len(), 3, "0.05 apart is a duplicate: {:?}", merged);

    // Above it: kept.
    let kept = dedup_polygon(vec![[0.0, 0.0], [0.2, 0.0], [10.0, 0.0], [10.0, 10.0]]);
    assert_eq!(kept.len(), 4, "0.2 apart is a real vertex: {:?}", kept);
}

#[test]
fn dedup_polygon_can_erase_a_polygon_smaller_than_the_threshold() {
    // HAZARD, asserted as observed behaviour rather than endorsed: a ring whose
    // every vertex is within 0.1 of the others collapses to NOTHING, and both
    // callers hand that straight back as a zone boundary. See Leads in
    // docs/TEST-LEDGER.md.
    let vanished = dedup_polygon(vec![[0.0, 0.0], [0.05, 0.0], [0.0, 0.05]]);
    assert!(
        vanished.is_empty(),
        "a sub-threshold triangle currently disappears entirely, got {:?}",
        vanished
    );
}

// =====================================================================
// find_point_on_polygon_edge / on_segment_loose
//
// `on_segment_loose` is a BOUNDING-BOX test and nothing more — it says
// whether a point sits in a segment's box, not whether it sits on the
// segment. It is only sound when paired with a collinearity check, which
// is exactly what `find_point_on_polygon_edge` does. Forgetting that
// pairing was bug #3.
// =====================================================================

#[test]
fn on_segment_loose_is_only_a_bounding_box_test() {
    // (0,10) is nowhere near the diagonal, but it IS inside its box.
    assert!(
        on_segment_loose([0.0, 0.0], [10.0, 10.0], [0.0, 10.0]),
        "this must be true — it documents that the check is box-only and \
         needs an orientation() guard alongside it"
    );
}

#[test]
fn on_segment_loose_accepts_any_slope() {
    assert!(on_segment_loose([0.0, 0.0], [10.0, 0.0], [5.0, 0.0]), "horizontal");
    assert!(on_segment_loose([0.0, 0.0], [0.0, 10.0], [0.0, 5.0]), "vertical");
    assert!(on_segment_loose([0.0, 0.0], [10.0, 10.0], [5.0, 5.0]), "positive");
    assert!(on_segment_loose([0.0, 10.0], [10.0, 0.0], [5.0, 5.0]), "negative");
    assert!(
        on_segment_loose([10.0, 0.0], [0.0, 10.0], [5.0, 5.0]),
        "negative, endpoints reversed"
    );
}

#[test]
fn on_segment_loose_rejects_points_outside_the_box() {
    assert!(!on_segment_loose([0.0, 0.0], [10.0, 10.0], [11.0, 11.0]));
    assert!(!on_segment_loose([0.0, 0.0], [10.0, 10.0], [-1.0, -1.0]));
    assert!(!on_segment_loose([0.0, 0.0], [10.0, 0.0], [5.0, 1.0]), "above a flat box");
}

#[test]
fn find_point_on_polygon_edge_rejects_degenerate_polygons() {
    assert!(find_point_on_polygon_edge([5.0, 0.0], &[]).is_none());
    assert!(find_point_on_polygon_edge([5.0, 0.0], &[[0.0, 0.0], [10.0, 0.0]]).is_none());
}

#[test]
fn find_point_on_polygon_edge_locates_the_edge_a_point_sits_on() {
    assert_eq!(find_point_on_polygon_edge([5.0, 0.0], &SQUARE), Some(0), "bottom");
    assert_eq!(find_point_on_polygon_edge([10.0, 5.0], &SQUARE), Some(1), "right");
    assert_eq!(find_point_on_polygon_edge([5.0, 10.0], &SQUARE), Some(2), "top");
    assert_eq!(find_point_on_polygon_edge([0.0, 5.0], &SQUARE), Some(3), "left");
}

#[test]
fn find_point_on_polygon_edge_handles_diagonal_edges() {
    // Both diagonals of the diamond, including the negative-slope one.
    assert_eq!(find_point_on_polygon_edge([7.5, 2.5], &DIAMOND), Some(0));
    assert_eq!(
        find_point_on_polygon_edge([7.5, 7.5], &DIAMOND),
        Some(1),
        "negative-slope edge"
    );
}

#[test]
fn find_point_on_polygon_edge_returns_the_first_edge_at_a_shared_vertex() {
    // A corner belongs to two edges; the lower index wins.
    assert_eq!(
        find_point_on_polygon_edge([10.0, 0.0], &SQUARE),
        Some(0),
        "the bottom edge ends here and the right edge starts here"
    );
    assert_eq!(find_point_on_polygon_edge([0.0, 0.0], &SQUARE), Some(0));
}

#[test]
fn find_point_on_polygon_edge_returns_none_for_points_off_the_boundary() {
    assert!(
        find_point_on_polygon_edge([5.0, 5.0], &SQUARE).is_none(),
        "strictly inside is not on an edge"
    );
    assert!(find_point_on_polygon_edge([20.0, 20.0], &SQUARE).is_none(), "far outside");
    assert!(
        find_point_on_polygon_edge([15.0, 0.0], &SQUARE).is_none(),
        "collinear with the bottom edge's line but past its end — the box check \
         is what rejects this"
    );
}

#[test]
fn find_point_on_polygon_edge_demands_the_point_be_essentially_exact() {
    // The tolerance comes from orientation()'s EPS on a cross product, so a
    // point a millimetre off a 10-unit edge is already "not on it". This is
    // why union_polygon_and_trail falls back to closest_edge_projection —
    // float-drifted trail endpoints routinely miss.
    assert!(
        find_point_on_polygon_edge([5.0, 0.001], &SQUARE).is_none(),
        "0.001 off a 10-unit edge does not count as on it"
    );
}

// =====================================================================
// closest_edge_projection / project_point_on_segment
//
// The fallback used when a trail endpoint does not land exactly on the
// zone boundary. `add_if_needed` in the cut path leans on the tie-break
// being deterministic.
// =====================================================================

#[test]
fn project_point_on_segment_finds_the_perpendicular_foot() {
    let foot = project_point_on_segment([5.0, 3.0], [0.0, 0.0], [10.0, 0.0]);
    assert!(approx(foot[0], 5.0) && approx(foot[1], 0.0), "got {:?}", foot);

    let foot = project_point_on_segment([0.0, 10.0], [0.0, 0.0], [10.0, 10.0]);
    assert!(
        approx(foot[0], 5.0) && approx(foot[1], 5.0),
        "onto a diagonal, got {:?}",
        foot
    );

    // A point already on the segment projects to itself.
    let foot = project_point_on_segment([5.0, 5.0], [0.0, 0.0], [10.0, 10.0]);
    assert!(approx(foot[0], 5.0) && approx(foot[1], 5.0), "got {:?}", foot);
}

#[test]
fn project_point_on_segment_clamps_beyond_the_endpoints() {
    // This is a segment projection, not a line projection.
    let before = project_point_on_segment([-5.0, 3.0], [0.0, 0.0], [10.0, 0.0]);
    assert!(
        approx(before[0], 0.0) && approx(before[1], 0.0),
        "must clamp to the start, got {:?}",
        before
    );

    let after = project_point_on_segment([15.0, 3.0], [0.0, 0.0], [10.0, 0.0]);
    assert!(
        approx(after[0], 10.0) && approx(after[1], 0.0),
        "must clamp to the end, got {:?}",
        after
    );
}

#[test]
fn project_point_on_segment_returns_the_start_for_a_zero_length_segment() {
    let foot = project_point_on_segment([10.0, 10.0], [3.0, 4.0], [3.0, 4.0]);
    assert!(
        approx(foot[0], 3.0) && approx(foot[1], 4.0),
        "a degenerate segment has only one point to project onto, got {:?}",
        foot
    );
}

#[test]
fn closest_edge_projection_picks_the_nearest_edge() {
    // Inside, nearest the bottom edge.
    let (edge, proj) = closest_edge_projection([5.0, 2.0], &SQUARE);
    assert_eq!(edge, 0, "bottom edge");
    assert!(approx(proj[0], 5.0) && approx(proj[1], 0.0), "got {:?}", proj);

    // Outside to the left.
    let (edge, proj) = closest_edge_projection([-3.0, 5.0], &SQUARE);
    assert_eq!(edge, 3, "left edge");
    assert!(approx(proj[0], 0.0) && approx(proj[1], 5.0), "got {:?}", proj);
}

#[test]
fn closest_edge_projection_breaks_ties_toward_the_lowest_edge_index() {
    // Dead centre: all four edges are exactly 5 away. The comparison is a
    // strict `<`, so the first minimum wins. `add_if_needed` depends on this
    // being deterministic rather than arbitrary.
    let (edge, proj) = closest_edge_projection([5.0, 5.0], &SQUARE);
    assert_eq!(edge, 0, "the earliest of the tied edges must win");
    assert!(approx(proj[0], 5.0) && approx(proj[1], 0.0), "got {:?}", proj);
}

#[test]
fn closest_edge_projection_clamps_to_a_corner_for_diagonal_points() {
    // Beyond the top-right corner, both adjoining edges clamp to (10,10).
    let (_, proj) = closest_edge_projection([12.0, 12.0], &SQUARE);
    assert!(
        approx(proj[0], 10.0) && approx(proj[1], 10.0),
        "must land on the corner, got {:?}",
        proj
    );
}

#[test]
fn closest_edge_projection_survives_undersized_polygons() {
    // NOTE: this function indexes poly[0] unguarded, so an EMPTY slice panics.
    // Every current caller checks `len() < 3` first. One and two vertices are
    // handled without panicking.
    let (edge, proj) = closest_edge_projection([10.0, 10.0], &[[3.0, 4.0]]);
    assert_eq!(edge, 0);
    assert!(approx(proj[0], 3.0) && approx(proj[1], 4.0), "got {:?}", proj);

    let (_, proj) = closest_edge_projection([5.0, 5.0], &[[0.0, 0.0], [10.0, 0.0]]);
    assert!(approx(proj[0], 5.0) && approx(proj[1], 0.0), "got {:?}", proj);
}

// =====================================================================
// polygon_area
//
// Shoelace, with `.abs()` applied — the result is unsigned, so winding
// never leaks into a score.
// =====================================================================

#[test]
fn polygon_area_is_zero_for_degenerate_polygons() {
    assert!(approx(polygon_area(&[]), 0.0));
    assert!(approx(polygon_area(&[[0.0, 0.0]]), 0.0));
    assert!(approx(polygon_area(&[[0.0, 0.0], [10.0, 10.0]]), 0.0));
}

#[test]
fn polygon_area_measures_simple_shapes() {
    assert!(approx(polygon_area(&SQUARE), 100.0), "got {}", polygon_area(&SQUARE));

    let triangle = [[0.0, 0.0], [4.0, 0.0], [0.0, 3.0]];
    assert!(
        approx(polygon_area(&triangle), 6.0),
        "half of 4x3, got {}",
        polygon_area(&triangle)
    );

    // Diamond with both diagonals 10 → d1*d2/2.
    assert!(
        approx(polygon_area(&DIAMOND), 50.0),
        "got {}",
        polygon_area(&DIAMOND)
    );
}

#[test]
fn polygon_area_is_never_negative_regardless_of_winding() {
    let mut reversed = SQUARE.to_vec();
    reversed.reverse();
    let cw = polygon_area(&reversed);
    assert!(cw >= 0.0, "area must never come back negative, got {}", cw);
    assert!(
        approx(cw, polygon_area(&SQUARE)),
        "winding changed the area: {} vs {}",
        cw,
        polygon_area(&SQUARE)
    );
}

#[test]
fn polygon_area_is_independent_of_the_starting_vertex() {
    // Same ring, listed from a different corner.
    let rotated = [[10.0, 0.0], [10.0, 10.0], [0.0, 10.0], [0.0, 0.0]];
    assert!(
        approx(polygon_area(&rotated), polygon_area(&SQUARE)),
        "rotating the vertex list changed the area: {} vs {}",
        polygon_area(&rotated),
        polygon_area(&SQUARE)
    );
}

#[test]
fn polygon_area_handles_concave_shapes() {
    // The L is the 10x10 square with a 6x6 quadrant removed.
    assert!(
        approx(polygon_area(&L_SHAPE), 64.0),
        "expected 100 - 36 = 64, got {}",
        polygon_area(&L_SHAPE)
    );
}

#[test]
fn polygon_area_is_zero_for_collinear_vertices() {
    // Three points on a line enclose nothing, even though len() >= 3.
    assert!(approx(polygon_area(&[[0.0, 0.0], [5.0, 0.0], [10.0, 0.0]]), 0.0));
    assert!(approx(
        polygon_area(&[[0.0, 0.0], [5.0, 5.0], [10.0, 10.0], [2.0, 2.0]]),
        0.0
    ));
}

#[test]
fn polygon_area_is_translation_invariant() {
    // The world is centred on the origin (Grid::in_bounds spans ±extent/2),
    // so zones sit at modest coordinates. Shifting one across the map must
    // not change its size. Tolerance is looser than `approx` because the
    // shoelace terms grow with distance from the origin.
    let shifted: Vec<[f32; 2]> = SQUARE
        .iter()
        .map(|p| [p[0] - 500.0, p[1] + 300.0])
        .collect();
    let delta = (polygon_area(&shifted) - polygon_area(&SQUARE)).abs();
    assert!(
        delta < 0.1,
        "moving the polygon changed its area by {} (got {})",
        delta,
        polygon_area(&shifted)
    );
}

// =====================================================================
// seg_seg_t / segment_polygon_hits / segment_polygon_intersection
//
// `seg_seg_t` is STRICT: both parameters must land in the open interval
// (0,1), so shared endpoints and grazing touches are deliberately NOT
// intersections. That is the opposite of `line_intersection`, which
// includes them — the two are not interchangeable.
// =====================================================================

#[test]
fn seg_seg_t_returns_the_fraction_along_the_first_segment() {
    let t = seg_seg_t(0.0, 0.0, 10.0, 10.0, 0.0, 10.0, 10.0, 0.0).expect("an X crosses");
    assert!(approx(t, 0.5), "midpoint crossing should be t=0.5, got {}", t);

    // Asymmetric: the crossing is 20% along the first segment, 50% along the second.
    let t = seg_seg_t(0.0, 0.0, 10.0, 0.0, 2.0, -5.0, 2.0, 5.0).expect("a T crosses");
    assert!(
        approx(t, 0.2),
        "t is measured along the FIRST segment only, expected 0.2, got {}",
        t
    );
}

#[test]
fn seg_seg_t_returns_none_for_parallel_segments() {
    assert!(seg_seg_t(0.0, 0.0, 10.0, 0.0, 0.0, 5.0, 10.0, 5.0).is_none());
    assert!(
        seg_seg_t(0.0, 0.0, 10.0, 0.0, 2.0, 0.0, 8.0, 0.0).is_none(),
        "collinear overlap has no single crossing point either"
    );
}

#[test]
fn seg_seg_t_excludes_endpoint_and_grazing_contacts() {
    assert!(
        seg_seg_t(0.0, 0.0, 10.0, 0.0, 0.0, 0.0, 0.0, 10.0).is_none(),
        "a shared endpoint is t=0, outside the open interval"
    );
    assert!(
        seg_seg_t(0.0, 0.0, 10.0, 0.0, 5.0, 0.0, 5.0, 10.0).is_none(),
        "a segment starting ON the other grazes it (u=0) and does not count"
    );
}

#[test]
fn seg_seg_t_returns_none_when_the_segments_fall_short() {
    // The infinite lines meet at (5,0) but the first segment stops at (1,0).
    assert!(seg_seg_t(0.0, 0.0, 1.0, 0.0, 5.0, -5.0, 5.0, 5.0).is_none());
}

#[test]
fn segment_polygon_hits_returns_nothing_for_a_degenerate_polygon() {
    assert!(segment_polygon_hits(-2.0, 5.0, 12.0, 5.0, &[]).is_empty());
    assert!(segment_polygon_hits(-2.0, 5.0, 12.0, 5.0, &[[0.0, 0.0], [1.0, 1.0]]).is_empty());
}

#[test]
fn segment_polygon_hits_are_sorted_along_the_segment() {
    // Unlike find_all_pti, this one sorts — the caller can walk hits in order.
    let hits = segment_polygon_hits(-2.0, 5.0, 12.0, 5.0, &SQUARE);
    assert_eq!(hits.len(), 2, "clean pass-through crosses two edges: {:?}", hits);

    assert!(
        hits[0].0 < hits[1].0,
        "hits must come back in ascending t: {:?}",
        hits
    );
    assert_eq!(hits[0].1, 3, "left edge is reached first");
    assert!(approx(hits[0].0, 2.0 / 14.0), "got t={}", hits[0].0);
    assert_eq!(hits[1].1, 1, "right edge second");
    assert!(approx(hits[1].0, 12.0 / 14.0), "got t={}", hits[1].0);
}

#[test]
fn segment_polygon_hits_counts_only_edges_actually_crossed() {
    assert!(
        segment_polygon_hits(20.0, 20.0, 30.0, 30.0, &SQUARE).is_empty(),
        "a segment nowhere near the polygon"
    );
    let hits = segment_polygon_hits(-2.0, 5.0, 5.0, 5.0, &SQUARE);
    assert_eq!(hits.len(), 1, "entering and stopping inside crosses once: {:?}", hits);
    assert_eq!(hits[0].1, 3);
}

#[test]
fn segment_polygon_intersection_returns_the_nearest_crossing_to_the_start() {
    let (pt, edge) = segment_polygon_intersection([-2.0, 5.0], [12.0, 5.0], &SQUARE)
        .expect("a pass-through must hit something");
    assert_eq!(edge, 3, "starting left of the square, the left edge is nearest");
    assert!(approx(pt[0], 0.0) && approx(pt[1], 5.0), "got {:?}", pt);

    // Same line, walked the other way: the near edge is now the right one.
    let (pt, edge) = segment_polygon_intersection([12.0, 5.0], [-2.0, 5.0], &SQUARE).unwrap();
    assert_eq!(edge, 1);
    assert!(approx(pt[0], 10.0) && approx(pt[1], 5.0), "got {:?}", pt);
}

#[test]
fn segment_polygon_intersection_returns_none_when_nothing_is_crossed() {
    assert!(segment_polygon_intersection([20.0, 20.0], [30.0, 30.0], &SQUARE).is_none());
    assert!(segment_polygon_intersection([-2.0, 5.0], [12.0, 5.0], &[]).is_none());
}

#[test]
fn segment_polygon_intersection_ignores_edges_it_merely_runs_parallel_to() {
    assert!(
        segment_polygon_intersection([2.0, 5.0], [8.0, 5.0], &SQUARE).is_none(),
        "a segment floating inside the polygon crosses no edge"
    );
}

#[test]
fn segment_polygon_intersection_does_not_invent_a_hit_on_a_parallel_edge() {
    // Regression for bug #3 at the level where it was reachable in the game.
    // (6,0)->(11,5) runs parallel to the diamond's lower-right edge (5,0)->(10,5),
    // one unit below it, with overlapping bounding boxes — and crosses no edge at
    // all. Before the collinearity guard this returned a phantom hit at (6,0),
    // which is not on that edge (the edge is at y=1 when x=6).
    assert!(
        segment_polygon_intersection([6.0, 0.0], [11.0, 5.0], &DIAMOND).is_none(),
        "parallel-but-offset must not register as a crossing"
    );
}

// =====================================================================
// line_intersection
//
// Despite the name this is a SEGMENT intersection — both parameters are
// clamped to [0,1]. Returns the crossing point, or None.
// =====================================================================

#[test]
fn line_intersection_finds_a_clean_crossing() {
    let hit = line_intersection([0.0, 0.0], [10.0, 10.0], [0.0, 10.0], [10.0, 0.0])
        .expect("an X must intersect");
    assert!(
        approx(hit[0], 5.0) && approx(hit[1], 5.0),
        "expected (5,5), got {:?}",
        hit
    );
}

#[test]
fn line_intersection_is_symmetric_in_argument_order() {
    let a = line_intersection([0.0, 0.0], [10.0, 10.0], [0.0, 10.0], [10.0, 0.0]).unwrap();
    let b = line_intersection([0.0, 10.0], [10.0, 0.0], [0.0, 0.0], [10.0, 10.0]).unwrap();
    assert!(
        approx(a[0], b[0]) && approx(a[1], b[1]),
        "swapping the segments moved the crossing: {:?} vs {:?}",
        a,
        b
    );
}

#[test]
fn line_intersection_returns_none_when_only_the_infinite_lines_cross() {
    // The lines meet at (5,5) but the first segment stops at (1,1).
    assert!(
        line_intersection([0.0, 0.0], [1.0, 1.0], [5.0, 0.0], [5.0, 10.0]).is_none(),
        "this is a segment test, not a ray test"
    );
}

#[test]
fn line_intersection_accepts_a_touch_at_a_segment_endpoint() {
    // The first segment ends exactly on the second (t = 1).
    let hit = line_intersection([-5.0, 0.0], [5.0, 10.0], [10.0, 10.0], [0.0, 10.0])
        .expect("an endpoint landing on the other segment counts");
    assert!(approx(hit[0], 5.0) && approx(hit[1], 10.0), "got {:?}", hit);
}

#[test]
fn line_intersection_reports_collinear_overlap() {
    // Two collinear segments sharing the span x = 5..10.
    let hit = line_intersection([0.0, 0.0], [10.0, 0.0], [5.0, 0.0], [15.0, 0.0])
        .expect("overlapping collinear segments do intersect");
    assert!(approx(hit[1], 0.0), "must stay on the shared line, got {:?}", hit);
    assert!(
        hit[0] >= 5.0 - 1e-3 && hit[0] <= 10.0 + 1e-3,
        "the reported point must lie in the overlap 5..10, got {:?}",
        hit
    );
}

#[test]
fn line_intersection_returns_none_for_collinear_but_separated_segments() {
    assert!(
        line_intersection([0.0, 0.0], [10.0, 0.0], [20.0, 0.0], [30.0, 0.0]).is_none()
    );
}

#[test]
fn line_intersection_returns_none_for_parallel_disjoint_segments() {
    assert!(
        line_intersection([0.0, 0.0], [10.0, 0.0], [0.0, 5.0], [10.0, 5.0]).is_none(),
        "two horizontals at different heights never meet"
    );
}

#[test]
fn line_intersection_returns_none_for_parallel_offset_segments() {
    // Slope 1 both, offset by one unit — parallel but NOT collinear, and their
    // bounding boxes overlap. A containment test alone would wrongly report a
    // hit at (10,10), which does not lie on the second segment (y = x - 1).
    assert!(
        line_intersection([0.0, 0.0], [10.0, 10.0], [1.0, 0.0], [11.0, 10.0]).is_none(),
        "parallel offset segments must not report an intersection"
    );
    assert!(
        line_intersection([1.0, 0.0], [11.0, 10.0], [0.0, 0.0], [10.0, 10.0]).is_none(),
        "and not in the other argument order either"
    );
}

#[test]
fn line_intersection_handles_degenerate_zero_length_segments() {
    // A zero-length segment is only an intersection if the point really lies
    // on the other segment — being inside its bounding box is not enough.
    let on_line = line_intersection([0.0, 0.0], [10.0, 10.0], [5.0, 5.0], [5.0, 5.0])
        .expect("a point exactly on the segment does intersect it");
    assert!(approx(on_line[0], 5.0) && approx(on_line[1], 5.0), "got {:?}", on_line);

    assert!(
        line_intersection([0.0, 0.0], [10.0, 10.0], [5.0, 6.0], [5.0, 6.0]).is_none(),
        "(5,6) sits inside the bounding box but off the line y = x"
    );
}

// =====================================================================
// point_in_polygon
//
// Crossing-number ray casting. Every zone/capture/cut decision routes
// through this, so its concavity and boundary conventions are load-bearing.
// =====================================================================

/// An L: the full square with the top-right quadrant (x>4, y>4) removed.
const L_SHAPE: [[f32; 2]; 6] = [
    [0.0, 0.0],
    [10.0, 0.0],
    [10.0, 4.0],
    [4.0, 4.0],
    [4.0, 10.0],
    [0.0, 10.0],
];

/// A diamond whose left and right vertices both sit exactly at y = 5.
const DIAMOND: [[f32; 2]; 4] = [[5.0, 0.0], [10.0, 5.0], [5.0, 10.0], [0.0, 5.0]];

#[test]
fn point_in_polygon_rejects_degenerate_polygons() {
    assert!(!point_in_polygon(5.0, 5.0, &[]));
    assert!(!point_in_polygon(5.0, 5.0, &[[0.0, 0.0]]));
    assert!(
        !point_in_polygon(0.5, 0.5, &[[0.0, 0.0], [1.0, 1.0]]),
        "a 2-vertex polygon encloses nothing"
    );
}

#[test]
fn point_in_polygon_separates_interior_from_exterior() {
    assert!(point_in_polygon(5.0, 5.0, &SQUARE), "dead centre");
    assert!(point_in_polygon(0.1, 0.1, &SQUARE), "just inside a corner");
    assert!(!point_in_polygon(-0.1, 5.0, &SQUARE), "just outside the left edge");
    assert!(!point_in_polygon(50.0, 50.0, &SQUARE), "far away");
    assert!(!point_in_polygon(5.0, -50.0, &SQUARE), "directly below");
}

#[test]
fn point_in_polygon_is_independent_of_winding_direction() {
    let mut reversed = SQUARE.to_vec();
    reversed.reverse();
    for probe in [[5.0, 5.0], [0.1, 9.9], [-1.0, 5.0], [50.0, 50.0], [5.0, 20.0]] {
        assert_eq!(
            point_in_polygon(probe[0], probe[1], &SQUARE),
            point_in_polygon(probe[0], probe[1], &reversed),
            "winding changed the answer for {:?}",
            probe
        );
    }
}

#[test]
fn point_in_polygon_excludes_the_notch_of_a_concave_polygon() {
    // A convex-only test (half-plane checks) would wrongly report the notch
    // as inside, so this is the case that proves real ray casting.
    assert!(point_in_polygon(2.0, 2.0, &L_SHAPE), "corner of the L");
    assert!(point_in_polygon(8.0, 2.0, &L_SHAPE), "horizontal arm");
    assert!(point_in_polygon(2.0, 8.0, &L_SHAPE), "vertical arm");
    assert!(
        !point_in_polygon(8.0, 8.0, &L_SHAPE),
        "the removed quadrant must read as outside"
    );
    assert!(
        !point_in_polygon(5.0, 5.0, &L_SHAPE),
        "just inside the notch corner is still outside the L"
    );
}

#[test]
fn point_in_polygon_treats_edges_as_half_open() {
    // Bottom and left edges read inside; top and right read outside. This
    // half-open convention is what lets adjacent zones tile a grid without
    // a cell being claimed by two owners at once.
    assert!(point_in_polygon(5.0, 0.0, &SQUARE), "bottom edge is inside");
    assert!(point_in_polygon(0.0, 5.0, &SQUARE), "left edge is inside");
    assert!(!point_in_polygon(5.0, 10.0, &SQUARE), "top edge is outside");
    assert!(!point_in_polygon(10.0, 5.0, &SQUARE), "right edge is outside");
}

#[test]
fn point_in_polygon_handles_rays_that_graze_vertices() {
    // y = 5 passes exactly through the diamond's left and right vertices —
    // the classic double-count trap for ray casting.
    assert!(point_in_polygon(5.0, 5.0, &DIAMOND), "centre, ray crosses both vertices");
    assert!(
        !point_in_polygon(12.0, 5.0, &DIAMOND),
        "right of the diamond on the vertex line"
    );
    assert!(
        !point_in_polygon(-2.0, 5.0, &DIAMOND),
        "left of the diamond: two vertex crossings must cancel, not double-count"
    );
    assert!(!point_in_polygon(5.0, -1.0, &DIAMOND), "below the bottom vertex");
    assert!(!point_in_polygon(5.0, 11.0, &DIAMOND), "above the top vertex");
}

// =====================================================================
// find_all_pti
//
// Discovers every point where a trail crosses a polygon boundary. The
// `trail_index` semantics matter: a PTI at index `t` sits on the segment
// trail[t]..trail[t+1] — that is what the cut pairing walks between.
// =====================================================================

/// Flatten PTIs to `(trail_index, poly_index, intersection)` for assertions.
fn pti_tuples(ptis: &[Pti]) -> Vec<(usize, usize, [f32; 2])> {
    ptis.iter()
        .map(|p| (p.trail_index, p.poly_index, p.intersection))
        .collect()
}

#[test]
fn pti_returns_nothing_for_degenerate_input() {
    let trail = [[-2.0, 5.0], [12.0, 5.0]];
    // A trail shorter than one segment must not panic on `trail.len() - 1`.
    assert!(find_all_pti(&[], &SQUARE).is_empty());
    assert!(find_all_pti(&[[5.0, 5.0]], &SQUARE).is_empty());
    assert!(find_all_pti(&trail, &[]).is_empty());
    assert!(find_all_pti(&trail, &[[0.0, 0.0], [1.0, 1.0]]).is_empty());
}

#[test]
fn pti_finds_nothing_when_the_trail_never_crosses_the_boundary() {
    assert!(
        find_all_pti(&[[20.0, 20.0], [30.0, 30.0]], &SQUARE).is_empty(),
        "a trail entirely outside crosses nothing"
    );
    assert!(
        find_all_pti(&[[4.0, 4.0], [6.0, 6.0]], &SQUARE).is_empty(),
        "a trail entirely inside crosses nothing either — this is exactly why \
         cut_trail_from_polygon has to synthesize boundary intersections"
    );
}

#[test]
fn pti_records_the_edge_and_point_of_a_single_crossing() {
    // Enters through the left edge (index 3) and stops inside.
    let ptis = find_all_pti(&[[-2.0, 5.0], [5.0, 5.0]], &SQUARE);
    assert_eq!(ptis.len(), 1, "got {:?}", pti_tuples(&ptis));
    assert_eq!(ptis[0].trail_index, 0);
    assert_eq!(ptis[0].poly_index, 3, "left edge is index 3");
    assert!(
        approx(ptis[0].intersection[0], 0.0) && approx(ptis[0].intersection[1], 5.0),
        "expected (0,5), got {:?}",
        ptis[0].intersection
    );
}

#[test]
fn pti_indexes_the_trail_segment_that_did_the_crossing() {
    // Segment 0 exits nothing but enters; segment 1 stays inside; segment 2 leaves.
    // The middle segment must produce no PTI, leaving a gap in trail_index.
    let trail = [[-2.0, 5.0], [5.0, 5.0], [5.0, 9.0], [12.0, 9.0]];
    let ptis = find_all_pti(&trail, &SQUARE);
    let got = pti_tuples(&ptis);
    assert_eq!(got.len(), 2, "got {:?}", got);

    assert_eq!((got[0].0, got[0].1), (0, 3), "entry on segment 0 through the left edge");
    assert!(approx(got[0].2[0], 0.0) && approx(got[0].2[1], 5.0));

    assert_eq!(
        (got[1].0, got[1].1),
        (2, 1),
        "exit on segment 2 through the right edge — segment 1 is interior and skipped"
    );
    assert!(approx(got[1].2[0], 10.0) && approx(got[1].2[1], 9.0));
}

#[test]
fn pti_emission_order_follows_polygon_edges_not_trail_order() {
    // One trail segment crossing clean through hits the right edge (index 1)
    // before the left edge (index 3) purely because of the edge loop order,
    // even though (0,5) comes first along the trail. Callers MUST sort by
    // position along the trail before pairing — cut_trail_from_polygon does.
    let ptis = find_all_pti(&[[-2.0, 5.0], [12.0, 5.0]], &SQUARE);
    let got = pti_tuples(&ptis);
    assert_eq!(got.len(), 2, "got {:?}", got);
    assert_eq!(got[0].1, 1, "right edge emitted first");
    assert!(approx(got[0].2[0], 10.0));
    assert_eq!(got[1].1, 3, "left edge emitted second");
    assert!(approx(got[1].2[0], 0.0));
    assert!(
        got[0].2[0] > got[1].2[0],
        "emission is out of trail order, which is the whole reason the caller sorts"
    );
}

#[test]
fn pti_records_every_recrossing_of_the_same_edge() {
    // Weaves in and out through the bottom edge three times.
    let trail = [
        [2.0, -2.0],
        [2.0, 2.0],
        [5.0, 2.0],
        [5.0, -2.0],
        [8.0, -2.0],
        [8.0, 2.0],
    ];
    let got = pti_tuples(&find_all_pti(&trail, &SQUARE));
    assert_eq!(got.len(), 3, "three crossings expected, got {:?}", got);
    assert!(
        got.iter().all(|(_, poly, _)| *poly == 0),
        "all three cross the bottom edge: {:?}",
        got
    );
    let trail_indices: Vec<usize> = got.iter().map(|(t, _, _)| *t).collect();
    assert_eq!(
        trail_indices,
        vec![0, 2, 4],
        "segments 1 and 3 run parallel to the edge and cross nothing"
    );
}

#[test]
fn pti_computes_intersections_on_a_diagonal_trail() {
    // y = x + 5 enters the left edge at (0,5) and leaves the top edge at (5,10).
    let got = pti_tuples(&find_all_pti(&[[-5.0, 0.0], [5.0, 10.0]], &SQUARE));
    assert_eq!(got.len(), 2, "got {:?}", got);

    let top = got.iter().find(|(_, p, _)| *p == 2).expect("top-edge crossing");
    assert!(
        approx(top.2[0], 5.0) && approx(top.2[1], 10.0),
        "expected (5,10), got {:?}",
        top.2
    );

    let left = got.iter().find(|(_, p, _)| *p == 3).expect("left-edge crossing");
    assert!(
        approx(left.2[0], 0.0) && approx(left.2[1], 5.0),
        "expected (0,5), got {:?}",
        left.2
    );
}

#[test]
fn cut_always_returns_a_polygon_containing_the_head() {
    // Invariant across every surviving (non-destroyed) cut.
    let cases: [(&[[f32; 2]], [f32; 2]); 4] = [
        (&[[-2.0, 5.0], [12.0, 5.0]], [5.0, 8.0]),
        (&[[-2.0, 5.0], [12.0, 5.0]], [5.0, 2.0]),
        (&[[2.0, 2.0], [2.0, 1.0], [12.0, 1.0]], [5.0, 8.0]),
        (&[[5.0, -2.0], [5.0, 12.0]], [8.0, 5.0]),
    ];
    for (trail, head) in cases {
        let result = cut_trail_from_polygon(&SQUARE, trail, &FAR, head).unwrap();
        assert!(
            point_in_polygon(head[0], head[1], &result),
            "head {:?} fell outside its own zone after cutting with {:?} -> {:?}",
            head,
            trail,
            result
        );
    }
}

#[test]
fn a_banded_polygon_answers_exactly_as_point_in_polygon() {
    for k in 0..30u32 {
        let n = 3 + (k as usize * 53) % 500;
        let r = 2.0 + (k as f32 * 5.7) % 60.0;
        let poly: Vec<[f32; 2]> = (0..n)
            .map(|i| {
                let a = i as f32 / n as f32 * std::f32::consts::TAU;
                let rr = r * (1.0 + 0.3 * (a * (2 + k % 7) as f32).sin());
                [rr * a.cos(), (rr * a.sin() * 4.0).round() / 4.0]
            })
            .collect();
        let banded = BandedPolygon::new(&poly, 2.0);
        for i in 0..4000u32 {
            let x = ((i * 7919) % 1000) as f32 / 1000.0 * 3.0 * r - 1.5 * r;
            let y = ((i * 104729) % 997) as f32 / 997.0 * 3.0 * r - 1.5 * r;
            // Some on the band edges and on vertex heights exactly.
            let y = if i % 5 == 0 { (y * 4.0).round() / 4.0 } else { y };
            assert_eq!(banded.contains(x, y), point_in_polygon(x, y, &poly), "outline {k}, point {x},{y}");
        }
    }
}

//! Unit tests for `trail`. See `docs/TEST-LEDGER.md`.

use super::*;

/// Build a trail with an exact waypoint list, bypassing `add_point`'s
/// collinear merging so the geometry under test is what we wrote down.
fn trail_with(points: &[(f32, f32)]) -> Trail {
    let mut t = Trail::new();
    t.points = points.to_vec();
    t
}

/// An L then a step left: segments 0=(0,0)->(10,0), 1=(10,0)->(10,10),
/// 2=(10,10)->(5,10). The head hangs off (5,10).
const L_TRAIL: [(f32, f32); 4] = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (5.0, 10.0)];

fn approx(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-3
}

/// Walk the waypoint list and sum the segments — the value
/// `cumulative_length` claims to be maintaining incrementally.
fn walked_length(t: &Trail) -> f32 {
    t.points
        .windows(2)
        .map(|w| dist(w[0].0, w[0].1, w[1].0, w[1].1))
        .sum()
}

// =====================================================================
// Trail::start / set_anchor / clear
//
// `clear` wipes everything including the anchor. `start` wipes the path
// but deliberately KEEPS the anchor, because `engine/capture.rs` calls
// set_anchor() immediately before start() when a player leaves their
// zone — the anchor is what closes the visual gap between the zone
// polygon and the beginning of the ribbon.
// =====================================================================

#[test]
fn clear_wipes_the_path_and_the_anchor() {
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);

    t.clear();
    assert!(t.points.is_empty());
    assert!(approx(t.cumulative_length, 0.0));
    assert!(t.anchor.is_none(), "clear drops the anchor too");
}

#[test]
fn start_wipes_the_path_but_keeps_the_anchor() {
    // This asymmetry is load-bearing: `engine/capture.rs` sets the anchor and then
    // immediately calls start(). If start() reset it, the ribbon would
    // detach from the zone edge.
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);

    t.start(7.0, 7.0);
    assert_eq!(t.points, vec![(7.0, 7.0)], "only the new seed point remains");
    assert!(approx(t.cumulative_length, 0.0));
    assert_eq!(
        t.anchor,
        Some((2.0, 3.0)),
        "the anchor must survive a restart"
    );
}

#[test]
fn start_seeds_exactly_one_point() {
    let mut t = Trail::new();
    t.start(4.0, 5.0);
    assert_eq!(t.points, vec![(4.0, 5.0)]);
    assert!(
        approx(t.length(4.0, 5.0), 0.0),
        "a fresh trail standing still has no length"
    );
    assert!(approx(t.length(4.0, 8.0), 3.0));
}

#[test]
fn set_anchor_overwrites_any_previous_anchor() {
    let mut t = Trail::new();
    t.set_anchor(1.0, 1.0);
    t.set_anchor(9.0, 9.0);
    assert_eq!(t.anchor, Some((9.0, 9.0)));
}

#[test]
fn set_anchor_does_not_disturb_the_path() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    let before = t.points.clone();

    t.set_anchor(2.0, 3.0);
    assert_eq!(t.points, before);
    assert!(approx(t.cumulative_length, 10.0));
}

#[test]
fn an_anchor_set_before_clear_does_not_survive_into_the_next_trail() {
    // Ordering matters: the anchor has to be set AFTER any clear(), not
    // before, or it is lost.
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    t.clear();
    t.start(0.0, 0.0);
    assert!(
        t.anchor.is_none(),
        "clear() ran after set_anchor(), so there is no anchor left to keep"
    );
}

#[test]
fn a_restarted_trail_renders_from_its_anchor() {
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    t.start(5.0, 5.0);

    let mut buf = Vec::new();
    t.write_to_buffer(5.0, 5.0, &mut buf);
    assert_eq!(buf, vec![2.0, 3.0, 5.0, 5.0], "anchor then the seed point");

    t.write_to_buffer(5.0, 10.0, &mut buf);
    assert_eq!(buf, vec![2.0, 3.0, 5.0, 5.0, 5.0, 10.0]);
}

#[test]
fn a_cleared_trail_renders_nothing() {
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    t.clear();

    let mut buf = Vec::new();
    t.write_to_buffer(10.0, 5.0, &mut buf);
    assert!(buf.is_empty(), "nothing left to draw, got {:?}", buf);
    assert!(approx(t.length(10.0, 5.0), 0.0));
}

// =====================================================================
// Trail::length / Trail::write_to_buffer
//
// `length` is the committed path plus the live stretch to the player.
// `write_to_buffer` flattens anchor + waypoints + live position into the
// [x,y,x,y,...] array the renderer reads out of WASM memory.
// =====================================================================

#[test]
fn length_is_zero_for_an_empty_trail() {
    let t = Trail::new();
    assert!(approx(t.length(50.0, 50.0), 0.0));
}

#[test]
fn length_measures_from_the_only_point_when_there_is_one() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    assert!(approx(t.length(3.0, 4.0), 5.0), "got {}", t.length(3.0, 4.0));
}

#[test]
fn length_adds_the_live_stretch_to_the_committed_path() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    t.add_point(10.0, 10.0);

    assert!(
        approx(t.length(10.0, 10.0), 20.0),
        "standing on the last waypoint is just the committed path, got {}",
        t.length(10.0, 10.0)
    );
    assert!(
        approx(t.length(10.0, 15.0), 25.0),
        "five units past it, got {}",
        t.length(10.0, 15.0)
    );
}

#[test]
fn length_equals_the_walked_waypoints_plus_the_live_stretch() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    for p in [(3.0, 0.0), (10.0, 0.0), (10.0, 4.0), (4.0, 4.0)] {
        t.add_point(p.0, p.1);
    }
    let (lx, ly) = *t.points.last().unwrap();
    let expected = walked_length(&t) + dist(lx, ly, 4.0, 9.0);
    assert!(
        approx(t.length(4.0, 9.0), expected),
        "reported {} vs computed {}",
        t.length(4.0, 9.0),
        expected
    );
}

#[test]
fn length_under_reports_after_the_player_doubles_back() {
    // Consequence of the backward-merge hazard (see Leads): `length` is what
    // gameplay rules read, and after walking 10 out and 5 back it reports 5.
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    t.add_point(5.0, 0.0);
    assert!(
        approx(t.length(5.0, 0.0), 5.0),
        "15 units were walked; the trail reports {}",
        t.length(5.0, 0.0)
    );
}

#[test]
fn write_to_buffer_emits_nothing_for_an_empty_trail() {
    let t = Trail::new();
    let mut buf = vec![99.0, 99.0];
    t.write_to_buffer(5.0, 5.0, &mut buf);
    assert!(buf.is_empty(), "the buffer must be cleared first, got {:?}", buf);
}

#[test]
fn write_to_buffer_emits_only_the_anchor_when_there_are_no_waypoints() {
    // Degenerate: the live position is skipped because there is no waypoint to
    // compare it against, so a lone anchor is all the renderer receives.
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    let mut buf = Vec::new();
    t.write_to_buffer(5.0, 5.0, &mut buf);
    assert_eq!(buf, vec![2.0, 3.0]);
}

#[test]
fn write_to_buffer_lays_out_anchor_then_waypoints_then_live_position() {
    let mut t = Trail::new();
    t.set_anchor(2.0, 3.0);
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    t.add_point(10.0, 10.0);

    let mut buf = Vec::new();
    t.write_to_buffer(10.0, 15.0, &mut buf);
    assert_eq!(
        buf,
        vec![2.0, 3.0, 0.0, 0.0, 10.0, 0.0, 10.0, 10.0, 10.0, 15.0],
        "anchor first, live position last"
    );
    assert_eq!(buf.len() % 2, 0, "the buffer is flat (x,y) pairs");
}

#[test]
fn write_to_buffer_omits_the_anchor_when_none_is_set() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);

    let mut buf = Vec::new();
    t.write_to_buffer(10.0, 5.0, &mut buf);
    assert_eq!(buf, vec![0.0, 0.0, 10.0, 0.0, 10.0, 5.0]);
}

#[test]
fn write_to_buffer_drops_a_live_position_that_duplicates_the_last_waypoint() {
    // A zero-length terminal segment destabilises the ribbon geometry, so it
    // is suppressed — using the same 1e-8 squared threshold as
    // check_live_segment_intersection, which keeps renderer and collision
    // agreeing on when a live stretch exists.
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);

    let mut buf = Vec::new();
    t.write_to_buffer(10.0, 0.0, &mut buf);
    assert_eq!(buf, vec![0.0, 0.0, 10.0, 0.0], "exactly on the waypoint");

    t.write_to_buffer(10.0, 0.00005, &mut buf);
    assert_eq!(
        buf,
        vec![0.0, 0.0, 10.0, 0.0],
        "inside the 1e-4 dead zone it is still suppressed"
    );

    t.write_to_buffer(10.0, 0.001, &mut buf);
    assert_eq!(
        buf,
        vec![0.0, 0.0, 10.0, 0.0, 10.0, 0.001],
        "past the dead zone it is emitted"
    );
}

// =====================================================================
// Trail::check_segment_intersection / check_live_segment_intersection
//
// How OTHER players collide with this trail. `seg_idx` arrives from the
// grid's per-cell index (`Grid::trail_segments_at`), so it may be stale —
// the length guard exists precisely for that.
// =====================================================================

/// Two segments: 0 = (0,0)->(10,0) along the x-axis, 1 = (10,0)->(10,10)
/// up the right-hand side.
const CORNER: [(f32, f32); 3] = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0)];

#[test]
fn check_segment_intersection_addresses_the_segment_it_is_given() {
    let t = trail_with(&CORNER);

    // A horizontal query at y = 5 can only meet the vertical segment.
    assert!(t.check_segment_intersection(1, 5.0, 5.0, 15.0, 5.0));
    assert!(!t.check_segment_intersection(0, 5.0, 5.0, 15.0, 5.0));

    // A vertical query at x = 5 can only meet the horizontal segment.
    assert!(t.check_segment_intersection(0, 5.0, -5.0, 5.0, 5.0));
    assert!(!t.check_segment_intersection(1, 5.0, -5.0, 5.0, 5.0));
}

#[test]
fn check_segment_intersection_returns_false_when_nothing_is_crossed() {
    let t = trail_with(&CORNER);
    assert!(!t.check_segment_intersection(0, 50.0, 50.0, 60.0, 60.0));
    assert!(!t.check_segment_intersection(1, 50.0, 50.0, 60.0, 60.0));
}

#[test]
fn check_segment_intersection_rejects_indices_past_the_end() {
    let t = trail_with(&CORNER);
    // Three points means two segments, 0 and 1. Index 2 names a point with
    // nothing after it.
    assert!(!t.check_segment_intersection(2, 5.0, -5.0, 5.0, 5.0));
    assert!(!t.check_segment_intersection(999, 5.0, -5.0, 5.0, 5.0));
}

#[test]
fn check_segment_intersection_rejects_every_index_on_an_empty_trail() {
    let t = trail_with(&[]);
    assert!(!t.check_segment_intersection(0, 5.0, -5.0, 5.0, 5.0));

    let t = trail_with(&[(0.0, 0.0)]);
    assert!(
        !t.check_segment_intersection(0, 5.0, -5.0, 5.0, 5.0),
        "a lone point is not a segment"
    );
}

#[test]
fn check_segment_intersection_only_guards_against_out_of_range_staleness() {
    // The length check catches an index that no longer exists. It CANNOT catch
    // an index that still exists but now names different geometry — if a trail
    // is rebuilt while the grid still holds old segment indices, this happily
    // tests the wrong segment. See Leads in docs/TEST-LEDGER.md.
    let t = trail_with(&CORNER);
    let rebuilt = trail_with(&[(0.0, 0.0), (0.0, -20.0), (20.0, -20.0)]);

    let q = (5.0f32, 5.0f32, 15.0f32, 5.0f32);
    assert!(t.check_segment_intersection(1, q.0, q.1, q.2, q.3));
    assert!(
        !rebuilt.check_segment_intersection(1, q.0, q.1, q.2, q.3),
        "index 1 is still in range but now points somewhere else entirely"
    );
}

#[test]
fn check_live_segment_intersection_uses_the_stretch_beyond_the_last_waypoint() {
    let t = trail_with(&[(0.0, 0.0), (10.0, 0.0)]);
    // Owner is up at (10,10), so the live stretch is (10,0)->(10,10).
    assert!(t.check_live_segment_intersection(5.0, 5.0, 15.0, 5.0, 10.0, 10.0));
    assert!(
        !t.check_live_segment_intersection(5.0, 5.0, 9.0, 5.0, 10.0, 10.0),
        "a query stopping short of the live stretch misses it"
    );
}

#[test]
fn check_live_segment_intersection_ignores_an_empty_trail() {
    let t = trail_with(&[]);
    assert!(!t.check_live_segment_intersection(5.0, 5.0, 15.0, 5.0, 10.0, 10.0));
}

#[test]
fn check_live_segment_intersection_ignores_a_stationary_owner() {
    // Owner sitting exactly on the last waypoint has no live stretch at all.
    let t = trail_with(&[(0.0, 0.0), (10.0, 0.0)]);
    assert!(!t.check_live_segment_intersection(5.0, -5.0, 15.0, 5.0, 10.0, 0.0));
}

#[test]
fn check_live_segment_intersection_has_a_minimum_stretch_length() {
    // The guard is on SQUARED distance at 1e-8, i.e. 1e-4 of actual distance.
    let t = trail_with(&[(0.0, 0.0), (10.0, 0.0)]);

    // Just inside the dead zone: no live stretch, so no collision.
    assert!(
        !t.check_live_segment_intersection(9.0, 0.00002, 11.0, 0.00002, 10.0, 0.00005),
        "an owner within 1e-4 of the waypoint has no live segment"
    );
    // Just outside it: a real, if tiny, stretch that can be crossed.
    assert!(
        t.check_live_segment_intersection(9.0, 0.0005, 11.0, 0.0005, 10.0, 0.001),
        "past the threshold the stretch becomes collidable"
    );
}

// =====================================================================
// Trail::add_point
//
// Adds a waypoint, except when the new point is collinear with the last
// two — then it extends the final segment in place. `cumulative_length`
// is patched incrementally in both branches and must stay equal to the
// path the waypoints actually describe.
// =====================================================================

#[test]
fn add_point_creates_no_segment_for_the_very_first_point() {
    let mut t = Trail::new();
    assert!(
        t.add_point(3.0, 4.0).is_none(),
        "one point is not yet a segment"
    );
    assert_eq!(t.points, vec![(3.0, 4.0)]);
    assert!(approx(t.cumulative_length, 0.0));
}

#[test]
fn add_point_creates_the_first_segment_on_the_second_point() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    let r = t.add_point(5.0, 0.0).expect("second point closes a segment");

    assert_eq!(r.segment_index, 0);
    assert_eq!(r.from, (0.0, 0.0));
    assert_eq!(r.to, (5.0, 0.0));
    assert_eq!(t.points, vec![(0.0, 0.0), (5.0, 0.0)]);
    assert!(approx(t.cumulative_length, 5.0));
}

#[test]
fn add_point_extends_the_last_segment_when_collinear() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(5.0, 0.0);
    t.add_point(10.0, 0.0);

    assert_eq!(
        t.points,
        vec![(0.0, 0.0), (10.0, 0.0)],
        "carrying straight on must not add a waypoint"
    );
    assert!(
        approx(t.cumulative_length, 10.0),
        "length should follow the extension, got {}",
        t.cumulative_length
    );
}

#[test]
fn add_point_reports_only_the_newly_walked_stretch_when_extending() {
    // Cell registration only needs the part that was not walked before.
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(5.0, 0.0);
    let r = t.add_point(10.0, 0.0).expect("an extension still reports a segment");

    assert_eq!(r.segment_index, 0, "the segment being extended, not a new one");
    assert_eq!(r.from, (5.0, 0.0), "from the old end, not the segment start");
    assert_eq!(r.to, (10.0, 0.0));
}

#[test]
fn add_point_starts_a_new_segment_when_the_direction_changes() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    let r = t.add_point(10.0, 7.0).expect("a turn commits a new segment");

    assert_eq!(t.points, vec![(0.0, 0.0), (10.0, 0.0), (10.0, 7.0)]);
    assert_eq!(r.segment_index, 1);
    assert_eq!(r.from, (10.0, 0.0));
    assert_eq!(r.to, (10.0, 7.0));
}

#[test]
fn add_point_collapses_a_long_straight_run_to_one_segment() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    for i in 1..=20 {
        t.add_point(i as f32, 0.0);
    }
    assert_eq!(
        t.points,
        vec![(0.0, 0.0), (20.0, 0.0)],
        "twenty steps in a straight line are still one segment"
    );
    assert!(approx(t.cumulative_length, 20.0));
}

#[test]
fn add_point_keeps_cumulative_length_equal_to_the_walked_path() {
    // The invariant that makes the O(1) length() correct: the incrementally
    // patched total must never drift from the waypoints it summarises.
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    for p in [
        (3.0, 0.0),
        (6.0, 0.0),   // collinear extension
        (10.0, 0.0),  // collinear extension
        (10.0, 4.0),  // turn
        (10.0, 9.0),  // collinear extension
        (4.0, 9.0),   // turn
        (4.0, 2.0),   // turn
    ] {
        t.add_point(p.0, p.1);
        assert!(
            approx(t.cumulative_length, walked_length(&t)),
            "after {:?}: cumulative {} vs walked {}",
            p,
            t.cumulative_length,
            walked_length(&t)
        );
    }
    assert_eq!(t.points.len(), 5, "three turns plus the origin: {:?}", t.points);
}

#[test]
fn add_point_merge_tolerance_is_an_unnormalised_cross_product() {
    // The collinearity test compares |cross| against a fixed 1e-4, and cross
    // scales with segment length. The same *shape* therefore merges at small
    // scale and not at large — worth knowing before anyone retunes it.
    let mut small = Trail::new();
    small.start(0.0, 0.0);
    small.add_point(5.0, 0.0);
    small.add_point(10.0, 1e-5);
    assert_eq!(
        small.points.len(),
        2,
        "a 1e-5 kink over 10 units is treated as straight"
    );

    let mut large = Trail::new();
    large.start(0.0, 0.0);
    large.add_point(500.0, 0.0);
    large.add_point(1000.0, 1e-2);
    assert_eq!(
        large.points.len(),
        3,
        "the same 1e-5 relative kink over 1000 units is treated as a turn"
    );
}

#[test]
fn add_point_shrinks_the_segment_when_walked_backwards() {
    // HAZARD, asserted as observed behaviour. Reversing along the current
    // heading is collinear, so it merges — and because the new end is nearer
    // the segment start, the trail gets SHORTER instead of recording that the
    // player doubled back. Together with
    // `self_intersection_never_flags_the_segment_the_head_is_attached_to`,
    // a 180° turn is unhandled at the trail layer entirely. See Leads.
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    assert!(approx(t.cumulative_length, 10.0));

    t.add_point(5.0, 0.0);
    assert_eq!(
        t.points,
        vec![(0.0, 0.0), (5.0, 0.0)],
        "the segment end was pulled back rather than a waypoint added"
    );
    assert!(
        approx(t.cumulative_length, 5.0),
        "the trail reports 5 units walked after walking 15, got {}",
        t.cumulative_length
    );
}

#[test]
fn add_point_treats_a_clear_turn_as_a_turn() {
    let mut t = Trail::new();
    t.start(0.0, 0.0);
    t.add_point(5.0, 0.0);
    t.add_point(10.0, 1.0);
    assert_eq!(t.points.len(), 3, "a visible kink must survive as a waypoint");
}

// =====================================================================
// Trail::check_self_intersection_segment
//
// Two independent checks run: the movement segment (prev->cur) and the
// live head segment (last waypoint->cur). Both deliberately skip the
// last committed segment, which shares an endpoint with the head and
// would otherwise register as a permanent collision.
// =====================================================================

#[test]
fn self_intersection_needs_at_least_two_points() {
    assert!(!trail_with(&[]).check_self_intersection_segment(0.0, 0.0, 5.0, 5.0));
    assert!(!trail_with(&[(0.0, 0.0)]).check_self_intersection_segment(0.0, 0.0, 5.0, 5.0));
}

#[test]
fn self_intersection_ignores_a_single_segment_trail() {
    // One committed segment plus the head is two adjacent segments; they
    // cannot cross, so nothing is checked at all.
    let t = trail_with(&[(0.0, 0.0), (10.0, 0.0)]);
    assert!(!t.check_self_intersection_segment(10.0, 0.0, 10.0, -50.0));
}

#[test]
fn self_intersection_detects_the_head_crossing_an_earlier_segment() {
    // Head runs from (5,10) straight down through segment 0 at (5,0).
    let t = trail_with(&L_TRAIL);
    assert!(
        t.check_self_intersection_segment(5.0, 9.0, 5.0, -5.0),
        "driving through your own trail must be fatal"
    );
}

#[test]
fn self_intersection_ignores_a_head_moving_away() {
    let t = trail_with(&L_TRAIL);
    assert!(
        !t.check_self_intersection_segment(5.0, 10.0, 5.0, 15.0),
        "moving away from the trail is not a collision"
    );
    assert!(
        !t.check_self_intersection_segment(5.0, 10.0, 2.0, 10.0),
        "continuing along the same heading is not a collision"
    );
}

#[test]
fn self_intersection_detects_the_movement_segment_on_its_own() {
    // The short movement (2,-1)->(2,1) punches through segment 0 at (2,0),
    // while the head segment (5,10)->(2,1) never reaches y=0. Only the
    // movement check can catch this one.
    let t = trail_with(&L_TRAIL);
    assert!(
        !t.check_self_intersection_segment(2.0, 1.0, 2.0, 1.0),
        "sanity: the head alone does not cross, so the next assert isolates \
         the movement check"
    );
    assert!(
        t.check_self_intersection_segment(2.0, -1.0, 2.0, 1.0),
        "the movement segment crossed the trail even though the head did not"
    );
}

#[test]
fn self_intersection_skips_the_movement_check_when_stationary() {
    // prev == cur means there is no movement segment to test; only the head
    // is considered.
    let t = trail_with(&L_TRAIL);
    assert!(!t.check_self_intersection_segment(2.0, 1.0, 2.0, 1.0));
}

#[test]
fn self_intersection_counts_merely_touching_an_earlier_segment() {
    // The head stops exactly ON segment 0 rather than passing through it.
    // This still kills — there is no grazing tolerance.
    let t = trail_with(&L_TRAIL);
    assert!(
        t.check_self_intersection_segment(5.0, 9.0, 5.0, 0.0),
        "landing on your own trail counts as hitting it"
    );
}

#[test]
fn self_intersection_never_flags_the_segment_the_head_is_attached_to() {
    // Reversing back along the segment just travelled is NOT reported: the
    // last committed segment is excluded from both checks. Input handling is
    // what prevents a 180° turn, not this function.
    let t = trail_with(&[(0.0, 0.0), (10.0, 0.0), (10.0, 10.0)]);
    assert!(
        !t.check_self_intersection_segment(10.0, 10.0, 10.0, 5.0),
        "retracing the current segment is not treated as self-intersection"
    );
}

#[test]
fn self_intersection_detects_a_crossing_of_the_first_segment_from_a_long_trail() {
    // A full loop back onto the opening segment.
    let t = trail_with(&[
        (0.0, 0.0),
        (10.0, 0.0),
        (10.0, 10.0),
        (-5.0, 10.0),
        (-5.0, -5.0),
    ]);
    // Travelling right along y = -4, still clear of everything.
    assert!(
        !t.check_self_intersection_segment(-5.0, -4.0, 5.0, -4.0),
        "running parallel below the trail is not a collision"
    );
    // Turning up drives through segment 0 (y = 0, x in 0..10) at (5,0).
    assert!(
        t.check_self_intersection_segment(5.0, -4.0, 5.0, 4.0),
        "closing the loop across the opening segment must be caught"
    );
}

// ── Where a cut lands (arc lengths) ─────────────────────────────────────────

/// A trail from (0, 0) east to (10, 0), then north to (10, 10), with the
/// render anchor 1 unit back inside the zone at (-1, 0).
fn l_trail() -> Trail {
    let mut t = Trail::new();
    t.set_anchor(-1.0, 0.0);
    t.start(0.0, 0.0);
    t.add_point(10.0, 0.0);
    t.add_point(10.0, 10.0);
    t
}

#[test]
fn arc_lengths_run_from_the_anchor_along_the_drawn_line() {
    let t = l_trail();
    assert_eq!(t.arc_to(0), 1.0, "the anchor stub counts");
    assert_eq!(t.arc_to(1), 11.0);
    assert_eq!(t.arc_to(2), 21.0);
}

#[test]
fn a_cut_lands_where_the_crossing_is() {
    let t = l_trail();
    // Straight down through (4, 0) on the first segment.
    assert!((t.cut_arc(0, 4.0, 1.0, 4.0, -1.0) - 5.0).abs() < 1e-4);
    // Across (10, 6) on the second.
    assert!((t.cut_arc(1, 9.0, 6.0, 11.0, 6.0) - 17.0).abs() < 1e-4);
    // The live segment, from (10, 10) to an owner at (4, 10): crossed at (7, 10).
    assert!((t.live_cut_arc(7.0, 11.0, 7.0, 9.0, 4.0, 10.0) - 24.0).abs() < 1e-4);
}

#[test]
fn a_self_cut_says_where_it_crossed() {
    let mut t = l_trail();
    t.add_point(5.0, 10.0);
    t.add_point(5.0, 2.0);
    // Heading on south from (5, 2) to (5, -1) crosses the first segment at (5, 0).
    let arc = t.self_cut_arc(5.0, 2.0, 5.0, -1.0).expect("the step crosses the trail");
    assert!((arc - 6.0).abs() < 1e-4, "{arc}");
    assert!(t.self_cut_arc(5.0, 2.0, 5.0, 1.0).is_none());
}

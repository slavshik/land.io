use super::*;
use crate::components::{PlayerState, Transform};
use crate::engine::GameEngine;
use crate::zone::{self, Zone};

fn trail_from(x: f32, y: f32) -> Trail {
    let mut trail = Trail::new();
    trail.start(x, y);
    trail
}

// An unobstructed departure directly away from home. Fixing the geometry lets
// these tests distinguish random choices from differences in the environment.
fn outside(ai: &mut BotAI, dt: f32, x: f32) -> f32 {
    ai.steer_outside(
        dt,
        x,
        0.0,
        0.0,
        &trail_from(0.0, 0.0),
        &[],
        -10.0,
        0.0,
        false,
        &Field::square(100.0),
    )
}

#[test]
fn excursions_vary_reach_handedness_and_curve_shape() {
    let mut ai = BotAI::new(42);
    let mut left = 0;
    let mut tighter = 0;
    let mut wider = 0;
    let mut min_reach = f32::MAX;
    let mut max_reach = 0.0f32;
    for _ in 0..64 {
        ai.reset_navigation();
        let first = outside(&mut ai, 0.1, 20.0);
        let mut previous = first;
        let mut last_step = 0.0;
        for _ in 0..30 {
            let heading = outside(&mut ai, 0.1, 20.0);
            last_step = (heading - previous).abs();
            previous = heading;
        }
        left += usize::from(first < 0.0);
        tighter += usize::from(last_step > first.abs() * 1.1);
        wider += usize::from(last_step < first.abs() * 0.9);
        min_reach = min_reach.min(ai.enclose_at);
        max_reach = max_reach.max(ai.enclose_at);
    }
    assert!((16..48).contains(&left), "both curl directions must occur");
    assert!(
        tighter > 8 && wider > 8,
        "curves must both tighten and widen"
    );
    assert!(max_reach / min_reach > 1.7, "successive reaches must vary");
}

#[test]
fn departures_are_varied_but_held_until_the_next_capture() {
    let field = Field::square(100.0);
    let mut quadrants = [false; 4];
    for seed in 0..32 {
        let mut ai = BotAI::new(seed);
        let heading = ai.steer_inside(0.0, 0.0, 0.0, &field);
        quadrants[(heading / (PI * 0.5)) as usize] = true;
        for tick in 0..60 {
            assert_eq!(ai.steer_inside(1.0, 0.0, tick as f32, &field), heading);
        }
        ai.reset_navigation();
        let next = ai.steer_inside(0.0, 0.0, heading, &field);
        assert_ne!(next, heading);
        assert!((next - heading).abs() <= 1.1);
        ai.reset_for_respawn();
        let respawn = ai.steer_inside(0.0, 0.0, 0.0, &field);
        assert_ne!(respawn, heading, "respawn must not repeat the first plan");
        assert!((1.5..2.5).contains(&ai.respawn_delay()));
    }
    assert!(quadrants.into_iter().all(|seen| seen));
}

#[test]
fn seeded_plans_replay_after_snapshot_and_ignore_inside_tick_count() {
    let mut ai = BotAI::new(17);
    let field = Field::square(100.0);
    ai.steer_inside(0.0, 0.0, 0.0, &field);
    let mut clone = ai.clone();
    for _ in 0..100 {
        clone.steer_inside(0.0, 0.0, 0.0, &field);
    }
    assert_eq!(outside(&mut ai, 0.1, 20.0), outside(&mut clone, 0.1, 20.0));
    let json = serde_json::to_string(&ai).unwrap();
    let mut restored: BotAI = serde_json::from_str(&json).unwrap();
    for _ in 0..40 {
        assert_eq!(
            outside(&mut ai, 0.017, 20.0),
            outside(&mut restored, 0.017, 20.0)
        );
    }
    let mut legacy: BotAI =
        serde_json::from_str(r#"{"seed":17,"respawn_timer":-1.0,"escaping":false}"#).unwrap();
    assert!(outside(&mut legacy, 0.017, 20.0).is_finite());
}

#[test]
fn closing_keeps_turning_when_distance_to_departure_shrinks() {
    let mut ai = BotAI::new(42);
    let first = outside(&mut ai, 0.1, 20.0);
    let next = outside(&mut ai, 0.1, 0.1);
    assert!(next.abs() > first.abs());
    assert_eq!(next.signum(), first.signum());
}

#[test]
fn random_plans_preserve_escape_banking_and_wall_steering() {
    let field = Field::square(100.0);
    let zone = [[-6.0, -6.0], [6.0, -6.0], [6.0, 6.0], [-6.0, 6.0]];
    for seed in 0..64 {
        let mut ai = BotAI::new(seed);
        outside(&mut ai, 0.1, 20.0);
        let escape = ai.steer_outside(
            0.017,
            8.0,
            1.0,
            0.0,
            &trail_from(6.0, 0.0),
            &zone,
            0.0,
            0.0,
            true,
            &field,
        );
        assert!((escape.abs() - PI).abs() < 1e-5);
        assert!(ai.escaping);
        let bank = ai.steer_outside(
            0.017,
            8.0,
            1.0,
            PI,
            &trail_from(6.0, 0.0),
            &zone,
            0.0,
            0.0,
            false,
            &field,
        );
        assert!((bank.abs() - PI).abs() < 1e-5);
        assert!(!ai.escaping);
        let wall = ai.steer_inside(99.0, 0.0, 0.0, &field);
        assert!(wall.cos() < -0.99);
    }
}

#[test]
fn varied_bots_close_real_captures_without_opponents() {
    // Use the actual simulation, including steering lag, thick trails, and
    // polygon capture. Every sampled seed must grow beyond its spawn circle.
    let mut min_area = f32::MAX;
    let mut max_area = 0.0f32;
    for seed in 0..32 {
        let mut engine = GameEngine::new(30, 5.0);
        engine.remove_player(1);
        let id = engine.add_bot();
        let entity = engine.player_entities[0];
        engine.grid.clear_owner(id);
        *engine.world.get::<&mut Zone>(entity).unwrap() =
            zone::create_initial_zone(&mut engine.grid, 0.0, 0.0, id);
        *engine.world.get::<&mut Transform>(entity).unwrap() = Transform::new(0.0, 0.0);
        *engine.world.get::<&mut BotAI>(entity).unwrap() = BotAI::new(seed);
        let initial_area = engine.world.get::<&Zone>(entity).unwrap().area;
        let mut captured = false;
        for _ in 0..900 {
            engine.tick(1.0 / 60.0);
            assert!(
                engine.world.get::<&PlayerState>(entity).unwrap().alive,
                "seed {seed} died during an unobstructed capture"
            );
            let area = engine.world.get::<&Zone>(entity).unwrap().area;
            if area > initial_area + 1.0 {
                min_area = min_area.min(area - initial_area);
                max_area = max_area.max(area - initial_area);
                captured = true;
                break;
            }
        }
        assert!(captured, "seed {seed} failed to bank its first loop in 15s");
    }
    assert!(
        max_area > min_area * 2.0,
        "captures should differ substantially in size"
    );
}

fn committed(points: &[(f32, f32)]) -> Trail {
    let mut trail = Trail::new();
    trail.points.extend_from_slice(points);
    trail
}

#[test]
fn route_check_follows_the_turn_not_the_straight_line() {
    // A wall just ahead: the straight line behind never touches it, but
    // the smoothed turn from facing +x swings through it first.
    let trail = committed(&[(0.1, -2.0), (0.1, 2.0), (5.0, 2.0), (5.0, 3.0)]);
    assert!(!route_clear(&trail, [0.0, 0.0], 0.0, [-5.0, 0.0]));
    assert!(route_clear(&trail, [0.0, 0.0], PI, [-5.0, 0.0]));
    // The newest committed segment is adjacent to the head; it is skipped.
    assert!(route_clear(&trail, [4.0, 2.5], 0.0, [6.0, 2.5]));
}

#[test]
fn abandoned_loops_return_home_around_their_own_trail() {
    let zone = [[-6.0, -6.0], [6.0, -6.0], [6.0, 6.0], [-6.0, 6.0]];
    // Trail blocks the nearest boundary point and the upper corner.
    let trail = committed(&[(8.0, -2.0), (8.0, 2.0), (20.0, 2.0), (20.0, 4.0)]);
    let field = Field::square(100.0);
    let mut ai = BotAI::new(3);
    ai.note_hunt(0.0, false);
    assert!(!ai.returning, "hunts inside home do not end a loop");
    ai.note_hunt(0.0, true);
    let heading = ai.steer_outside(
        0.017, 10.0, 0.0, 0.0, &trail, &zone, 0.0, 0.0, false, &field,
    );
    let expected = (-6.0f32).atan2(-4.0);
    assert!((heading - expected).abs() < 1e-5, "{heading} vs {expected}");
    assert!(route_clear(&trail, [10.0, 0.0], 0.0, [6.0, -6.0]));
    ai.steer_inside(0.0, 0.0, 0.0, &field);
    assert!(!ai.returning);
}

#[test]
fn loops_that_would_cross_their_trail_go_home_instead() {
    let zone = [[-6.0, -6.0], [6.0, -6.0], [6.0, 6.0], [-6.0, 6.0]];
    // Straight on (not yet curling) runs into the bot's own earlier trail.
    let trail = committed(&[(12.0, -4.0), (12.0, 4.0), (30.0, 4.0), (30.0, 5.0)]);
    let field = Field::square(100.0);
    let mut ai = BotAI::new(3);
    let heading = ai.steer_outside(
        0.017, 10.0, 0.0, 0.0, &trail, &zone, 0.0, 0.0, false, &field,
    );
    assert!(ai.returning);
    assert!(heading.cos() < -0.99, "heads back to (6, 0), got {heading}");
}

#[test]
fn debug_waypoints_appear_on_departure_and_clear_when_reached() {
    let field = Field::square(100.0);
    let mut ai = BotAI::new(3);
    outside(&mut ai, 0.017, 0.1);
    let [turn, target] = ai.waypoints();
    let turn = turn.expect("a departure plans its turn point");
    assert!((turn[0] - ai.enclose_at).abs() < 1e-4 && turn[1].abs() < 1e-6);
    assert!(target.is_none());
    // Reaching the turn point starts the curl and clears it.
    let past = ai.enclose_at + 0.1;
    outside(&mut ai, 0.017, past);
    assert_eq!(ai.waypoints(), [None, None]);

    // A trail-blocked loop returns home: the target is that home point.
    let zone = [[-6.0, -6.0], [6.0, -6.0], [6.0, 6.0], [-6.0, 6.0]];
    let trail = committed(&[(12.0, -4.0), (12.0, 4.0), (30.0, 4.0), (30.0, 5.0)]);
    let mut ai = BotAI::new(3);
    ai.steer_outside(
        0.017, 10.0, 0.0, 0.0, &trail, &zone, 0.0, 0.0, false, &field,
    );
    assert_eq!(ai.waypoints(), [None, Some([6.0, 0.0])]);
    ai.steer_inside(0.0, 0.0, 0.0, &field);
    assert_eq!(ai.waypoints(), [None, None]);
}

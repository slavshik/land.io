use super::*;

fn human_pos(engine: &GameEngine) -> (f32, f32) {
    let t = engine.world.get::<&Transform>(engine.player_entities[0]).unwrap();
    (t.x, t.y)
}

fn human_alive(engine: &GameEngine) -> bool {
    engine.world.get::<&PlayerState>(engine.player_entities[0]).unwrap().alive
}

#[test]
fn driving_into_the_edge_slides_along_it_instead_of_dying() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let half = engine.grid.world_extent() * 0.5;

    // Mostly right, a little up: into the right wall at a shallow angle.
    // Long enough to reach the wall from anywhere, not long enough for the
    // trail-length limit.
    let heading = 0.3f32;
    let mut at_wall = None;
    for _ in 0..(60 * 25) {
        engine.set_target_angle(heading);
        engine.tick(1.0 / 60.0);
        assert!(human_alive(&engine), "the edge must not kill");
        let (x, y) = human_pos(&engine);
        assert!(x <= half - EDGE_MARGIN + 1e-4, "went through the wall: x={x}");
        if at_wall.is_none() && x >= half - EDGE_MARGIN - 1e-4 {
            at_wall = Some(y);
        }
        if let Some(y0) = at_wall {
            if y - y0 > 3.0 {
                return; // pinned to the wall and still moving along it
            }
        }
    }
    panic!("never slid along the wall (reached it at y={at_wall:?})");
}

#[test]
fn a_circular_field_holds_every_player_and_zone_inside_it() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..10 {
        engine.add_bot();
    }
    assert!(engine.set_field_circle(64));
    let circle_area = std::f32::consts::PI * (engine.grid.world_extent() * 0.5).powi(2);
    assert!((engine.field_area() / circle_area - 1.0).abs() < 0.01);

    for t in 0..3000 {
        // The human spins so it hits the edge from every direction.
        engine.set_target_angle((t / 90) as f32 * 1.1);
        engine.tick(1.0 / 60.0);
        if !human_alive(&engine) {
            engine.respawn();
        }
        for &e in &engine.player_entities {
            if !engine.world.get::<&PlayerState>(e).unwrap().alive {
                continue;
            }
            let tr = engine.world.get::<&Transform>(e).unwrap();
            let d = engine.field.depth(tr.x, tr.y);
            assert!(d >= EDGE_MARGIN - 1e-3, "tick {t}: player outside the field, depth {d}");
            for p in &engine.world.get::<&Zone>(e).unwrap().points {
                let d = engine.field.depth(p[0], p[1]);
                assert!(d >= -1e-2, "tick {t}: zone point outside the field, depth {d}");
            }
        }
    }
}

/// Concave outlines are fields too (countries); crossing, oversized,
/// ragged and non-finite ones are refused and change nothing.
#[test]
fn set_field_refuses_a_crossing_or_oversized_outline_and_changes_nothing() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let before = engine.field.points.clone();
    let bow_tie = [-50.0, -50.0, 50.0, 50.0, 50.0, -50.0, -50.0, 50.0];
    assert!(!engine.set_field(&bow_tie));
    let huge = [-500.0, -500.0, 500.0, -500.0, 0.0, 500.0];
    assert!(!engine.set_field(&huge));
    assert!(!engine.set_field(&[-10.0, -10.0, 10.0, -10.0, 0.0, 10.0, 5.0]));
    assert!(!engine.set_field(&[-10.0, -10.0, f32::NAN, -10.0, 0.0, 10.0]));
    assert_eq!(engine.field.points, before);
    let notch = [-50.0, -50.0, 50.0, -50.0, 50.0, 50.0, 0.0, 0.0, -50.0, 50.0];
    assert!(engine.set_field(&notch), "a concave outline is a field");
}

#[test]
fn set_field_respawns_everyone_inside_the_new_field() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..8 {
        engine.add_bot();
    }
    // A small triangle in one corner of the world.
    assert!(engine.set_field(&[0.0, 0.0, 70.0, 0.0, 0.0, 70.0]));
    for &e in &engine.player_entities {
        let tr = engine.world.get::<&Transform>(e).unwrap();
        assert!(engine.field.contains(tr.x, tr.y, 0.0), "spawned outside at ({}, {})", tr.x, tr.y);
    }
}

fn place_for_motion(engine: &mut GameEngine, x: f32, y: f32, angle: f32) -> Entity {
    let entity = engine.player_entities[0];
    {
        let mut transform = engine.world.get::<&mut Transform>(entity).unwrap();
        *transform = Transform::new(x, y);
        transform.angle = angle;
    }
    engine.set_target_angle(angle);
    entity
}

/// Holding into the wall at a slant, the heading eases round to the way
/// along it: never back toward the wall, not in one snap, and all the way.
#[test]
fn wall_contact_gradually_aligns_heading_even_with_held_input() {
    use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, PI, TAU};
    let edge = 100.0 - EDGE_MARGIN;
    // Both ways along the right wall, and one across the angle seam on the
    // top wall.
    for (x, y, heading, tangent) in [
        (edge, 0.0, FRAC_PI_4, FRAC_PI_2),
        (edge, 0.0, -FRAC_PI_4, -FRAC_PI_2),
        (0.0, edge, TAU + 3.0 * FRAC_PI_4, TAU + PI),
    ] {
        for hz in [30, 60, 120] {
            let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
            let entity = place_for_motion(&mut engine, x, y, heading);
            let mut previous_error = (tangent - heading).abs();
            for step in 0..hz {
                engine.set_target_angle(heading);
                engine.integrate_motion(entity, 1.0 / hz as f32);
                let angle = engine.world.get::<&Transform>(entity).unwrap().angle;
                let error = (tangent - angle).abs();
                assert!(error <= previous_error + 1e-5, "turned back into the wall at {hz} Hz");
                if step == 0 {
                    assert!(error > 0.1, "wall contact snapped the heading");
                    assert!(error < previous_error, "wall contact did not steer");
                }
                previous_error = error;
            }
            assert!(previous_error < 0.002, "did not align at {hz} Hz: {previous_error}");
        }
    }
}

#[test]
fn wall_alignment_gets_faster_with_movement_speed() {
    use std::f32::consts::{FRAC_PI_2, FRAC_PI_4};
    let mut previous_error = FRAC_PI_4;
    for speed in [2.0, 4.0, 8.0] {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let entity = place_for_motion(&mut engine, 100.0 - EDGE_MARGIN, 0.0, FRAC_PI_4);
        engine.world.get::<&mut Steering>(entity).unwrap().speed = speed;
        for _ in 0..15 {
            engine.integrate_motion(entity, 1.0 / 60.0);
        }
        let angle = engine.world.get::<&Transform>(entity).unwrap().angle;
        let error = FRAC_PI_2 - angle;
        assert!(error > 0.0, "overshot the way along the wall");
        assert!(error < previous_error - 0.05, "speed did not turn it faster");
        previous_error = error;
    }
}

/// Dead square-on there is no side to bend to: the heading is left alone.
#[test]
fn a_head_on_hit_does_not_turn() {
    for heading in [0.0f32, 0.02, -0.02] {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let entity = place_for_motion(&mut engine, 100.0 - EDGE_MARGIN, 0.0, heading);
        for _ in 0..60 {
            engine.set_target_angle(heading);
            engine.integrate_motion(entity, 1.0 / 60.0);
        }
        let angle = engine.world.get::<&Transform>(entity).unwrap().angle;
        assert!((angle - heading).abs() < 1e-5, "heading {heading} turned to {angle}");
    }
}

/// Just past the head-on cone it already leans, and bends that way only.
#[test]
fn a_slanted_hit_bends_only_the_way_it_leans() {
    use std::f32::consts::FRAC_PI_2;
    for (heading, tangent) in [(0.3f32, FRAC_PI_2), (-0.3, -FRAC_PI_2)] {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let entity = place_for_motion(&mut engine, 100.0 - EDGE_MARGIN, 0.0, heading);
        for _ in 0..60 {
            engine.set_target_angle(heading);
            engine.integrate_motion(entity, 1.0 / 60.0);
        }
        let angle = engine.world.get::<&Transform>(entity).unwrap().angle;
        assert!((angle - tangent).abs() < 0.01, "heading {heading} ended at {angle}");
    }
}

/// Input held into a round wall at a slant: the player follows the wall the
/// way it leaned, never turning back, and lives.
#[test]
fn a_round_wall_is_followed_without_turning_back() {
    for target in [0.6f32, -0.6, 2.5] {
        // A small round field, so the wall is reached in a few seconds.
        let mut engine = GameEngine::new(30, DEFAULT_CELL_SIZE);
        assert!(engine.set_field_circle(64));
        let entity = engine.player_entities[0];
        let c = engine.field.centroid();
        let mut around: Option<f32> = None;
        let mut turned = 0.0f32;
        let mut ticks_on_wall = 0;
        for _ in 0..(20 * 60) {
            engine.set_target_angle(target);
            engine.tick(1.0 / 60.0);
            let state = engine.world.get::<&PlayerState>(entity).unwrap();
            assert!(state.alive && !state.is_dying(), "target {target}: cut its own trail");
            drop(state);
            let t = engine.world.get::<&Transform>(entity).unwrap();
            if around.is_none() && engine.field.depth(t.x, t.y) > EDGE_MARGIN + 0.05 {
                continue;
            }
            let a = (t.y - c[1]).atan2(t.x - c[0]);
            if let Some(prev) = around {
                let mut d = a - prev;
                if d > std::f32::consts::PI {
                    d -= std::f32::consts::TAU;
                } else if d < -std::f32::consts::PI {
                    d += std::f32::consts::TAU;
                }
                assert!(turned == 0.0 || d * turned.signum() > -1e-3, "target {target}: turned back along the wall");
                turned += d;
            }
            around = Some(a);
            ticks_on_wall += 1;
            if ticks_on_wall > 8 * 60 {
                break;
            }
        }
        assert!(turned.abs() > 1.0, "target {target}: only went {turned} round");
    }
}

/// Lean the other way into the wall and it slides the other way: it does
/// not stay on the side it first went.
#[test]
fn leaning_the_other_way_slides_the_other_way() {
    let edge = 100.0 - EDGE_MARGIN;
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let entity = place_for_motion(&mut engine, edge, 0.0, 0.6);
    for _ in 0..60 {
        engine.set_target_angle(0.6);
        engine.integrate_motion(entity, 1.0 / 60.0);
    }
    let y_up = engine.world.get::<&Transform>(entity).unwrap().y;
    assert!(y_up > 2.0, "first lean slid up: y = {y_up}");
    for _ in 0..120 {
        engine.set_target_angle(-0.6);
        engine.integrate_motion(entity, 1.0 / 60.0);
    }
    let y_down = engine.world.get::<&Transform>(entity).unwrap().y;
    assert!(y_down < y_up - 2.0, "leaning down did not slide down: {y_up} -> {y_down}");
}

/// A corner closing across the way is rounded: sliding into it along one
/// wall, the player turns up the next one instead of stopping in it.
#[test]
fn a_closing_corner_is_rounded_not_stuck_in() {
    use std::f32::consts::PI;
    let edge = 100.0 - EDGE_MARGIN;
    // Along the bottom wall toward the bottom-left corner, input held a little
    // into the wall.
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let entity = place_for_motion(&mut engine, -80.0, -edge, PI + 0.3);
    for _ in 0..(6 * 60) {
        engine.set_target_angle(PI + 0.3);
        engine.integrate_motion(entity, 1.0 / 60.0);
    }
    let t = engine.world.get::<&Transform>(entity).unwrap();
    assert!(t.x < -edge + 0.1, "never reached the left wall: x = {}", t.x);
    assert!(t.y > -edge + 10.0, "stuck in the corner: y = {}", t.y);
}

/// A wall that falls away is not followed: sliding down a wall that ends,
/// the player goes on straight, though the input still leans toward it,
/// until the input moves.
#[test]
fn an_opening_bend_is_left_straight_until_the_input_moves() {
    use std::f32::consts::{FRAC_PI_2, PI};
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    // An L: its inner wall x = -10 runs from y = -10 up; below it the field
    // opens to the right.
    assert!(engine.set_field(&[-90.0, -90.0, 90.0, -90.0, 90.0, -10.0, -10.0, -10.0, -10.0, 90.0, -90.0, 90.0]));
    let input = 3.0 * FRAC_PI_2 + 0.5; // down, leaning right into the wall
    let entity = place_for_motion(&mut engine, -10.0 - EDGE_MARGIN, 40.0, input);
    for _ in 0..(12 * 60) {
        engine.set_target_angle(input);
        engine.integrate_motion(entity, 1.0 / 60.0);
        let t = engine.world.get::<&Transform>(entity).unwrap();
        if t.y < -30.0 {
            break;
        }
    }
    let t = engine.world.get::<&Transform>(entity).unwrap();
    assert!(t.y < -30.0, "never got past the bend: y = {}", t.y);
    assert!((t.x - (-10.0 - EDGE_MARGIN)).abs() < 0.5, "followed the wall round the bend: x = {}", t.x);
    drop(t);

    // Steering somewhere else takes over again.
    for _ in 0..60 {
        engine.set_target_angle(0.0);
        engine.integrate_motion(entity, 1.0 / 60.0);
    }
    let angle = engine.world.get::<&Transform>(entity).unwrap().angle;
    let off = (angle.rem_euclid(2.0 * PI)).min(2.0 * PI - angle.rem_euclid(2.0 * PI));
    assert!(off < 0.05, "the input did not take over: heading {angle}");
}

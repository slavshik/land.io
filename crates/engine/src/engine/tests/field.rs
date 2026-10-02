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

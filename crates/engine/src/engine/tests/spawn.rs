use super::*;

fn spawns(engine: &GameEngine) -> Vec<(f32, f32)> {
    engine
        .player_entities
        .iter()
        .map(|&p| {
            let t = engine.world.get::<&Transform>(p).unwrap();
            (t.x, t.y)
        })
        .collect()
}

/// Regression: on a round field with ~20+ bots, the old picker ran out of
/// clear cells inside the circle and put the rest on the field's centre,
/// on top of each other. Up to the URL maximum of 50 bots, every starting
/// zone must now be separate and inside the field.
#[test]
fn many_bots_on_a_round_field_spawn_apart() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    assert!(engine.set_field_circle(64));
    for _ in 0..50 {
        engine.add_bot();
    }
    let pos = spawns(&engine);
    let need = zone::INITIAL_ZONE_RADIUS + EDGE_MARGIN;
    for (i, &(x, y)) in pos.iter().enumerate() {
        assert!(engine.field.contains(x, y, need), "player {i} spawned with its zone outside the field");
        for &(u, w) in &pos[i + 1..] {
            let d = ((x - u).powi(2) + (y - w).powi(2)).sqrt();
            assert!(d >= 2.0 * zone::INITIAL_ZONE_RADIUS, "two players spawned {d} apart");
        }
    }
}

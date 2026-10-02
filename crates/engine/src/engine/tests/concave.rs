use super::*;

/// Outlines in a 200-unit world (the default grid), each with a bay, a
/// corner turned inward, or a narrow arm.
fn shapes() -> Vec<(&'static str, Vec<f32>)> {
    vec![
        ("L", vec![-90.0, -90.0, 90.0, -90.0, 90.0, -10.0, -10.0, -10.0, -10.0, 90.0, -90.0, 90.0]),
        ("U", vec![-90.0, -90.0, 90.0, -90.0, 90.0, 90.0, 35.0, 90.0, 35.0, -20.0, -35.0, -20.0, -35.0, 90.0, -90.0, 90.0]),
        (
            "cross",
            vec![
                -30.0, -90.0, 30.0, -90.0, 30.0, -30.0, 90.0, -30.0, 90.0, 30.0, 30.0, 30.0, 30.0, 90.0, -30.0, 90.0, -30.0,
                30.0, -90.0, 30.0, -90.0, -30.0, -30.0, -30.0,
            ],
        ),
        (
            "comb",
            vec![
                -90.0, -90.0, 90.0, -90.0, 90.0, 90.0, 50.0, 90.0, 50.0, 0.0, 20.0, 0.0, 20.0, 90.0, -20.0, 90.0, -20.0, 0.0,
                -50.0, 0.0, -50.0, 90.0, -90.0, 90.0,
            ],
        ),
    ]
}

#[test]
fn concave_fields_are_accepted_and_everyone_starts_inside() {
    for (name, outline) in shapes() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..8 {
            engine.add_bot();
        }
        assert!(engine.set_field(&outline), "{name} refused");
        assert!(engine.field.is_concave(), "{name}");
        for &e in &engine.player_entities {
            let t = engine.world.get::<&Transform>(e).unwrap();
            assert!(engine.field.depth(t.x, t.y) > zone::INITIAL_ZONE_RADIUS, "{name}: spawned at ({}, {})", t.x, t.y);
        }
    }
}

/// Two minutes of bots on each shape: nobody leaves the field, no zone grows
/// past it, bots keep capturing, and none sits pressed into a wall.
#[test]
fn bots_play_concave_fields_without_escaping_or_sticking() {
    const DT: f32 = 1.0 / 30.0;
    const WINDOW: usize = 90; // three seconds
    for (name, outline) in shapes() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.enable_autoplay();
        for _ in 0..8 {
            engine.add_bot();
        }
        assert!(engine.set_field(&outline));
        let count = engine.player_entities.len();
        let mut anchor = vec![None::<(f32, f32)>; count];
        let mut stuck = 0;
        let mut captures = 0;
        for tick in 0..(120.0 / DT) as usize {
            engine.tick(DT);
            for (i, &e) in engine.player_entities.iter().enumerate() {
                let alive = engine.world.get::<&PlayerState>(e).is_ok_and(|s| s.alive);
                let t = engine.world.get::<&Transform>(e).unwrap();
                if alive {
                    assert!(
                        engine.field.depth(t.x, t.y) >= EDGE_MARGIN - 1e-2,
                        "{name}: player {i} out at ({}, {})",
                        t.x,
                        t.y
                    );
                }
                if tick % WINDOW == 0 {
                    if let (true, Some((ax, ay))) = (alive, anchor[i]) {
                        // Pressed into a wall: barely moved in three seconds
                        // and still beside the edge.
                        if (t.x - ax).hypot(t.y - ay) < 1.0 && engine.field.depth(t.x, t.y) < 2.0 {
                            stuck += 1;
                        }
                    }
                    anchor[i] = alive.then_some((t.x, t.y));
                }
                if let Ok(z) = engine.world.get::<&Zone>(e) {
                    assert!(z.area <= engine.field.area * 1.001, "{name}: zone bigger than the field");
                }
            }
            captures += (0..count).filter(|&i| engine.render_buf.players[i * PLAYER_STRIDE + 8] > 0.0).count();
        }
        assert_eq!(stuck, 0, "{name}: bots pressed into walls");
        assert!(captures > 20, "{name}: only {captures} captures in two minutes");
    }
}

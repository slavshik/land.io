use super::*;

/// The page's first frame once handed the engine a step of minus several
/// seconds (its clock started before the timer's), and on a slow phone the
/// tick never came back: the simulation froze for good. A step that is not
/// a finite, non-negative number of seconds must be a no-op step.
#[test]
fn a_negative_or_nan_step_neither_hangs_nor_moves_anyone() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.enable_autoplay();
    for _ in 0..10 {
        engine.add_bot();
    }
    let positions = |e: &GameEngine| -> Vec<(f32, f32)> {
        e.player_entities
            .iter()
            .map(|&p| {
                let t = e.world.get::<&Transform>(p).unwrap();
                (t.x, t.y)
            })
            .collect()
    };
    let before = positions(&engine);
    for dt in [-5.16, -0.016, f32::NAN, f32::NEG_INFINITY, f32::INFINITY] {
        engine.tick(dt);
    }
    assert_eq!(positions(&engine), before, "a bad step must not move anyone");

    // And the game carries on normally afterwards.
    for _ in 0..30 {
        engine.tick(0.05);
    }
    assert_ne!(positions(&engine), before, "the game must go on after a bad step");
}

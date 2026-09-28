use super::*;

const ZONE_SHARE: usize = 7;
const CAPTURE_SHARE: usize = 8;

fn human(engine: &GameEngine, field: usize) -> f32 {
    engine.render_buf.players[field]
}

/// Drive the human out of its spawn circle and around back into it, a
/// square loop that closes on its own zone.
fn drive_a_loop(engine: &mut GameEngine) -> Option<(f32, f32, f32)> {
    let legs = [0.0, std::f32::consts::FRAC_PI_2, std::f32::consts::PI, -std::f32::consts::FRAC_PI_2];
    engine.tick(1.0 / 60.0);
    let mut before = human(engine, ZONE_SHARE);
    for t in 0..600 {
        let leg = (t / 60).min(legs.len() - 1);
        engine.set_target_angle(legs[leg]);
        engine.tick(1.0 / 60.0);
        let gain = human(engine, CAPTURE_SHARE);
        if gain > 0.0 {
            return Some((before, gain, human(engine, ZONE_SHARE)));
        }
        before = human(engine, ZONE_SHARE);
    }
    None
}

#[test]
fn a_capture_reports_its_gain_for_one_tick_and_the_new_share() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (before, gain, after) = drive_a_loop(&mut engine).expect("the loop never captured");

    assert!(after > before, "a capture must grow the share: {before} -> {after}");
    assert!(
        (after - before - gain).abs() < 1e-4,
        "the reported gain must be what the share grew by: {before} + {gain} != {after}"
    );

    let zone_area = engine.world.get::<&Zone>(engine.player_entities[0]).unwrap().area;
    assert!((after - zone_area / engine.field_area()).abs() < 1e-6);

    engine.tick(1.0 / 60.0);
    assert_eq!(human(&engine, CAPTURE_SHARE), 0.0, "the gain is a one-tick signal");
}

#[test]
fn a_dead_player_holds_no_share() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.tick(1.0 / 60.0);
    assert!(human(&engine, ZONE_SHARE) > 0.0);
    let h = engine.player_entities[0];
    engine.kill_entity(h, 0);
    engine.tick(1.0 / 60.0);
    assert_eq!(human(&engine, ZONE_SHARE), 0.0);
}

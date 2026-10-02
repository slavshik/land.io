use super::*;

/// Drive the main player out of its spawn circle and back, a square loop,
/// until a tick reports a capture. Returns the level state before and on it.
fn loop_until_capture(engine: &mut GameEngine) -> (LevelState, LevelState) {
    let legs = [0.0, std::f32::consts::FRAC_PI_2, std::f32::consts::PI, -std::f32::consts::FRAC_PI_2];
    let mut before = engine.level_state();
    for t in 0..600 {
        engine.set_target_angle(legs[(t / 60).min(legs.len() - 1)]);
        engine.tick(1.0 / 60.0);
        // Player data's capture-share slot: non-zero on the capture tick only.
        if engine.render_buf.players[8] > 0.0 {
            return (before, engine.level_state());
        }
        before = engine.level_state();
    }
    panic!("the loop never captured");
}

fn start_share(engine: &mut GameEngine) -> f32 {
    engine.tick(1.0 / 60.0);
    let main = engine.player_entities[0];
    engine.world.get::<&Zone>(main).unwrap().area / engine.field_area()
}

#[test]
fn a_level_is_won_on_the_tick_its_target_is_crossed() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.tick(1.0 / 60.0);
    engine.configure_level(1e-4, None);
    let (before, on) = loop_until_capture(&mut engine);
    assert_eq!(before, LevelState::Playing);
    assert_eq!(on, LevelState::Won);
}

#[test]
fn endless_play_never_ends() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let _ = start_share(&mut engine);
    loop_until_capture(&mut engine);
    let main = engine.player_entities[0];
    engine.kill_entity(main, 0);
    engine.tick(1.0 / 60.0);
    assert_eq!(engine.level_state(), LevelState::Playing);
}

#[test]
fn a_level_fails_when_the_main_player_dies_and_stays_failed() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.configure_level(0.9, None);
    engine.tick(1.0 / 60.0);
    assert_eq!(engine.level_state(), LevelState::Playing);
    let main = engine.player_entities[0];
    engine.kill_entity(main, 0);
    engine.tick(1.0 / 60.0);
    assert_eq!(engine.level_state(), LevelState::Failed);
    engine.respawn();
    engine.tick(1.0 / 60.0);
    assert_eq!(engine.level_state(), LevelState::Failed, "a failed level stays failed");
}

/// The starting circle is given, not won: a target the size of it is not
/// met until something is captured.
#[test]
fn the_starting_circle_does_not_count_towards_the_target() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let share = start_share(&mut engine);
    engine.configure_level(share * 0.5, None);
    for _ in 0..5 {
        engine.tick(1.0 / 60.0);
    }
    assert_eq!(engine.level_state(), LevelState::Playing);
}

#[test]
fn a_won_level_stays_won_and_configuring_starts_over() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.tick(1.0 / 60.0);
    engine.configure_level(1e-4, None);
    loop_until_capture(&mut engine);
    let main = engine.player_entities[0];
    engine.kill_entity(main, 0);
    engine.tick(1.0 / 60.0);
    assert_eq!(engine.level_state(), LevelState::Won, "dying after the win changes nothing");

    engine.configure_level(0.9, None);
    assert_eq!(engine.level_state(), LevelState::Playing);
}

#[test]
fn a_target_that_is_not_a_number_means_endless_play() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.configure_level(f32::NAN, None);
    let main = engine.player_entities[0];
    engine.kill_entity(main, 0);
    engine.tick(1.0 / 60.0);
    assert_eq!(engine.level_state(), LevelState::Playing, "NaN means endless");
}

/// Kill every bot, then wait out their respawn delays; returns how many came
/// back.
fn bots_back_after_a_wipe(engine: &mut GameEngine) -> usize {
    for idx in 1..engine.player_entities.len() {
        let bot = engine.player_entities[idx];
        engine.kill_entity(bot, idx);
    }
    for _ in 0..600 {
        engine.tick(1.0 / 60.0);
    }
    engine.player_entities[1..]
        .iter()
        .filter(|&&b| engine.world.get::<&PlayerState>(b).is_ok_and(|s| s.alive))
        .count()
}

#[test]
fn bots_respawn_only_from_the_levels_shared_pool() {
    for (pool, back) in [(Some(0), 0), (Some(2), 2), (None, 3)] {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..3 {
            engine.add_bot();
        }
        engine.configure_level(0.9, pool);
        engine.tick(1.0 / 60.0);
        assert_eq!(bots_back_after_a_wipe(&mut engine), back, "pool {pool:?}");
        assert_eq!(engine.bot_respawns_left(), pool.map(|n| n.saturating_sub(3)), "pool {pool:?}");
    }
}

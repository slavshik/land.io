use super::*;

fn position(engine: &GameEngine) -> (f32, f32) {
    let t = engine
        .world
        .get::<&Transform>(engine.player_entities[0])
        .unwrap();
    (t.x, t.y)
}

#[test]
fn autoplay_keeps_main_player_identity_and_ignores_manual_steering() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let mut control = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let entity = engine.player_entities[0];
    let start = position(&engine);
    let initial_area = engine.world.get::<&Zone>(entity).unwrap().area;
    engine.enable_autoplay();
    control.enable_autoplay();
    assert_eq!(engine.player_entities[0], entity);
    assert_eq!(engine.player_count(), 1);
    assert_eq!(engine.world.get::<&PlayerState>(entity).unwrap().id, 1);
    assert!(engine.world.get::<&HumanPlayer>(entity).is_err());
    assert_eq!(
        engine.world.get::<&Zone>(entity).unwrap().area,
        initial_area
    );

    for tick in 0..600 {
        engine.set_target_angle(tick as f32);
        // Enabling again must not restart the AI's random sequence or plan.
        engine.enable_autoplay();
        engine.tick(1.0 / 60.0);
        control.tick(1.0 / 60.0);
        assert_eq!(position(&engine), position(&control));
    }
    assert_ne!(position(&engine), start);
    assert!(engine.world.get::<&Zone>(entity).unwrap().area > initial_area);
}

#[test]
fn autoplay_respawns_through_the_bot_timer_and_resumes_moving() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.enable_autoplay();
    let entity = engine.player_entities[0];
    for _ in 0..90 {
        engine.tick(1.0 / 60.0);
    }
    let sequence = engine.world.get::<&BotAI>(entity).unwrap().loop_seq;
    engine.kill_entity(entity, 0);
    let death_position = position(&engine);
    for _ in 0..60 {
        // A stale UI request must not bypass the 1.5–2.5 second bot delay.
        engine.respawn();
        engine.tick(1.0 / 60.0);
        assert!(!engine.world.get::<&PlayerState>(entity).unwrap().alive);
    }
    assert_eq!(position(&engine), death_position);
    for _ in 0..120 {
        engine.tick(1.0 / 60.0);
    }
    assert!(engine.world.get::<&PlayerState>(entity).unwrap().alive);
    let respawn_position = position(&engine);
    for _ in 0..120 {
        engine.tick(1.0 / 60.0);
    }
    assert_ne!(position(&engine), respawn_position);
    assert!(engine.world.get::<&BotAI>(entity).unwrap().loop_seq > sequence);
    assert_eq!(engine.world.get::<&PlayerState>(entity).unwrap().id, 1);
}

#[test]
fn changing_the_field_preserves_autoplay() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.enable_autoplay();
    assert!(engine.set_field_circle(64));
    let start = position(&engine);
    for _ in 0..60 {
        engine.tick(1.0 / 60.0);
    }
    assert_ne!(position(&engine), start);
    let player = &engine.snapshot().players[0];
    assert!(!player.is_human);
    assert!(player.bot_ai.is_some());
}

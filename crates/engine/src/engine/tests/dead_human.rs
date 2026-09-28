use super::*;

/// The worker used to skip `tick()` entirely while the human was dead, so
/// every bot froze for the respawn delay. That gate is gone; this pins the
/// two things that make it safe to drop: ticking with a dead human does not
/// bring it back or move it, and the bots carry on.
#[test]
fn bots_keep_playing_while_the_human_is_dead() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..5 {
        engine.add_bot();
    }
    for _ in 0..60 {
        engine.tick(0.016);
    }

    let human = engine.player_entities[0];
    engine.kill_entity(human, 0);
    let human_pos = {
        let t = engine.world.get::<&Transform>(human).unwrap();
        (t.x, t.y)
    };
    let bot_pos = |e: &GameEngine| -> Vec<(f32, f32)> {
        e.player_entities[1..]
            .iter()
            .map(|&b| {
                let t = e.world.get::<&Transform>(b).unwrap();
                (t.x, t.y)
            })
            .collect()
    };
    let before = bot_pos(&engine);

    // One second: the human's respawn delay.
    for _ in 0..60 {
        engine.tick(0.016);
    }

    let after = bot_pos(&engine);
    let moved = before.iter().zip(&after).filter(|(a, b)| a != b).count();
    assert!(moved > 0, "no bot moved while the human was dead");

    let state = engine.world.get::<&PlayerState>(human).unwrap();
    assert!(!state.alive, "ticking must not revive the human");
    let zone = engine.world.get::<&Zone>(human).unwrap();
    assert!(zone.points.is_empty(), "a dead human must not regain a zone");
    let t = engine.world.get::<&Transform>(human).unwrap();
    assert_eq!((t.x, t.y), human_pos, "a dead human must not move");
}

/// The lobby parks the human with `leave` while the bots play on, and
/// Play brings it in with `respawn`.
#[test]
fn leave_parks_the_human_until_respawn() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.add_bot();
    engine.leave();

    let human = engine.player_entities[0];
    assert!(!engine.world.get::<&PlayerState>(human).unwrap().alive);
    assert!(engine.world.get::<&Zone>(human).unwrap().points.is_empty());
    assert_eq!(engine.render_buf.players[3], 0.0, "render buffer must say dead");
    for _ in 0..60 {
        engine.tick(0.016);
    }
    assert!(!engine.world.get::<&PlayerState>(human).unwrap().alive);

    engine.respawn();
    assert!(engine.world.get::<&PlayerState>(human).unwrap().alive);
    assert!(engine.world.get::<&Zone>(human).unwrap().points.len() >= 3);
}

/// A crossing's killer is remembered through death; a self-crossing is 0.
#[test]
fn killed_by_names_the_killer() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.add_bot();
    let human = engine.player_entities[0];
    engine.world.get::<&mut PlayerState>(human).unwrap().dying_killer = 2;
    engine.kill_entity(human, 0);
    assert_eq!(engine.human_killed_by(), 2);

    engine.respawn();
    engine.kill_entity(human, 0);
    assert_eq!(engine.human_killed_by(), 0);
}

/// Autoplay's main player is a bot; `leave` must not strand it.
#[test]
fn leave_ignores_autoplay() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.enable_autoplay();
    engine.leave();
    let human = engine.player_entities[0];
    assert!(engine.world.get::<&PlayerState>(human).unwrap().alive);
}

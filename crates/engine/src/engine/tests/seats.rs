use super::*;

/// The fixed step the game server runs at (`crates/server`).
const SERVER_DT: f32 = 1.0 / 20.0;

fn position(e: &GameEngine, id: u8) -> (f32, f32) {
    let idx = e.player_index_by_id(id).unwrap();
    let t = e.world.get::<&Transform>(e.player_entities[idx]).unwrap();
    (t.x, t.y)
}

/// A multiplayer room seats several humans; each answers only to its own
/// steering, and none of them is taken over by the bot AI.
#[test]
fn each_seat_is_steered_on_its_own() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let a = engine.add_human();
    let b = engine.add_human();
    assert_eq!((a, b), (2, 3));

    let (ax, ay) = position(&engine, a);
    let (bx, by) = position(&engine, b);
    engine.set_target_angle_for(a, 0.0);
    engine.set_target_angle_for(b, std::f32::consts::FRAC_PI_2);
    for _ in 0..5 {
        engine.tick(SERVER_DT);
    }
    let (ax2, ay2) = position(&engine, a);
    let (bx2, by2) = position(&engine, b);
    assert!(ax2 > ax + 1.0 && (ay2 - ay).abs() < 0.1, "a went right");
    assert!(by2 > by + 1.0 && (bx2 - bx).abs() < 0.1, "b went up");

    // The first player never moved: nobody steered it.
    let idx0 = engine.player_entities[0];
    assert!(!engine.world.get::<&Steering>(idx0).unwrap().moving);
}

/// A seat left by one player is the next one handed out, so ids stay small
/// (they are grid owners and `u8` on the wire).
#[test]
fn a_freed_id_is_reused() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let a = engine.add_bot();
    let b = engine.add_human();
    engine.remove_player(a);
    assert_eq!(engine.add_human(), a);
    assert_eq!(engine.add_bot(), b + 1);
}

/// A seat respawns only when asked, like the single-player human, and steering
/// arriving off the wire as NaN is ignored.
#[test]
fn a_seat_respawns_on_request_and_ignores_bad_input() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let a = engine.add_human();
    let idx = engine.player_index_by_id(a).unwrap();
    let entity = engine.player_entities[idx];
    engine.kill_entity(entity, idx);
    for _ in 0..100 {
        engine.tick(SERVER_DT);
    }
    assert!(!engine.player_alive(a), "a seat does not come back by itself");
    assert!(engine.respawn_player(a));
    assert!(engine.player_alive(a));

    let before = position(&engine, a);
    engine.set_target_angle_for(a, f32::NAN);
    engine.tick(SERVER_DT);
    assert_eq!(position(&engine, a), before, "a NaN heading starts nothing");
    assert!(!engine.respawn_player(200), "no such player");
}

/// The server's room and a replay of its input log must agree to the bit:
/// same start, same inputs, same fixed step, same game.
#[test]
fn a_fixed_step_game_replays_exactly() {
    let run = || {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.set_field_circle(64);
        let seats = [engine.add_human(), engine.add_human()];
        for _ in 0..6 {
            engine.add_bot();
        }
        for t in 0..600u32 {
            for (k, &id) in seats.iter().enumerate() {
                if t % 15 == 0 {
                    let angle = ((t / 15 + k as u32 * 7) % 12) as f32 * 0.5;
                    engine.set_target_angle_for(id, angle);
                }
                if t % 100 == 50 && !engine.player_alive(id) {
                    engine.respawn_player(id);
                }
            }
            engine.tick(SERVER_DT);
        }
        serde_json::to_string(&engine.snapshot()).unwrap()
    };
    assert_eq!(run(), run());
}

/// Render buffers are indexed by slot. When a player leaves, the one after it
/// moves into its slot and must not inherit the leaver's zone outline.
#[test]
fn a_leaver_s_zone_is_not_left_on_the_next_slot() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let a = engine.add_human();
    let b = engine.add_human();
    engine.tick(SERVER_DT);
    for idx in 0..engine.player_entities.len() {
        engine.consume_zone_dirty(idx);
    }
    engine.remove_player(a);
    engine.tick(SERVER_DT);
    let idx = engine.player_index_by_id(b).unwrap();
    let zone = engine.world.get::<&Zone>(engine.player_entities[idx]).unwrap();
    let flat: Vec<f32> = zone.points.iter().flat_map(|p| [p[0], p[1]]).collect();
    assert_eq!(engine.render_buf.zone_data(idx), flat.as_slice());
}

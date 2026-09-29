use super::*;

/// Drain whatever flags the opening ticks raise, so what is left is the
/// rotation and nothing else.
fn settle(engine: &mut GameEngine, players: usize) {
    for _ in 0..(players * 3) {
        engine.tick(0.016);
        for i in 0..players {
            engine.consume_zone_dirty(i);
        }
    }
}

#[test]
fn a_still_players_zone_is_re_offered_within_one_rotation() {
    // The human stands still unless steered, so nothing in the simulation
    // marks its zone changed — which is exactly the state in which a lost
    // update used to be permanent.
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..3 {
        engine.add_bot();
    }
    let players = engine.player_entities.len();
    settle(&mut engine, players);

    let mut offered = false;
    for _ in 0..players {
        engine.tick(0.016);
        if engine.consume_zone_dirty(0) {
            offered = true;
        }
    }
    assert!(
        offered,
        "a zone that never changes must still be re-offered once per rotation"
    );
}

#[test]
fn every_player_is_re_offered_within_one_rotation() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..5 {
        engine.add_bot();
    }
    let players = engine.player_entities.len();
    settle(&mut engine, players);

    let mut offered = vec![false; players];
    for _ in 0..players {
        engine.tick(0.016);
        for (i, seen) in offered.iter_mut().enumerate() {
            if engine.consume_zone_dirty(i) {
                *seen = true;
            }
        }
    }
    let missed: Vec<usize> = offered
        .iter()
        .enumerate()
        .filter(|(_, &seen)| !seen)
        .map(|(i, _)| i)
        .collect();
    assert!(missed.is_empty(), "players never re-offered: {missed:?}");
}

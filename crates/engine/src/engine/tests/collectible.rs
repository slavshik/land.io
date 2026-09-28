use super::*;
use crate::collectible::{Kind, COLLECT_EVENT_STRIDE, PICKUP_DELAY};

const DT: f32 = 1.0 / 60.0;

/// A bot with its AI taken away, steered by the test.
fn puppet(engine: &mut GameEngine) -> (Entity, usize) {
    engine.add_bot();
    let idx = engine.player_entities.len() - 1;
    let e = engine.player_entities[idx];
    engine.world.remove_one::<BotPlayer>(e).unwrap();
    engine.world.remove_one::<BotAI>(e).unwrap();
    (e, idx)
}

fn place(engine: &mut GameEngine, e: Entity, x: f32, y: f32, angle: f32, moving: bool) {
    {
        let mut t = engine.world.get::<&mut Transform>(e).unwrap();
        *t = Transform::new(x, y);
        t.angle = angle;
    }
    let mut s = engine.world.get::<&mut Steering>(e).unwrap();
    s.target_angle = angle;
    s.moving = moving;
}

fn state(engine: &GameEngine, e: Entity) -> PlayerState {
    (*engine.world.get::<&PlayerState>(e).unwrap()).clone()
}

fn count(engine: &GameEngine, kind: Kind) -> usize {
    engine.collectibles.items.iter().filter(|c| c.kind == kind).count()
}

/// The centres of the grid cells `id` owns.
fn owned_cells(engine: &GameEngine, id: u8) -> Vec<(f32, f32)> {
    let n = engine.grid.size;
    (0..engine.grid.cells.len())
        .filter(|&i| engine.grid.cells[i] == id)
        .map(|i| engine.grid.cell_to_world(i as u32 % n, i as u32 / n))
        .collect()
}

#[test]
fn a_death_drops_one_skull_where_the_player_fell_and_no_coins_unkilled() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (e, idx) = puppet(&mut engine);
    place(&mut engine, e, 10.0, -20.0, 0.0, true);
    engine.kill_entity(e, idx);
    assert_eq!(engine.collectibles.items.len(), 1, "a crash into your own trail leaves no coins");
    let s = &engine.collectibles.items[0];
    assert_eq!((s.kind, s.x, s.y), (Kind::Skull, 10.0, -20.0));

    engine.kill_entity(e, idx);
    assert_eq!(engine.collectibles.items.len(), 1, "the dead do not die twice");
}

#[test]
fn a_kill_spills_coins_over_some_of_the_victims_cells() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (killer, _) = puppet(&mut engine);
    let (victim, idx) = puppet(&mut engine);
    let victim_id = state(&engine, victim).id;
    let cells = owned_cells(&engine, victim_id);
    assert!(cells.len() > 10, "a starting zone covers some cells");

    engine.world.get::<&mut PlayerState>(victim).unwrap().dying_killer = state(&engine, killer).id;
    engine.kill_entity(victim, idx);

    let coins = count(&engine, Kind::Coin);
    assert_eq!(count(&engine, Kind::Skull), 1);
    assert!(coins >= 1 && coins * 2 <= cells.len(), "{coins} coins for {} cells", cells.len());
    let half = DEFAULT_CELL_SIZE * 0.4 + 1e-4;
    for c in engine.collectibles.items.iter().filter(|c| c.kind == Kind::Coin) {
        let on_ground = cells.iter().any(|&(x, y)| (c.x - x).abs() <= half && (c.y - y).abs() <= half);
        assert!(on_ground, "a coin off the victim's ground at {}, {}", c.x, c.y);
    }
}

#[test]
fn leaving_for_the_lobby_drops_nothing() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.leave();
    assert!(engine.collectibles.items.is_empty());
}

#[test]
fn driving_over_a_skull_scores_it_and_sends_the_new_set_once() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (e, idx) = puppet(&mut engine);
    place(&mut engine, e, 0.0, 30.0, 0.0, true);
    // Far enough that the puppet arrives after the pickup delay.
    engine.collectibles.spawn(Kind::Skull, 10.0, 30.0);
    engine.tick(DT);
    assert!(std::mem::take(&mut engine.collectibles_dirty), "the new skull is sent");
    engine.tick(DT);
    assert!(!engine.collectibles_dirty, "and not again while nothing changes");

    let mut events = 0;
    for _ in 0..120 {
        engine.tick(DT);
        events += engine.render_buf.collect_events.len();
    }
    let id = state(&engine, e).id;
    assert_eq!(state(&engine, e).score, Kind::Skull.value());
    assert!(engine.collectibles.items.is_empty());
    assert!(engine.render_buf.collectibles.is_empty(), "the taken skull is gone from the buffer");
    assert_eq!(events, COLLECT_EVENT_STRIDE, "one event, on one tick");
    assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 9], Kind::Skull.value() as f32);
    assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 10], 1.0, "one skull");
    assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 11], 0.0, "no coins");
    assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 4], f32::from(id));
}

#[test]
fn dying_clears_the_score_and_the_dead_collect_nothing() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (e, idx) = puppet(&mut engine);
    place(&mut engine, e, 0.0, 30.0, 0.0, false);
    engine.world.get::<&mut PlayerState>(e).unwrap().score = 40;
    engine.kill_entity(e, idx);
    assert_eq!(state(&engine, e).score, 0);

    engine.collectibles.clear();
    engine.collectibles.spawn(Kind::Skull, 0.0, 30.0);
    for _ in 0..((PICKUP_DELAY / DT) as usize + 5) {
        engine.tick(DT);
    }
    assert_eq!(engine.collectibles.items.len(), 1, "a corpse picks nothing up");
}

#[test]
fn closing_a_loop_takes_everything_it_encloses() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let human = engine.player_entities[0];
    let (x0, y0) = {
        let t = engine.world.get::<&Transform>(human).unwrap();
        (t.x, t.y)
    };
    // The loop below runs 8 right, 8 up, 8 left and back down into the
    // spawn circle (radius 6): (5.5, 5) lies inside it and outside home.
    engine.collectibles.spawn(Kind::Coin, x0 + 5.5, y0 + 5.0);
    engine.collectibles.spawn(Kind::Coin, x0 + 4.0, y0 + 6.5);
    engine.collectibles.drop_skull(x0 + 6.5, y0 + 3.5);
    engine.collectibles.spawn(Kind::Coin, x0 - 12.0, y0);
    engine.collectibles.spawn(Kind::Coin, x0 + 1.5, y0 + 2.0);

    let legs = [0.0, std::f32::consts::FRAC_PI_2, std::f32::consts::PI, -std::f32::consts::FRAC_PI_2];
    let mut taken = Vec::new();
    for t in 0..600 {
        engine.set_target_angle(legs[(t / 60).min(3)]);
        engine.tick(DT);
        taken.extend(engine.collectibles.collected.iter().map(|e| (e.player, e.kind)));
        if engine.render_buf.players[8] > 0.0 {
            break;
        }
    }
    let id = state(&engine, human).id;
    assert_eq!(taken.len(), 3, "two coins and a skull were enclosed: {taken:?}");
    assert!(taken.iter().all(|&(p, _)| p == id));
    let s = state(&engine, human);
    assert_eq!(s.collected, [1, 2]);
    assert_eq!(s.score, Kind::Skull.value() + 2 * Kind::Coin.value());
    assert_eq!(engine.collectibles.items.len(), 2, "the one far off and the one at home stay");
}

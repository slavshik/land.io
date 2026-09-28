use super::*;
use crate::collectible::{Kind, PICKUP_DELAY};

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

/// A skull lying still at `(x, y)`, ready to collect.
fn resting_skull(engine: &mut GameEngine, x: f32, y: f32) {
    engine.collectibles.spawn(Kind::Skull, [x, y], [0.0, 0.0], 0.0, 0.0);
    if let Some(s) = engine.collectibles.items.last_mut() {
        s.age = PICKUP_DELAY;
    }
}

#[test]
fn a_death_drops_one_skull_where_the_player_fell() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (e, idx) = puppet(&mut engine);
    place(&mut engine, e, 10.0, -20.0, 0.0, true);
    engine.kill_entity(e, idx);
    assert_eq!(engine.collectibles.items.len(), 1);
    let s = &engine.collectibles.items[0];
    assert_eq!((s.kind, s.x, s.y), (Kind::Skull, 10.0, -20.0));

    engine.kill_entity(e, idx);
    assert_eq!(engine.collectibles.items.len(), 1, "the dead do not die twice");
}

#[test]
fn leaving_for_the_lobby_drops_nothing() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.leave();
    assert!(engine.collectibles.items.is_empty());
}

#[test]
fn driving_over_a_resting_skull_scores_it() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let (e, idx) = puppet(&mut engine);
    place(&mut engine, e, 0.0, 30.0, 0.0, true);
    resting_skull(&mut engine, 3.0, 30.0);

    let mut events = 0;
    for _ in 0..30 {
        engine.tick(DT);
        events += engine.render_buf.collect_events.len();
    }
    let id = state(&engine, e).id;
    assert_eq!(state(&engine, e).score, Kind::Skull.value());
    assert!(engine.collectibles.items.is_empty());
    assert_eq!(events, crate::collectible::COLLECT_EVENT_STRIDE, "one event, on one tick");
    assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 9], Kind::Skull.value() as f32);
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
    resting_skull(&mut engine, 0.0, 30.0);
    engine.tick(DT);
    assert_eq!(engine.collectibles.items.len(), 1, "a corpse picks nothing up");
}

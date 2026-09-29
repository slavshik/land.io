use super::*;
use std::f32::consts::PI;

const DT: f32 = 1.0 / 60.0;

/// A bot with its AI taken away, steered by the test.
fn puppet(engine: &mut GameEngine) -> Entity {
    engine.add_bot();
    let e = *engine.player_entities.last().unwrap();
    engine.world.remove_one::<BotPlayer>(e).unwrap();
    engine.world.remove_one::<BotAI>(e).unwrap();
    e
}

fn place(engine: &mut GameEngine, e: Entity, x: f32, y: f32, angle: f32) {
    {
        let mut t = engine.world.get::<&mut Transform>(e).unwrap();
        *t = Transform::new(x, y);
        t.angle = angle;
    }
    let mut s = engine.world.get::<&mut Steering>(e).unwrap();
    s.target_angle = angle;
    s.moving = true;
}

fn state(engine: &GameEngine, e: Entity) -> PlayerState {
    (*engine.world.get::<&PlayerState>(e).unwrap()).clone()
}

/// The victim lays a vertical trail at x≈0; the killer then drives
/// across it from the left.
fn cross_a_trail() -> (GameEngine, Entity, Entity) {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let killer = puppet(&mut engine);
    let victim = puppet(&mut engine);
    place(&mut engine, victim, 0.0, 0.0, PI / 2.0);
    for _ in 0..30 {
        engine.tick(DT);
    }
    place(&mut engine, killer, -3.0, 2.0, 0.0);
    for _ in 0..60 {
        engine.tick(DT);
    }
    (engine, killer, victim)
}

#[test]
fn crossing_a_trail_credits_the_kill_to_whoever_crossed_it() {
    let (engine, killer, victim) = cross_a_trail();
    let v = state(&engine, victim);
    assert!(!v.alive, "the victim should be dead");
    assert_eq!(state(&engine, killer).kills, vec![v.id]);
    assert_eq!(engine.render_buf.kill_data(1), &[v.id][..]);
}

#[test]
fn dying_forgets_your_own_kills() {
    let (mut engine, killer, _) = cross_a_trail();
    let idx = engine.player_entities.iter().position(|&e| e == killer).unwrap();
    engine.kill_entity(killer, idx);
    engine.tick(DT);
    assert!(state(&engine, killer).kills.is_empty());
    assert!(engine.render_buf.kill_data(idx).is_empty());
}

#[test]
fn destroying_a_whole_zone_credits_the_capturer() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let killer = puppet(&mut engine);
    let victim = puppet(&mut engine);
    let [cx, cy] = engine.world.get::<&Zone>(victim).unwrap().head;
    // A trail slicing through the victim's starting circle, closing a
    // capture whose new zone takes the circle's anchor point.
    let r = zone::INITIAL_ZONE_RADIUS + 3.0;
    let trail = [[cx - r, cy + 1.0], [cx + r, cy + 1.0]];
    let won = [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + 1.0], [cx - r, cy + 1.0]];
    let killer_id = state(&engine, killer).id;
    engine.cut_other_zones(killer, killer_id, &trail, &won);
    let v = state(&engine, victim);
    assert!(!v.alive, "the victim's zone should be gone");
    assert_eq!(state(&engine, killer).kills, vec![v.id]);
}

#[test]
fn getting_home_inside_the_grace_period_credits_no_one() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let killer = puppet(&mut engine);
    let victim = puppet(&mut engine);
    let killer_id = state(&engine, killer).id;
    // The victim's trail was just crossed, and it is back in its own zone.
    let [hx, hy] = engine.world.get::<&Zone>(victim).unwrap().head;
    place(&mut engine, victim, hx, hy, 0.0);
    {
        let mut s = engine.world.get::<&mut PlayerState>(victim).unwrap();
        s.outside_zone = true;
        s.dying_timer = DYING_DURATION;
        s.dying_killer = killer_id;
        s.cut_at = Some(4.0);
    }
    for _ in 0..60 {
        engine.tick(DT);
    }
    assert!(state(&engine, victim).alive, "the victim should have escaped");
    assert!(state(&engine, killer).kills.is_empty());
    assert_eq!(state(&engine, victim).cut_at, None, "an escape forgets the cut");
}

#[test]
fn a_long_streak_forgets_its_oldest_kills() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let killer = puppet(&mut engine);
    let killer_id = state(&engine, killer).id;
    for victim in 0..(MAX_KILLS as u8 + 6) {
        engine.credit_kill(killer_id, victim.wrapping_add(10));
    }
    let kills = state(&engine, killer).kills;
    assert_eq!(kills.len(), MAX_KILLS);
    assert_eq!(kills.first(), Some(&16), "the six oldest should be gone");
    assert_eq!(kills.last(), Some(&(MAX_KILLS as u8 + 15)));
}

#[test]
fn crossing_your_own_trail_credits_no_one() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let a = puppet(&mut engine);
    place(&mut engine, a, 0.0, 0.0, PI / 2.0);
    // A tight left-hand spiral closes on its own trail.
    for _ in 0..240 {
        let angle = engine.world.get::<&Transform>(a).unwrap().angle;
        engine.world.get::<&mut Steering>(a).unwrap().target_angle = angle + 1.0;
        engine.tick(DT);
        if !state(&engine, a).alive {
            break;
        }
    }
    assert!(!state(&engine, a).alive, "the spiral never closed on itself");
    for &e in &engine.player_entities {
        assert!(state(&engine, e).kills.is_empty(), "someone was credited");
    }
}

#[test]
fn a_cut_records_where_it_landed_until_the_grace_period_ends() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let killer = puppet(&mut engine);
    let victim = puppet(&mut engine);
    place(&mut engine, victim, 0.0, 0.0, PI / 2.0);
    for _ in 0..30 {
        engine.tick(DT);
    }
    let idx = engine.player_entities.iter().position(|&e| e == victim).unwrap();
    // The killer crosses the victim's trail at x = 0 on its way east.
    place(&mut engine, killer, -3.0, 2.0, 0.0);
    let mut cut = None;
    for _ in 0..30 {
        engine.tick(DT);
        if let Some(arc) = state(&engine, victim).cut_at {
            cut = Some(arc);
            break;
        }
    }
    let arc = cut.expect("the crossing starts the grace period with a cut");
    let trail = (*engine.world.get::<&Trail>(victim).unwrap()).clone();
    let (x, y) = {
        let t = engine.world.get::<&Transform>(victim).unwrap();
        (t.x, t.y)
    };
    assert!(arc > 0.0 && arc < trail.length(x, y) + trail.arc_to(0), "within the trail: {arc}");
    let stride = PLAYER_STRIDE;
    assert_eq!(engine.render_buf.players[idx * stride + 12], arc, "sent to the renderer");

    for _ in 0..30 {
        engine.tick(DT);
    }
    assert!(!state(&engine, victim).alive);
    assert_eq!(state(&engine, victim).cut_at, None, "a death forgets the cut");
    assert_eq!(engine.render_buf.players[idx * stride + 12], -1.0);
}

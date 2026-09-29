use super::*;
use std::f32::consts::PI;

const DT: f32 = 1.0 / 60.0;

/// A player the test steers by hand: a bot with its AI taken away, so
/// `tick_bots` leaves it alone.
fn puppet(engine: &mut GameEngine) -> Entity {
    engine.add_bot();
    let e = *engine.player_entities.last().unwrap();
    engine.world.remove_one::<BotPlayer>(e).unwrap();
    engine.world.remove_one::<BotAI>(e).unwrap();
    e
}

fn place(engine: &mut GameEngine, e: Entity, x: f32, y: f32, angle: f32, speed: f32) {
    {
        let mut t = engine.world.get::<&mut Transform>(e).unwrap();
        *t = Transform::new(x, y);
        t.angle = angle;
    }
    let mut s = engine.world.get::<&mut Steering>(e).unwrap();
    s.target_angle = angle;
    s.speed = speed;
    s.moving = speed > 0.0;
}

fn pos(engine: &GameEngine, e: Entity) -> (f32, f32) {
    let t = engine.world.get::<&Transform>(e).unwrap();
    (t.x, t.y)
}

fn gap(engine: &GameEngine, a: Entity, b: Entity) -> f32 {
    let (ax, ay) = pos(engine, a);
    let (bx, by) = pos(engine, b);
    ((bx - ax).powi(2) + (by - ay).powi(2)).sqrt()
}

/// Two puppets side by side on open ground, 4 units apart on x.
fn pair() -> (GameEngine, Entity, Entity) {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    let a = puppet(&mut engine);
    let b = puppet(&mut engine);
    (engine, a, b)
}

#[test]
fn head_on_bodies_never_overlap() {
    let (mut engine, a, b) = pair();
    place(&mut engine, a, -2.0, 0.0, 0.0, 8.0);
    place(&mut engine, b, 2.0, 0.0, PI, 8.0);
    for _ in 0..120 {
        engine.tick(DT);
        assert!(
            gap(&engine, a, b) >= 2.0 * PLAYER_RADIUS - 1e-3,
            "bodies overlap: gap {}",
            gap(&engine, a, b)
        );
    }
}

/// Dead on is an unstable balance: the float residue in `sin(PI)` grows
/// until the two slide off each other sideways. So they stall, then go
/// round each other — never through.
#[test]
fn head_on_players_stall_then_slide_round_not_through() {
    let (mut engine, a, b) = pair();
    place(&mut engine, a, -2.0, 0.0, 0.0, 8.0);
    place(&mut engine, b, 2.0, 0.0, PI, 8.0);
    let mut stalled_ticks = 0;
    let mut swapped = false;
    for _ in 0..180 {
        let (ax0, _) = pos(&engine, a);
        engine.tick(DT);
        let (ax, ay) = pos(&engine, a);
        let (bx, by) = pos(&engine, b);
        if (ax - ax0).abs() < 0.01 {
            stalled_ticks += 1;
        }
        if !swapped && ax >= bx {
            swapped = true;
            assert!(
                (ay - by).abs() >= 2.0 * PLAYER_RADIUS - 1e-3,
                "crossed with only {} between them in y",
                (ay - by).abs()
            );
        }
    }
    assert!(stalled_ticks > 20, "barely stalled: {stalled_ticks} ticks");
    assert!(swapped, "never got past each other");
}

#[test]
fn a_moving_player_shoves_a_standing_one_at_half_speed() {
    let (mut engine, a, b) = pair();
    place(&mut engine, a, -2.0, 0.0, 0.0, 8.0);
    place(&mut engine, b, 0.0, 0.0, 0.0, 0.0);
    for _ in 0..60 {
        engine.tick(DT);
    }
    for e in [a, b] {
        let s = engine.world.get::<&PlayerState>(e).unwrap();
        assert!(s.alive && !s.is_dying(), "a shove alone must not kill anyone");
    }
    let (bx, by) = pos(&engine, b);
    // One second: 8 units of drive, one of which closes the gap, the rest
    // shared equally between the two.
    assert!(bx > 2.5 && bx < 4.5, "b was shoved to x={bx}");
    assert!(by.abs() < 1e-3, "a straight shove moves b straight: y={by}");
    assert!(gap(&engine, a, b) >= 2.0 * PLAYER_RADIUS - 1e-3);
}

#[test]
fn a_glancing_hit_deflects_both() {
    let (mut engine, a, b) = pair();
    // b crosses a's path from below, a little ahead of a.
    place(&mut engine, a, -3.0, 0.0, 0.0, 8.0);
    place(&mut engine, b, 0.0, -3.3, PI / 2.0, 8.0);
    let mut min_gap = f32::MAX;
    for _ in 0..60 {
        engine.tick(DT);
        min_gap = min_gap.min(gap(&engine, a, b));
    }
    assert!(min_gap >= 2.0 * PLAYER_RADIUS - 1e-3, "overlapped: {min_gap}");
    let (_, ay) = pos(&engine, a);
    let (bx, _) = pos(&engine, b);
    assert!(ay.abs() > 0.05, "a was not deflected: y={ay}");
    assert!(bx.abs() > 0.05, "b was not deflected: x={bx}");
}

#[test]
fn a_player_shoved_back_across_its_own_trail_starts_dying() {
    let (mut engine, pusher, victim) = pair();
    // The victim's zone is far away, so everything here is trail. It drives
    // up, then turns right: a vertical trail at x≈0 with the victim to its
    // right.
    place(&mut engine, victim, 0.0, 0.0, PI / 2.0, 8.0);
    for _ in 0..30 {
        engine.tick(DT);
    }
    engine.world.get::<&mut Steering>(victim).unwrap().target_angle = 0.0;
    for _ in 0..20 {
        engine.tick(DT);
    }
    let (vx, vy) = pos(&engine, victim);
    assert!(vx > 1.0, "the victim should be right of its trail: x={vx}");
    {
        let s = engine.world.get::<&PlayerState>(victim).unwrap();
        assert!(s.alive && !s.is_dying() && s.outside_zone, "set-up went wrong");
    }

    // Now crawl right while a fast player rams it head-on from the right.
    engine.world.get::<&mut Steering>(victim).unwrap().speed = 1.0;
    place(&mut engine, pusher, vx + 1.2, vy, PI, 8.0);
    for _ in 0..60 {
        engine.tick(DT);
        let s = engine.world.get::<&PlayerState>(victim).unwrap();
        if s.is_dying() || !s.alive {
            return;
        }
    }
    panic!("shoved back across its own trail without consequence, now at {:?}", pos(&engine, victim));
}

#[test]
fn a_shove_never_pushes_anyone_out_of_the_field() {
    let (mut engine, a, b) = pair();
    let half = engine.grid.world_extent() * 0.5;
    // b stands against the right wall, a rams it into the wall.
    place(&mut engine, b, half - EDGE_MARGIN, 0.0, 0.0, 0.0);
    place(&mut engine, a, half - 4.0, 0.0, 0.0, 8.0);
    for _ in 0..90 {
        engine.tick(DT);
        for e in [a, b] {
            let (x, y) = pos(&engine, e);
            assert!(engine.field.depth(x, y) >= EDGE_MARGIN - 1e-3, "pushed out: ({x}, {y})");
        }
    }
}

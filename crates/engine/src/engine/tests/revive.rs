use super::*;
use std::f32::consts::FRAC_PI_2;

const DT: f32 = 1.0 / 60.0;

/// A bot with its AI taken away, steered by the test.
fn puppet(engine: &mut GameEngine) -> Entity {
    engine.add_bot();
    let e = *engine.player_entities.last().unwrap();
    engine.world.remove_one::<BotPlayer>(e).unwrap();
    engine.world.remove_one::<BotAI>(e).unwrap();
    e
}

fn state(engine: &GameEngine, e: Entity) -> PlayerState {
    (*engine.world.get::<&PlayerState>(e).unwrap()).clone()
}

fn pos(engine: &GameEngine, e: Entity) -> [f32; 2] {
    let t = engine.world.get::<&Transform>(e).unwrap();
    [t.x, t.y]
}

/// A level whose main player has `revives`. The human heads for the middle
/// of the field: open ground whatever its spawn.
fn level(win_share: f32, revives: u32) -> (GameEngine, f32) {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.tick(DT);
    engine.configure_level(win_share, None);
    engine.set_revives(revives);
    let [x, y] = pos(&engine, engine.player_entities[0]);
    (engine, (-y).atan2(-x))
}

/// Run the human out along `heading` for `secs` and until it has four units
/// of trail out, then drive a fresh puppet across that trail two units
/// behind it, the human still running. Returns the puppet.
fn cut_after(engine: &mut GameEngine, heading: f32, secs: f32) -> Entity {
    let human = engine.player_entities[0];
    let out = |engine: &GameEngine| {
        let [x, y] = pos(engine, human);
        let trail = engine.world.get::<&Trail>(human).unwrap();
        trail.points.first().map_or(0.0, |&(tx, ty)| (x - tx).hypot(y - ty))
    };
    let mut t = 0.0;
    while t < secs || out(engine) < 4.0 {
        assert!(t < 5.0, "the human never got a trail out");
        engine.set_target_angle(heading);
        engine.tick(DT);
        t += DT;
    }
    let [x, y] = pos(engine, human);
    let (c, s) = (heading.cos(), heading.sin());
    let cut = [x - c * 2.0, y - s * 2.0];
    let across = heading + FRAC_PI_2;
    let killer = puppet(engine);
    {
        let mut t = engine.world.get::<&mut Transform>(killer).unwrap();
        *t = Transform::new(cut[0] - across.cos() * 2.0, cut[1] - across.sin() * 2.0);
        t.angle = across;
    }
    {
        let mut st = engine.world.get::<&mut Steering>(killer).unwrap();
        st.target_angle = across;
        st.moving = true;
    }
    for _ in 0..40 {
        engine.set_target_angle(heading);
        engine.tick(DT);
    }
    engine.world.get::<&mut Steering>(killer).unwrap().moving = false;
    killer
}

#[test]
fn a_cut_with_a_revive_left_downs_the_human_and_holds_it() {
    let (mut engine, heading) = level(0.9, 1);
    cut_after(&mut engine, heading, 1.0);
    let human = engine.player_entities[0];
    assert!(engine.human_downed());
    assert_eq!(engine.level_state(), LevelState::Down);
    let (at, area) = (pos(&engine, human), engine.world.get::<&Zone>(human).unwrap().area);
    assert!(area > 0.0);

    // Ticks still in flight change nothing: no step, no land lost, no death.
    for _ in 0..30 {
        engine.set_target_angle(heading + 1.0);
        engine.tick(DT);
    }
    assert_eq!(pos(&engine, human), at, "a downed human must not move");
    assert_eq!(engine.world.get::<&Zone>(human).unwrap().area, area);
    assert!(state(&engine, human).alive);
    assert_eq!(engine.level_state(), LevelState::Down);
}

#[test]
fn a_revive_returns_the_human_to_its_land_without_the_trail() {
    let (mut engine, heading) = level(0.9, 1);
    cut_after(&mut engine, heading, 1.0);
    assert!(engine.revive_human());
    let human = engine.player_entities[0];
    let s = state(&engine, human);
    assert!(s.alive && !s.downed && !s.outside_zone);
    assert_eq!(s.shield, REVIVE_SHIELD);
    assert!(engine.world.get::<&Trail>(human).unwrap().points.is_empty());
    let [x, y] = pos(&engine, human);
    assert!(engine.world.get::<&Zone>(human).unwrap().contains_point(x, y), "revived outside its land");
    assert_eq!(engine.level_state(), LevelState::Playing);
    assert!(!engine.revive_human(), "only a downed human revives");

    engine.tick(DT);
    assert_eq!(engine.level_state(), LevelState::Playing);
}

#[test]
fn the_shield_turns_one_cut_and_the_next_one_kills() {
    let (mut engine, heading) = level(0.9, 1);
    cut_after(&mut engine, heading, 1.0);
    assert!(engine.revive_human());
    let human = engine.player_entities[0];

    // Cut inside the shield's two seconds: shrugged off.
    cut_after(&mut engine, heading, 0.8);
    let s = state(&engine, human);
    assert!(s.alive && !s.downed && !s.is_dying(), "a shielded trail was cut");

    // Once it is gone, with no revive left, a cut is a death.
    for _ in 0..(REVIVE_SHIELD / DT) as usize {
        if state(&engine, human).shield <= 0.0 {
            break;
        }
        engine.set_target_angle(heading);
        engine.tick(DT);
    }
    assert_eq!(state(&engine, human).shield, 0.0);
    assert!(state(&engine, human).alive);
    cut_after(&mut engine, heading, 0.0);
    assert!(!state(&engine, human).alive, "the cut after the shield should kill");
    assert_eq!(engine.level_state(), LevelState::Failed);
}

#[test]
fn finishing_a_downed_human_is_the_death_it_was() {
    let (mut engine, heading) = level(0.9, 1);
    let killer = cut_after(&mut engine, heading, 1.0);
    let human = engine.player_entities[0];
    let (hid, kid) = (state(&engine, human).id, state(&engine, killer).id);
    assert!(state(&engine, killer).kills.is_empty(), "no credit while downed");

    assert!(engine.finish_human_death());
    let s = state(&engine, human);
    assert!(!s.alive && !s.downed);
    assert_eq!(s.killed_by, kid);
    assert_eq!(state(&engine, killer).kills, vec![hid]);
    assert_eq!(engine.level_state(), LevelState::Failed);
    assert!(engine.world.get::<&Zone>(human).unwrap().points.is_empty());
    assert!(!engine.finish_human_death());
}

#[test]
fn never_downed_without_a_revive_or_outside_a_level() {
    for (win_share, revives) in [(0.9, 0), (0.0, 1)] {
        let (mut engine, heading) = level(win_share, revives);
        cut_after(&mut engine, heading, 1.0);
        let human = engine.player_entities[0];
        assert!(!engine.human_downed());
        assert!(!state(&engine, human).alive, "{win_share}/{revives}: should die outright");
    }
}

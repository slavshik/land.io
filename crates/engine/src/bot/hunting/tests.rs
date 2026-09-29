use super::*;
use crate::bot::BotAI;
use crate::components::Steering;
use crate::engine::GameEngine;
use crate::territory::zone::Zone;
use std::f32::consts::FRAC_PI_2;

const HOME: [[f32; 2]; 4] = [[-10.0, -10.0], [10.0, -10.0], [10.0, 10.0], [-10.0, 10.0]];

fn fixture(live: bool) -> (GameEngine, Entity, Entity) {
    let mut engine = GameEngine::new(30, 5.0);
    let victim = engine.player_entities[0];
    let id = engine.add_bot();
    let hunter = engine.player_entities[1];
    *engine.world.get::<&mut Transform>(hunter).unwrap() = Transform::new(0.0, 0.0);
    *engine.world.get::<&mut Transform>(victim).unwrap() = Transform::new(4.0, 8.0);
    engine
        .world
        .get::<&mut PlayerState>(victim)
        .unwrap()
        .outside_zone = true;
    {
        let mut home = engine.world.get::<&mut Zone>(hunter).unwrap();
        home.points = HOME.to_vec();
        home.head = [0.0, 0.0];
        home.area = 400.0;
        engine.grid.clear_owner(id);
        home.update_grid_cells(&mut engine.grid);
    }
    {
        let mut trail = engine.world.get::<&mut Trail>(victim).unwrap();
        trail.start(4.0, -8.0);
        if !live {
            trail.add_point(4.0, 8.0);
            engine
                .grid
                .register_trail_segment(1, 0, (4.0, -8.0), (4.0, 8.0));
        }
    }
    (engine, hunter, victim)
}

fn steer(hunt: &mut Hunting, engine: &GameEngine, hunter: Entity, angle: f32) -> Option<f32> {
    hunt.steer(
        HuntView {
            origin: [0.0, 0.0],
            angle,
            field: &engine.field,
            trail_boxes: None,
        },
        &engine.world,
        hunter,
        &engine.player_entities,
    )
}

#[test]
fn hunts_cross_committed_and_live_trails_and_credit_the_kill() {
    for live in [false, true] {
        let (mut engine, hunter, victim) = fixture(live);
        let mut saw_hunt = false;
        for _ in 0..70 {
            engine.tick(1.0 / 60.0);
            saw_hunt |= engine.world.get::<&BotAI>(hunter).unwrap().is_hunting();
            assert!(engine.world.get::<&PlayerState>(hunter).unwrap().alive);
            assert!(
                !engine
                    .world
                    .get::<&PlayerState>(hunter)
                    .unwrap()
                    .outside_zone
            );
        }
        assert!(saw_hunt);
        assert!(
            !engine.world.get::<&PlayerState>(victim).unwrap().alive,
            "live={live}"
        );
        assert_eq!(
            engine.world.get::<&PlayerState>(hunter).unwrap().kills,
            vec![1]
        );
        assert!(!engine.world.get::<&BotAI>(hunter).unwrap().is_hunting());
    }
}

#[test]
fn moving_bots_turn_into_side_targets_and_resume_expansion() {
    for angle in [-FRAC_PI_2, FRAC_PI_2] {
        let (mut engine, hunter, victim) = fixture(false);
        engine.world.get::<&mut Transform>(hunter).unwrap().angle = angle;
        engine.world.get::<&mut Steering>(hunter).unwrap().moving = true;
        let mut saw_hunt = false;
        let mut resumed_expansion = false;
        for _ in 0..300 {
            engine.tick(1.0 / 60.0);
            saw_hunt |= engine.world.get::<&BotAI>(hunter).unwrap().is_hunting();
            resumed_expansion |= engine
                .world
                .get::<&PlayerState>(hunter)
                .unwrap()
                .outside_zone;
            assert!(engine.world.get::<&PlayerState>(hunter).unwrap().alive);
        }
        assert!(saw_hunt && resumed_expansion);
        assert!(!engine.world.get::<&PlayerState>(victim).unwrap().alive);
        assert_eq!(
            engine.world.get::<&PlayerState>(hunter).unwrap().kills,
            vec![1]
        );
    }
}

#[test]
fn rays_require_an_actual_xy_trail_intersection() {
    let attack = |a, b| attack_point([0.0, 0.0], [1.0, 0.0], 5.0, a, b);
    assert!(
        attack([2.0, 0.4], [4.0, 0.4]).is_none(),
        "nearby parallel ribbon is not a crossing"
    );
    assert!(
        attack([4.0, 0.3], [4.0, 2.0]).is_none(),
        "nearby cap is not a crossing"
    );
    assert!(
        attack([5.1, -2.0], [5.1, 2.0]).is_none(),
        "centreline is beyond the ray"
    );
    assert!(
        attack([-4.0, -2.0], [-4.0, 2.0]).is_none(),
        "behind the ray origin"
    );
    assert!(attack([2.0, 0.0], [2.0, 0.0]).is_none(), "no trail segment");
    assert!(
        attack([0.0, -2.0], [0.0, 2.0]).is_none(),
        "do not reacquire a hit at our feet"
    );
    assert_eq!(attack([4.0, -2.0], [4.0, 2.0]), Some((4.0, [5.0, 0.0])));
    assert_eq!(attack([4.0, 2.0], [4.0, -2.0]), Some((4.0, [5.0, 0.0])));
    assert_eq!(
        attack([5.0, 0.0], [5.0, 2.0]),
        Some((5.0, [6.0, 0.0])),
        "endpoint hit at maximum range"
    );
    assert_eq!(attack([2.0, 0.0], [8.0, 0.0]), Some((2.0, [3.0, 0.0])));
    assert_eq!(attack([8.0, 0.0], [2.0, 0.0]), Some((2.0, [3.0, 0.0])));
    let diagonal = attack_point([1.0, 2.0], [0.6, 0.8], 5.0, [1.0, 6.0], [7.0, 6.0]).unwrap();
    assert!((diagonal.0 - 5.0).abs() < 1e-5);
    assert!(distance_sq(diagonal.1, [4.6, 6.8]) < 1e-10);
}

#[test]
fn nearest_ray_crossing_wins_regardless_of_trail_order() {
    let (engine, hunter, victim) = fixture(false);
    {
        let mut trail = engine.world.get::<&mut Trail>(victim).unwrap();
        trail.start(4.0, -8.0);
        trail.add_point(4.0, 8.0);
        trail.add_point(2.0, 8.0);
        trail.add_point(2.0, -8.0);
    }
    let mut hunt = Hunting::default();
    assert!(steer(&mut hunt, &engine, hunter, 0.0).is_some());
    assert_eq!(hunt.target.unwrap().point, [3.0, 0.0]);
}

#[test]
fn hunts_cancel_on_capture_death_new_excursion_timeout_and_respawn() {
    for reason in 0..5 {
        let (engine, hunter, victim) = fixture(false);
        let mut hunt = Hunting::default();
        assert!(steer(&mut hunt, &engine, hunter, 0.0).is_some());
        match reason {
            0 => {
                engine
                    .world
                    .get::<&mut PlayerState>(victim)
                    .unwrap()
                    .outside_zone = false
            }
            1 => engine.world.get::<&mut PlayerState>(victim).unwrap().alive = false,
            2 => {
                engine
                    .world
                    .get::<&mut PlayerState>(victim)
                    .unwrap()
                    .dying_timer = 0.3
            }
            3 => engine
                .world
                .get::<&mut Trail>(victim)
                .unwrap()
                .start(3.0, 0.0),
            _ => hunt.tick(HUNT_SECONDS + 0.01),
        }
        assert!(steer(&mut hunt, &engine, hunter, 0.0).is_none());
        assert!(!hunt.active());
        assert!(hunt.cooldown > 0.0);
        assert!(steer(&mut hunt, &engine, hunter, 0.0).is_none());
    }
    let (engine, hunter, _) = fixture(false);
    let mut ai = BotAI::new(5);
    steer(&mut ai.hunt, &engine, hunter, 0.0);
    ai.reset_for_respawn();
    assert!(!ai.is_hunting());
}

#[test]
fn hunts_preserve_escape_enclosure_and_wall_priority() {
    let (engine, hunter, _) = fixture(false);
    let mut ai = BotAI::new(5);
    let mut departed = Trail::new();
    departed.start(10.0, 0.0);
    steer(&mut ai.hunt, &engine, hunter, 0.0);
    ai.steer_outside(
        12.0,
        0.0,
        0.0,
        &departed,
        &HOME,
        0.0,
        0.0,
        false,
        &engine.field,
    );
    assert!(!ai.is_hunting());
    ai.hunt.cooldown = 0.0;
    steer(&mut ai.hunt, &engine, hunter, 0.0);
    let heading = ai.steer_outside(
        12.0,
        0.0,
        0.0,
        &departed,
        &HOME,
        0.0,
        0.0,
        true,
        &engine.field,
    );
    assert!(!ai.is_hunting());
    assert!(ai.escaping);
    assert!(heading.cos() < -0.99);
    let small_field = Field::square(10.0);
    assert!(ai
        .hunt
        .steer(
            HuntView {
                origin: [9.0, 0.0],
                angle: 0.0,
                field: &small_field,
                trail_boxes: None,
            },
            &engine.world,
            hunter,
            &engine.player_entities
        )
        .is_none());
}

#[test]
fn hunts_cross_home_boundary_and_kill_while_outside() {
    for already_outside in [false, true] {
        let (mut engine, hunter, victim) = fixture(false);
        {
            let mut zone = engine.world.get::<&mut Zone>(hunter).unwrap();
            // The trail target at x=4 is outside home in both cases. In the
            // first case the bot must carry its hunt across the home edge.
            let right = if already_outside { -1.0 } else { 1.0 };
            zone.points = vec![[-10.0, -10.0], [right, -10.0], [right, 10.0], [-10.0, 10.0]];
            zone.head = [-5.0, 0.0];
            zone.area = (right + 10.0) * 20.0;
            engine.grid.clear_owner(2);
            zone.update_grid_cells(&mut engine.grid);
        }
        if already_outside {
            engine
                .world
                .get::<&mut PlayerState>(hunter)
                .unwrap()
                .outside_zone = true;
            let mut trail = engine.world.get::<&mut Trail>(hunter).unwrap();
            trail.start(-1.0, 0.0);
            trail.add_point(0.0, 0.0);
        }
        let mut hunted_outside = false;
        for _ in 0..55 {
            engine.tick(1.0 / 60.0);
            let state = engine.world.get::<&PlayerState>(hunter).unwrap();
            assert!(state.alive && !state.is_dying());
            hunted_outside |=
                state.outside_zone && engine.world.get::<&BotAI>(hunter).unwrap().is_hunting();
        }
        assert!(hunted_outside, "already outside: {already_outside}");
        assert!(!engine.world.get::<&PlayerState>(victim).unwrap().alive);
        assert_eq!(
            engine.world.get::<&PlayerState>(hunter).unwrap().kills,
            vec![1]
        );
        assert!(!engine.world.get::<&BotAI>(hunter).unwrap().is_hunting());
        let mut returned_home = false;
        for _ in 0..900 {
            engine.tick(1.0 / 60.0);
            let state = engine.world.get::<&PlayerState>(hunter).unwrap();
            assert!(state.alive, "hunter must bank its loop after the attack");
            if !state.outside_zone {
                returned_home = true;
                break;
            }
        }
        assert!(
            returned_home,
            "hunter must resume enclosure rather than spin"
        );
    }
}

#[test]
fn hunts_do_not_cross_the_hunters_own_trail() {
    let (engine, hunter, _) = fixture(false);
    {
        let mut trail = engine.world.get::<&mut Trail>(hunter).unwrap();
        trail.start(2.0, -2.0);
        trail.add_point(2.0, 2.0);
        trail.add_point(-2.0, 2.0);
        trail.add_point(0.0, 0.0);
    }
    let mut hunt = Hunting::default();
    assert!(steer(&mut hunt, &engine, hunter, 0.0).is_none());
    engine.world.get::<&mut Trail>(hunter).unwrap().clear();
    assert!(steer(&mut hunt, &engine, hunter, 0.0).is_some());
}

#[test]
fn side_detection_ignores_own_trail_and_uses_cube_scale_at_any_grid_size() {
    for cell_size in [2.5, 5.0, 10.0] {
        let (mut engine, hunter, victim) = fixture(false);
        engine.grid.cell_size = cell_size;
        let mut hunt = Hunting::default();
        assert!(steer(&mut hunt, &engine, hunter, FRAC_PI_2).is_some());
        assert_eq!(hunt.target.as_ref().unwrap().owner, 1);
        engine
            .world
            .get::<&mut PlayerState>(victim)
            .unwrap()
            .outside_zone = false;
        engine
            .world
            .get::<&mut Trail>(hunter)
            .unwrap()
            .start(2.0, -2.0);
        engine
            .world
            .get::<&mut Trail>(hunter)
            .unwrap()
            .add_point(2.0, 2.0);
        engine
            .world
            .get::<&mut PlayerState>(hunter)
            .unwrap()
            .outside_zone = true;
        let mut hunt = Hunting::default();
        assert!(steer(&mut hunt, &engine, hunter, 0.0).is_none());
    }
}

#[test]
fn active_hunt_snapshot_replays_and_render_flag_is_live() {
    let (mut engine, hunter, _) = fixture(false);
    engine.tick(0.017);
    let ai = engine.world.get::<&BotAI>(hunter).unwrap();
    assert!(ai.is_hunting());
    assert_eq!(engine.render_buf.players[engine.player_stride() + 6], 1.0);
    let mut restored: BotAI = serde_json::from_str(&serde_json::to_string(&*ai).unwrap()).unwrap();
    let mut original = (*ai).clone();
    drop(ai);
    for _ in 0..80 {
        original.hunt.tick(0.017);
        restored.hunt.tick(0.017);
        assert_eq!(
            steer(&mut original.hunt, &engine, hunter, 0.0),
            steer(&mut restored.hunt, &engine, hunter, 0.0)
        );
    }
    assert!(engine.world.get::<&Steering>(hunter).unwrap().moving);
}

#[test]
fn snapshots_with_the_legacy_hunting_boolean_still_load() {
    let ai: BotAI =
        serde_json::from_str(r#"{"seed":17,"respawn_timer":-1.0,"escaping":false,"hunting":true}"#)
            .unwrap();
    assert!(
        !ai.is_hunting(),
        "obsolete hunts must not revive without a valid target"
    );
}

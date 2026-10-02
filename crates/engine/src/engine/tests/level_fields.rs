use super::*;

/// The campaign's baked fields (`web/public/levels/fields.json`), each judged
/// by the engine itself: accepted, room for everyone to start, and a minute of
/// bots on it with nobody leaving it or pressed into a wall.
#[derive(serde::Deserialize)]
struct Fields {
    levels: Vec<LevelField>,
}

#[derive(serde::Deserialize)]
struct LevelField {
    id: u32,
    country: String,
    #[serde(rename = "gridSize")]
    grid_size: u32,
    bots: u32,
    outline: Vec<f32>,
}

fn fields() -> Fields {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../web/public/levels/fields.json");
    let text = std::fs::read_to_string(path).expect("web/public/levels/fields.json (bun run level:fields)");
    serde_json::from_str(&text).expect("fields.json parses")
}

fn build(level: &LevelField) -> GameEngine {
    let mut engine = GameEngine::new(level.grid_size, DEFAULT_CELL_SIZE);
    let half = engine.grid.world_extent() * 0.5;
    let outline: Vec<f32> = level.outline.iter().map(|v| v * half).collect();
    assert!(engine.set_field(&outline), "level {} ({}): field refused", level.id, level.country);
    engine.enable_autoplay();
    for _ in 0..level.bots {
        engine.add_bot();
    }
    engine
}

#[test]
fn every_level_field_has_room_for_everyone_to_start() {
    for level in fields().levels {
        let engine = build(&level);
        for (i, &e) in engine.player_entities.iter().enumerate() {
            let t = engine.world.get::<&Transform>(e).unwrap();
            let depth = engine.field.depth(t.x, t.y);
            assert!(
                depth >= zone::INITIAL_ZONE_RADIUS,
                "level {} ({}): player {i} starts {depth} from the wall",
                level.id,
                level.country
            );
        }
    }
}

#[test]
fn bots_play_every_level_field_without_escaping_or_sticking() {
    const DT: f32 = 1.0 / 30.0;
    const WINDOW: usize = 90;
    for level in fields().levels {
        let mut engine = build(&level);
        let count = engine.player_entities.len();
        let mut anchor = vec![None::<(f32, f32)>; count];
        let mut stuck = Vec::new();
        for tick in 0..(60.0 / DT) as usize {
            engine.tick(DT);
            for (i, &e) in engine.player_entities.iter().enumerate() {
                let alive = engine.world.get::<&PlayerState>(e).is_ok_and(|s| s.alive);
                let t = engine.world.get::<&Transform>(e).unwrap();
                if alive {
                    let depth = engine.field.depth(t.x, t.y);
                    assert!(depth >= EDGE_MARGIN - 1e-2, "level {} ({}): player {i} out, {depth}", level.id, level.country);
                }
                if tick % WINDOW == 0 {
                    if let (true, Some((ax, ay))) = (alive, anchor[i]) {
                        if (t.x - ax).hypot(t.y - ay) < 1.0 && engine.field.depth(t.x, t.y) < 2.0 {
                            stuck.push((i, t.x, t.y));
                        }
                    }
                    anchor[i] = alive.then_some((t.x, t.y));
                }
            }
        }
        assert!(stuck.is_empty(), "level {} ({}): pressed into walls {stuck:?}", level.id, level.country);
    }
}

/// Hold a body against the wall and push it along: does it get all the way
/// round without wedging in a corner? Measured as winding round the field's
/// deepest point: one lap is a full turn.
fn slides_all_the_way_round(field: &Field) -> Result<(), String> {
    const STEP: f32 = 0.2;
    // How hard it leans into the wall, against its speed along it.
    const PRESS: f32 = 0.8;
    let c = field.centroid();
    let first = field.points[0];
    let (mut x, mut y) = field.clamp(first[0], first[1], EDGE_MARGIN);
    let mut winding = 0.0f32;
    let mut angle = (y - c[1]).atan2(x - c[0]);
    let perimeter: f32 = (0..field.points.len())
        .map(|i| {
            let (a, b) = (field.points[i], field.points[(i + 1) % field.points.len()]);
            (b[0] - a[0]).hypot(b[1] - a[1])
        })
        .sum();
    let steps = (perimeter / STEP * 3.0) as usize;
    let mut stalled = 0;
    for _ in 0..steps {
        let Some(n) = field.away_from_edge(x, y, EDGE_MARGIN + 0.3) else {
            // Drifted off the wall: head back out to it.
            let (dx, dy) = (x - c[0], y - c[1]);
            let len = dx.hypot(dy).max(1e-6);
            (x, y) = field.clamp(x + dx / len * STEP, y + dy / len * STEP, EDGE_MARGIN);
            continue;
        };
        let len = n[0].hypot(n[1]).max(1e-6);
        let n = [n[0] / len, n[1] / len];
        // Along the wall, counter-clockwise, and pressing into it a little.
        let along = [n[1], -n[0]];
        let (px, py) = (x, y);
        (x, y) = field.clamp(x + (along[0] - PRESS * n[0]) * STEP, y + (along[1] - PRESS * n[1]) * STEP, EDGE_MARGIN);
        stalled = if (x - px).hypot(y - py) < STEP * 0.1 { stalled + 1 } else { 0 };
        if stalled > 20 {
            return Err(format!("wedged at ({x:.1}, {y:.1})"));
        }
        let a = (y - c[1]).atan2(x - c[0]);
        let mut d = a - angle;
        if d > std::f32::consts::PI {
            d -= std::f32::consts::TAU;
        } else if d < -std::f32::consts::PI {
            d += std::f32::consts::TAU;
        }
        winding += d;
        angle = a;
        if winding.abs() >= std::f32::consts::TAU {
            return Ok(());
        }
    }
    Err(format!("only {:.0}% of the way round", winding.abs() / std::f32::consts::TAU * 100.0))
}

/// Every wall of every level can be slid along: no corner wedges a body.
#[test]
fn a_body_slides_along_every_level_wall() {
    let mut failures = Vec::new();
    for level in fields().levels {
        let engine = build(&level);
        if let Err(why) = slides_all_the_way_round(&engine.field) {
            failures.push(format!("level {} ({}): {why}", level.id, level.country));
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

/// On every level, input held in each of eight directions for eight
/// seconds (under a lap of the smallest field): wherever the player meets
/// the wall, it never turns back across its own trail.
#[test]
fn held_input_never_loops_back_on_any_level_wall() {
    use std::f32::consts::FRAC_PI_4;
    let mut failures = Vec::new();
    for level in fields().levels {
        for k in 0..8 {
            let target = k as f32 * FRAC_PI_4 + 0.3;
            let mut engine = GameEngine::new(level.grid_size, DEFAULT_CELL_SIZE);
            let half = engine.grid.world_extent() * 0.5;
            let outline: Vec<f32> = level.outline.iter().map(|v| v * half).collect();
            assert!(engine.set_field(&outline));
            let human = engine.player_entities[0];
            for tick in 0..(8 * 30) {
                engine.set_target_angle(target);
                engine.tick(1.0 / 30.0);
                let state = engine.world.get::<&PlayerState>(human).unwrap();
                if !state.alive || state.is_dying() {
                    failures.push(format!("level {} ({}), input {target:.2}: cut its trail at tick {tick}", level.id, level.country));
                    break;
                }
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}


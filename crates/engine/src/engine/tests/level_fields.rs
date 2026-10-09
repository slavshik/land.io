use super::*;

/// The campaign's editable SVG fields, judged by the engine itself.
#[derive(serde::Deserialize)]
struct LevelField {
    id: u32,
    slug: String,
    country: String,
    #[serde(rename = "gridSize")]
    grid_size: u32,
    bots: u32,
    #[serde(skip)]
    outline: Vec<f32>,
}

const SVG_HELP: &str = "flatten curves, absolute M/L/Z only";

/// Read a quoted attribute, allowing either quote style and editor whitespace.
fn attribute<'a>(tag: &'a str, wanted: &str) -> Option<&'a str> {
    let mut rest = tag;
    while let Some(eq) = rest.find('=') {
        let name = rest[..eq].trim();
        rest = rest[eq + 1..].trim_start();
        let quote = rest.chars().next()?;
        if quote != '\'' && quote != '"' {
            return None;
        }
        rest = &rest[1..];
        let end = rest.find(quote)?;
        let value = &rest[..end];
        if name == wanted {
            return Some(value);
        }
        rest = rest[end + 1..].trim_start();
    }
    None
}

/// This fixture reader deliberately does not sample curves or apply transforms.
fn svg_outline(svg: &str) -> Result<Vec<f32>, &'static str> {
    let fail = || SVG_HELP;
    let root = svg
        .split_once("<svg")
        .ok_or_else(fail)?
        .1
        .split('>')
        .next()
        .ok_or_else(fail)?;
    if attribute(root, "viewBox") != Some("-1 -1 2 2") || svg.contains("transform=") {
        return Err(SVG_HELP);
    }
    let mut paths = svg.split("<path");
    paths.next();
    let tag = paths
        .next()
        .ok_or_else(fail)?
        .split('>')
        .next()
        .ok_or_else(fail)?;
    if paths.next().is_some() {
        return Err(SVG_HELP);
    }
    let d = attribute(tag, "d").ok_or_else(fail)?;
    // Tokenize SVG numbers, separators and commands, including adjacent signs.
    let mut tokens = Vec::new();
    let mut rest = d;
    while !rest.is_empty() {
        rest = rest.trim_start_matches(|c: char| c.is_ascii_whitespace() || c == ',');
        if rest.is_empty() {
            break;
        }
        let end = if rest.starts_with(['M', 'L', 'Z']) {
            1
        } else {
            let mut end = 0;
            let mut prev = ' ';
            for (i, c) in rest.char_indices() {
                if c.is_ascii_digit()
                    || c == '.'
                    || c == 'e'
                    || c == 'E'
                    || ((c == '-' || c == '+') && (i == 0 || prev == 'e' || prev == 'E'))
                {
                    end = i + 1;
                    prev = c;
                } else {
                    break;
                }
            }
            end
        };
        if end == 0 {
            return Err(SVG_HELP);
        }
        tokens.push(&rest[..end]);
        rest = &rest[end..];
    }
    if tokens.first() != Some(&"M") || tokens.last() != Some(&"Z") {
        return Err(SVG_HELP);
    }
    let mut points = Vec::new();
    let mut i = 0;
    while i < tokens.len() - 1 {
        if tokens[i] == "M" || tokens[i] == "L" {
            if i > 0 && tokens[i] == "M" {
                return Err(SVG_HELP);
            }
            i += 1;
        }
        let x = tokens
            .get(i)
            .ok_or_else(fail)?
            .parse::<f32>()
            .map_err(|_| SVG_HELP)?;
        let y = tokens
            .get(i + 1)
            .ok_or_else(fail)?
            .parse::<f32>()
            .map_err(|_| SVG_HELP)?;
        if !x.is_finite() || !y.is_finite() || x.abs() > 1.0 || y.abs() > 1.0 {
            return Err(SVG_HELP);
        }
        points.extend([x, -y]);
        i += 2;
    }
    if i != tokens.len() - 1 || points.len() < 6 || points.len() > 1024 {
        return Err(SVG_HELP);
    }
    Ok(points)
}

fn fields() -> Vec<LevelField> {
    let directory = std::path::Path::new(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../web/public/levels/countries"
    ));
    let text = std::fs::read_to_string(directory.join("index.json"))
        .expect("country index.json (bun run level:fields)");
    let mut levels: Vec<LevelField> =
        serde_json::from_str(&text).expect("country index.json parses");
    for level in &mut levels {
        let path = directory.join(format!("{}.svg", level.slug));
        let svg = std::fs::read_to_string(&path)
            .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
        level.outline =
            svg_outline(&svg).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    }
    levels
}

#[test]
fn country_svg_reader_requires_absolute_straight_segments() {
    let svg = |d: &str| format!("<svg viewBox=\"-1 -1 2 2\"><path id=\"Test\" d=\"{d}\"/></svg>");
    assert_eq!(
        svg_outline(&svg("M0,0L1 0L0 -1Z")),
        Ok(vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0])
    );
    for d in [
        "m0 0 l1 0 l0 1 z",
        "M0 0 Q1 0 0 1 Z",
        "M0 0 H1 V1 Z",
        "M0 0 L1 0 L0 1",
        "M0 0 M1 0 L0 1 Z",
    ] {
        assert_eq!(svg_outline(&svg(d)), Err(SVG_HELP), "{d}");
    }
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
    for level in fields() {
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
fn bots_play_every_level_field_without_escaping_sticking_or_circling() {
    use std::f32::consts::{PI, TAU};
    const DT: f32 = 1.0 / 30.0;
    const WINDOW: usize = 90;
    for level in fields() {
        let mut engine = build(&level);
        let count = engine.player_entities.len();
        let mut anchor = vec![None::<(f32, f32)>; count];
        // Heading change since the anchor: a bot that turns twice round in
        // place is circling, not playing.
        let mut turned = vec![0.0f32; count];
        let mut heading = vec![0.0f32; count];
        let mut stuck = Vec::new();
        let mut circling = Vec::new();
        for tick in 0..(60.0 / DT) as usize {
            engine.tick(DT);
            for (i, &e) in engine.player_entities.iter().enumerate() {
                let alive = engine.world.get::<&PlayerState>(e).is_ok_and(|s| s.alive);
                let t = engine.world.get::<&Transform>(e).unwrap();
                turned[i] += (t.angle - heading[i] + PI).rem_euclid(TAU) - PI;
                heading[i] = t.angle;
                if alive {
                    let depth = engine.field.depth(t.x, t.y);
                    assert!(depth >= EDGE_MARGIN - 1e-2, "level {} ({}): player {i} out, {depth}", level.id, level.country);
                }
                if tick % WINDOW == 0 {
                    if let (true, Some((ax, ay))) = (alive, anchor[i]) {
                        if (t.x - ax).hypot(t.y - ay) < 1.0 && engine.field.depth(t.x, t.y) < 2.0 {
                            stuck.push((i, t.x, t.y));
                        }
                        if (t.x - ax).hypot(t.y - ay) < 8.0 && turned[i].abs() > 2.0 * TAU {
                            circling.push((i, t.x, t.y));
                        }
                    }
                    anchor[i] = alive.then_some((t.x, t.y));
                    turned[i] = 0.0;
                }
            }
        }
        assert!(stuck.is_empty(), "level {} ({}): pressed into walls {stuck:?}", level.id, level.country);
        assert!(circling.is_empty(), "level {} ({}): circling in place {circling:?}", level.id, level.country);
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
    for level in fields() {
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
    for level in fields() {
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



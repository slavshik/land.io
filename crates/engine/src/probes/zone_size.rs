//! How big does a zone polygon actually get?
//!
//! The renderer has two hard ceilings on it. `MAX_ZONE_FLOATS` (2048) is the
//! per-player slice of the worker's zone buffer, and a zone that does not fit
//! is reported to JS as *cleared* — the player keeps playing while its
//! territory vanishes off the screen. `MAX_ZONE_PTS` (1024) is the vertex
//! budget of the mesh that draws it. Nothing in the engine bounds the polygon
//! against either: every capture splices its trail into the boundary and
//! `dedup_polygon` only drops points closer together than 0.1.
//!
//! It also watches for the state behind the bug report "the zone vanishes but
//! the player is still alive and still has a trail": a live player whose zone
//! polygon has fewer than 3 points. If the engine can reach that, the bug is in
//! the simulation; if it cannot, it is in the renderer or the protocol.
//!
//! ```bash
//! PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
//!     -- --ignored --nocapture zone_size_probe
//! ```

use crate::components::PlayerState;
use crate::geometry;
use crate::engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;

fn env_usize(key: &str, default: usize) -> usize {
    std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

/// Points a zone may have before the worker cannot ship it (2048 floats).
const SHIP_LIMIT: usize = 1024;

#[test]
#[ignore = "diagnostic probe; run explicitly with --ignored --nocapture"]
fn zone_size_probe() {
    let ticks = env_usize("PROBE_TICKS", 60_000);
    let bots = env_usize("PROBE_BOTS", 20);
    let dt = env_usize("PROBE_DT_MS", 17) as f32 / 1000.0;

    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }

    let mut head_outside = 0usize;
    let mut head_outside_players: std::collections::HashSet<u8> = Default::default();
    let mut zone_samples = 0usize;
    let mut zoneless_alive = 0usize;
    let mut zoneless_alive_with_trail = 0usize;
    let mut first_zoneless_tick: Option<usize> = None;
    let mut max_points = 0usize;
    let mut max_at_tick = 0usize;
    let mut over_ship_limit = 0usize;
    let mut histogram = [0usize; 8]; // <64, <128, <256, <512, <1024, <2048, <4096, rest

    for tick in 0..ticks {
        engine.tick(dt);
        if tick % 50 != 0 {
            continue;
        }
        for &entity in &engine.player_entities {
            let Ok(zone) = engine.world.get::<&Zone>(entity) else {
                continue;
            };
            let n = zone.points.len();

            // The reported bug, as a state the engine either can or cannot reach.
            let alive = engine
                .world
                .get::<&PlayerState>(entity)
                .is_ok_and(|s| s.alive);
            if alive && n >= 3 {
                // `zone.head` is written once, at spawn, and every cut decides
                // which piece the victim keeps by asking which one contains it.
                // Nothing re-anchors it when a cut takes the ground it sits on.
                zone_samples += 1;
                if !geometry::point_in_polygon(zone.head[0], zone.head[1], &zone.points) {
                    head_outside += 1;
                    if let Ok(st) = engine.world.get::<&PlayerState>(entity) {
                        head_outside_players.insert(st.id);
                    }
                }
            }

            if alive && n < 3 {
                zoneless_alive += 1;
                first_zoneless_tick.get_or_insert(tick);
                let has_trail = engine
                    .world
                    .get::<&Trail>(entity)
                    .is_ok_and(|t| t.points.len() >= 2);
                if has_trail {
                    zoneless_alive_with_trail += 1;
                }
            }

            if n > max_points {
                max_points = n;
                max_at_tick = tick;
            }
            if n > SHIP_LIMIT {
                over_ship_limit += 1;
            }
            let bucket = match n {
                0..=63 => 0,
                64..=127 => 1,
                128..=255 => 2,
                256..=511 => 3,
                512..=1023 => 4,
                1024..=2047 => 5,
                2048..=4095 => 6,
                _ => 7,
            };
            histogram[bucket] += 1;
        }
    }

    let minutes = ticks as f32 * dt / 60.0;
    println!("\n=== zone polygon size ===");
    println!("  {bots} bots, {minutes:.1} min of game time");
    println!("  largest zone polygon: {max_points} points (tick {max_at_tick})");
    println!(
        "  zone.head outside its own polygon: {head_outside} / {zone_samples} samples ({:.1}%), {} distinct players",
        100.0 * head_outside as f32 / zone_samples.max(1) as f32,
        head_outside_players.len()
    );
    println!("  alive players with no zone polygon: {zoneless_alive}");
    println!("    of those, also holding a trail:   {zoneless_alive_with_trail}");
    if let Some(t) = first_zoneless_tick {
        println!("    first seen at tick {t}");
    }
    println!("  samples over the {SHIP_LIMIT}-point ship limit: {over_ship_limit}");
    let labels = ["<64", "<128", "<256", "<512", "<1024", "<2048", "<4096", ">=4096"];
    for (i, label) in labels.iter().enumerate() {
        if histogram[i] > 0 {
            println!("    {label:>7}: {}", histogram[i]);
        }
    }
}

//! Are the bots any good at the game they are playing?
//!
//! The complaint is that bots trail enormous loops around the map and hold
//! almost no territory. That is measurable: a bot that plays well holds area,
//! keeps its trail short while it is exposed, and dies rarely.
//!
//! ```bash
//! PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
//!     -- --ignored --nocapture bot_quality_probe
//! ```

use crate::bot::BotAI;
use crate::components::PlayerState;
use crate::engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;

fn env_usize(key: &str, default: usize) -> usize {
    std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

fn median(v: &mut [f32]) -> f32 {
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[v.len() / 2]
}

#[test]
#[ignore = "diagnostic probe; run explicitly with --ignored --nocapture"]
fn bot_quality_probe() {
    let ticks = env_usize("PROBE_TICKS", 30_000);
    let bots = env_usize("PROBE_BOTS", 20);
    let dt = env_usize("PROBE_DT_MS", 17) as f32 / 1000.0;
    let sample_every = env_usize("PROBE_SAMPLE_EVERY", 25);

    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }

    let world_area = (DEFAULT_GRID_SIZE as f32 * DEFAULT_CELL_SIZE).powi(2);

    // Per-player running state, indexed by player id.
    let mut was_alive = vec![true; 256];
    let mut was_dying = vec![false; 256];
    let mut was_hunting = vec![false; 256];
    let mut hunts = 0usize;
    let mut hunting_ticks = 0usize;
    let mut dying_episodes = 0usize;
    // Self-inflicted clips, and those on an excursion that included a hunt.
    let mut hunted_excursion = vec![false; 256];
    let mut self_clips = 0usize;
    let mut self_clips_after_hunt = 0usize;
    let mut clip_home_dist: Vec<f32> = Vec::new();
    let mut last_area = vec![0.0f32; 256];
    let mut deaths = 0usize;
    let mut captures = 0usize;
    let mut area_gained = 0.0f32;

    let mut zone_area_samples: Vec<f32> = Vec::new();
    let mut outside_trail_samples: Vec<f32> = Vec::new();
    let mut max_trail = 0.0f32;
    // Per-bot trail length, to see whether bots actually behave differently
    // from one another or all carve the same loop.
    let mut per_bot_trail: Vec<(f32, usize)> = vec![(0.0, 0); 256];
    let mut outside_samples = 0usize;
    let mut alive_samples = 0usize;

    for tick in 0..ticks {
        engine.tick(dt);

        let sample = tick % sample_every == 0;

        for &entity in &engine.player_entities {
            let Ok(state) = engine.world.get::<&PlayerState>(entity) else {
                continue;
            };
            let id = state.id as usize;
            let alive = state.alive;
            let dying = state.is_dying();
            drop(state);
            let hunting = engine.world.get::<&BotAI>(entity).is_ok_and(|ai| ai.is_hunting());
            hunts += usize::from(hunting && !was_hunting[id]);
            hunting_ticks += usize::from(hunting);
            was_hunting[id] = hunting;

            // A bot enters "dying" when someone clips its trail; reaching its
            // own zone before the timer runs out cancels it. The share that
            // makes it back is the whole point of the run-for-home rule.
            let (outside_now, killer) = engine
                .world
                .get::<&PlayerState>(entity)
                .map(|s| (s.outside_zone, s.dying_killer))
                .unwrap_or((false, 0));
            if !outside_now {
                hunted_excursion[id] = false;
            }
            hunted_excursion[id] |= hunting && outside_now;
            if dying && !was_dying[id] {
                dying_episodes += 1;
                if killer == 0 {
                    self_clips += 1;
                    self_clips_after_hunt += usize::from(hunted_excursion[id]);
                }
                // How far is home at the moment of the clip? A rescue is only
                // physically possible if that is under speed * DYING_DURATION.
                if let (Ok(t), Ok(z)) = (
                    engine.world.get::<&crate::components::Transform>(entity),
                    engine.world.get::<&Zone>(entity),
                ) {
                    if z.points.len() >= 3 {
                        let (_, p) =
                            crate::geometry::closest_edge_projection([t.x, t.y], &z.points);
                        clip_home_dist.push(((p[0] - t.x).powi(2) + (p[1] - t.y).powi(2)).sqrt());
                    }
                }
            }
            was_dying[id] = dying;

            if was_alive[id] && !alive {
                deaths += 1;
            }
            was_alive[id] = alive;

            let area = engine.world.get::<&Zone>(entity).map(|z| z.area).unwrap_or(0.0);
            if area > last_area[id] + 1e-3 {
                captures += 1;
                area_gained += area - last_area[id];
            }
            last_area[id] = area;

            if !alive || !sample {
                continue;
            }
            alive_samples += 1;
            zone_area_samples.push(area);

            let outside = engine
                .world
                .get::<&PlayerState>(entity)
                .map(|s| s.outside_zone)
                .unwrap_or(false);
            if outside {
                outside_samples += 1;
                if let Ok(trail) = engine.world.get::<&Trail>(entity) {
                    // Straight-line length of the committed trail.
                    let len: f32 = trail
                        .points
                        .windows(2)
                        .map(|w| ((w[1].0 - w[0].0).powi(2) + (w[1].1 - w[0].1).powi(2)).sqrt())
                        .sum();
                    outside_trail_samples.push(len);
                    per_bot_trail[id].0 += len;
                    per_bot_trail[id].1 += 1;
                    max_trail = max_trail.max(len);
                }
            }
        }
    }

    let seconds = ticks as f32 * dt;
    let minutes = seconds / 60.0;

    let mean = |v: &[f32]| if v.is_empty() { 0.0 } else { v.iter().sum::<f32>() / v.len() as f32 };
    let mean_area = mean(&zone_area_samples);
    let mean_trail = mean(&outside_trail_samples);
    let med_area = median(&mut zone_area_samples.clone());
    let med_trail = median(&mut outside_trail_samples.clone());

    // Final standing.
    let mut final_areas: Vec<f32> = Vec::new();
    for &entity in &engine.player_entities {
        if let Ok(zone) = engine.world.get::<&Zone>(entity) {
            final_areas.push(zone.area);
        }
    }
    let held: f32 = final_areas.iter().sum();

    println!("\n=== bot quality probe ===");
    println!("{bots} bots, {ticks} ticks at dt={:.0}ms ({:.0}s of game time)", dt * 1000.0, seconds);
    println!();
    println!("territory");
    println!("  mean zone area (alive, sampled): {mean_area:8.1}");
    println!("  median zone area:                {med_area:8.1}");
    println!("  final total held by everyone:    {held:8.1} ({:.1}% of the map)", 100.0 * held / world_area);
    println!("  final median zone:               {:8.1}", median(&mut final_areas.clone()));
    println!("  final max zone:                  {:8.1}", final_areas.iter().cloned().fold(0.0, f32::max));
    println!();
    println!("exposure — trail length while outside the zone");
    println!("  mean:   {mean_trail:8.2}");
    println!("  median: {med_trail:8.2}");
    println!("  max:    {max_trail:8.2}");
    println!("  share of sampled time spent outside: {:.1}%", 100.0 * outside_samples as f32 / alive_samples.max(1) as f32);
    let mut per_bot_means: Vec<f32> = per_bot_trail
        .iter()
        .filter(|(_, n)| *n > 20)
        .map(|(sum, n)| sum / *n as f32)
        .collect();
    per_bot_means.sort_by(|a, b| a.partial_cmp(b).unwrap());
    if per_bot_means.len() > 2 {
        let lo = per_bot_means[0];
        let hi = per_bot_means[per_bot_means.len() - 1];
        println!(
            "  per-bot mean trail: {lo:.2} (most timid) .. {hi:.2} (boldest), spread {:.2}",
            hi - lo
        );
    }
    println!();
    println!("outcomes");
    println!("  hunts: {hunts} ({:.2}% of bot time)", 100.0 * hunting_ticks as f32 / (ticks * bots.max(1)) as f32);
    println!("  deaths:   {deaths} ({:.2} per bot per minute)", deaths as f32 / bots.max(1) as f32 / minutes);
    println!("  captures: {captures} ({:.2} per bot per minute)", captures as f32 / bots.max(1) as f32 / minutes);
    println!("  area gained per capture: {:.1}", area_gained / captures.max(1) as f32);
    println!("  captures per death: {:.2}", captures as f32 / deaths.max(1) as f32);
    println!();
    println!("trail clipped — did it make it home?");
    println!("  times a bot's trail was clipped: {dying_episodes}");
    println!("  self-inflicted: {self_clips} ({self_clips_after_hunt} after a hunt)");
    println!(
        "  survived: {} ({:.1}%)",
        dying_episodes.saturating_sub(deaths),
        100.0 * dying_episodes.saturating_sub(deaths) as f32 / dying_episodes.max(1) as f32
    );
    let reachable = 8.0 * crate::components::DYING_DURATION;
    let within = clip_home_dist.iter().filter(|d| **d <= reachable).count();
    println!(
        "  distance to home when clipped: median {:.1}, mean {:.1}",
        median(&mut clip_home_dist.clone()),
        mean(&clip_home_dist)
    );
    println!(
        "  reachable in the {:.1}s grace at speed 8 ({:.1} units): {within}/{} ({:.1}%)",
        crate::components::DYING_DURATION,
        reachable,
        clip_home_dist.len(),
        100.0 * within as f32 / clip_home_dist.len().max(1) as f32
    );
}

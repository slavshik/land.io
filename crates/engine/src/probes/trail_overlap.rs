//! How much of the time do two players' trail ribbons actually share ground?
//!
//! This is the input to a design question: is it worth rendering trail
//! intersections specially (a woven two-colour fill) rather than letting one
//! trail simply win? That is only worth building if such overlaps are common
//! enough and last long enough to be seen.
//!
//! Note the rule in `check_trail_collisions`: an attacker whose *movement*
//! crosses a victim's trail marks the victim dying. So a genuine crossing
//! removes one of the two trails within a grace period. What can persist is two
//! trails running alongside each other without either movement line crossing
//! the other's segments.
//!
//! ```bash
//! PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
//!     -- --ignored --nocapture trail_overlap_probe
//! ```

use crate::components::PlayerState;
use crate::engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};
use crate::territory::trail::Trail;

fn env_usize(key: &str, default: usize) -> usize {
    std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

/// Trails are drawn as ribbons one cube wide, so centre lines closer than this
/// put the two ribbons on the same ground.
const RIBBON_WIDTH: f32 = 1.0;

fn seg_seg_dist(a: (f32, f32), b: (f32, f32), c: (f32, f32), d: (f32, f32)) -> f32 {
    fn point_seg(p: (f32, f32), a: (f32, f32), b: (f32, f32)) -> f32 {
        let ex = b.0 - a.0;
        let ey = b.1 - a.1;
        let l2 = ex * ex + ey * ey;
        let t = if l2 > 0.0 {
            (((p.0 - a.0) * ex + (p.1 - a.1) * ey) / l2).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let qx = a.0 + ex * t;
        let qy = a.1 + ey * t;
        ((p.0 - qx).powi(2) + (p.1 - qy).powi(2)).sqrt()
    }
    point_seg(a, c, d)
        .min(point_seg(b, c, d))
        .min(point_seg(c, a, b))
        .min(point_seg(d, a, b))
}

#[test]
#[ignore = "diagnostic probe; run explicitly with --ignored --nocapture"]
fn trail_overlap_probe() {
    let ticks = env_usize("PROBE_TICKS", 20_000);
    let bots = env_usize("PROBE_BOTS", 20);
    let every = env_usize("PROBE_SAMPLE_EVERY", 10);
    let dt = env_usize("PROBE_DT_MS", 17) as f32 / 1000.0;

    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }

    let mut checks = 0usize;
    let mut checks_with_overlap = 0usize;
    let mut total_overlapping_pairs = 0usize;
    let mut total_pairs = 0usize;
    let mut max_close_segments = 0usize;
    // Approximate shared area: each close segment pair contributes about
    // (segment length x ribbon width). Good enough to answer "a sliver or a
    // patch you would actually notice".
    let mut max_shared_area = 0.0f32;
    // How long a given pair stays overlapping, in sampled checks.
    let mut open: std::collections::HashMap<(u8, u8), usize> = std::collections::HashMap::new();
    let mut episode_lengths: Vec<usize> = Vec::new();

    for tick in 0..ticks {
        engine.tick(dt);
        if tick % every != 0 {
            continue;
        }
        checks += 1;

        let mut trails: Vec<(u8, Vec<(f32, f32)>)> = Vec::new();
        for &entity in &engine.player_entities {
            let Ok(state) = engine.world.get::<&PlayerState>(entity) else {
                continue;
            };
            if !state.alive {
                continue;
            }
            let id = state.id;
            drop(state);
            let Ok(trail) = engine.world.get::<&Trail>(entity) else {
                continue;
            };
            if trail.points.len() >= 2 {
                trails.push((id, trail.points.clone()));
            }
        }

        let mut seen_now: std::collections::HashSet<(u8, u8)> = std::collections::HashSet::new();
        let mut any = false;
        for i in 0..trails.len() {
            for j in (i + 1)..trails.len() {
                total_pairs += 1;
                let (ida, a) = (&trails[i].0, &trails[i].1);
                let (idb, b) = (&trails[j].0, &trails[j].1);
                let mut close = 0usize;
                let mut area = 0.0f32;
                for s in 0..a.len() - 1 {
                    for t in 0..b.len() - 1 {
                        if seg_seg_dist(a[s], a[s + 1], b[t], b[t + 1]) < RIBBON_WIDTH {
                            close += 1;
                            let len = ((a[s + 1].0 - a[s].0).powi(2)
                                + (a[s + 1].1 - a[s].1).powi(2))
                            .sqrt();
                            area += len * RIBBON_WIDTH;
                        }
                    }
                }
                if close > 0 {
                    any = true;
                    total_overlapping_pairs += 1;
                    max_close_segments = max_close_segments.max(close);
                    max_shared_area = max_shared_area.max(area);
                    let key = (*ida.min(idb), *ida.max(idb));
                    seen_now.insert(key);
                    *open.entry(key).or_insert(0) += 1;
                }
            }
        }
        // Close out episodes for pairs that stopped overlapping.
        let ended: Vec<(u8, u8)> = open.keys().filter(|k| !seen_now.contains(k)).copied().collect();
        for k in ended {
            if let Some(n) = open.remove(&k) {
                episode_lengths.push(n);
            }
        }
        if any {
            checks_with_overlap += 1;
        }
    }
    for (_, n) in open {
        episode_lengths.push(n);
    }

    episode_lengths.sort_unstable();
    let median = episode_lengths.get(episode_lengths.len() / 2).copied().unwrap_or(0);
    let longest = episode_lengths.last().copied().unwrap_or(0);
    let sample_ms = every as f32 * dt * 1000.0;

    println!("\n=== trail overlap probe ===");
    println!("bots={bots} ticks={ticks}, sampled every {every} ticks ({sample_ms:.0}ms), {checks} checks");
    println!(
        "checks with at least one overlapping trail pair: {checks_with_overlap}/{checks} ({:.1}%)",
        100.0 * checks_with_overlap as f32 / checks.max(1) as f32
    );
    println!(
        "overlapping pairs: {total_overlapping_pairs}/{total_pairs} ({:.3}%)",
        100.0 * total_overlapping_pairs as f32 / total_pairs.max(1) as f32
    );
    println!("worst single pair: {max_close_segments} close segment pairs, ~{max_shared_area:.1} units^2 shared");
    println!(
        "overlap episodes: {} total, median {:.0}ms, longest {:.0}ms",
        episode_lengths.len(),
        median as f32 * sample_ms,
        longest as f32 * sample_ms
    );
}

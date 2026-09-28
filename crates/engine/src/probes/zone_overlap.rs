//! Measures how often two players' zone polygons end up claiming the same
//! ground. See `docs/RENDER-ZFIGHT.md`.
//!
//! Territory capture is supposed to *cut* every overlapped zone, so two zone
//! polygons should share boundaries and never area. A committed snapshot
//! fixture says otherwise, and overlapping polygons are what made the renderer
//! flicker in the first place. This probe answers the question that fixture
//! raised: is that a freak state, or does the simulation produce it routinely?
//!
//! Test-only; needs crate-internal access that the public `Game` wrapper does
//! not expose.
//!
//! ```bash
//! PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
//!     -- --ignored --nocapture zone_overlap_probe
//! ```

use crate::components::PlayerState;
use crate::engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};
use crate::geometry::{point_in_polygon, polygon_area};
use crate::territory::zone::Zone;

fn env_usize(key: &str, default: usize) -> usize {
    std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

fn bbox(poly: &[[f32; 2]]) -> [f32; 4] {
    let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    for p in poly {
        b[0] = b[0].min(p[0]);
        b[1] = b[1].min(p[1]);
        b[2] = b[2].max(p[0]);
        b[3] = b[3].max(p[1]);
    }
    b
}

/// Sampled area claimed by both polygons. Exact polygon intersection is a
/// bigger hammer than this needs: the question is "is there a real region here
/// or a rounding sliver", and a grid of samples over the bbox intersection
/// answers that with no new geometry code to get wrong.
fn overlap_area(a: &[[f32; 2]], b: &[[f32; 2]], n: usize) -> f32 {
    let (ba, bb) = (bbox(a), bbox(b));
    let x0 = ba[0].max(bb[0]);
    let y0 = ba[1].max(bb[1]);
    let x1 = ba[2].min(bb[2]);
    let y1 = ba[3].min(bb[3]);
    if x1 <= x0 || y1 <= y0 {
        return 0.0;
    }
    let dx = (x1 - x0) / n as f32;
    let dy = (y1 - y0) / n as f32;
    let mut hits = 0usize;
    for i in 0..n {
        for j in 0..n {
            let px = x0 + (i as f32 + 0.5) * dx;
            let py = y0 + (j as f32 + 0.5) * dy;
            if point_in_polygon(px, py, a) && point_in_polygon(px, py, b) {
                hits += 1;
            }
        }
    }
    hits as f32 * dx * dy
}

#[test]
#[ignore = "diagnostic probe; run explicitly with --ignored --nocapture"]
fn zone_overlap_probe() {
    let ticks = env_usize("PROBE_TICKS", 20_000);
    let bots = env_usize("PROBE_BOTS", 8);
    let every = env_usize("PROBE_SAMPLE_EVERY", 50);
    let samples_n = env_usize("PROBE_SAMPLES", 60);
    let dt = env_usize("PROBE_DT_MS", 17) as f32 / 1000.0;

    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }

    let mut checks = 0usize;
    let mut ticks_with_overlap = 0usize;
    let mut worst_area = 0.0f32;
    let mut worst_frac = 0.0f32;
    let mut worst_desc = String::new();
    let mut overlapping_pairs = 0usize;
    let mut total_pairs = 0usize;

    for tick in 0..ticks {
        engine.tick(dt);
        if tick % every != 0 {
            continue;
        }
        checks += 1;

        // Snapshot the live zones once, so the pair loop does not re-borrow.
        let mut zones: Vec<(u8, Vec<[f32; 2]>)> = Vec::new();
        for &entity in &engine.player_entities {
            let Ok(state) = engine.world.get::<&PlayerState>(entity) else {
                continue;
            };
            if !state.alive {
                continue;
            }
            let id = state.id;
            drop(state);
            let Ok(zone) = engine.world.get::<&Zone>(entity) else {
                continue;
            };
            if zone.points.len() >= 3 {
                zones.push((id, zone.points.clone()));
            }
        }

        let mut tick_had_overlap = false;
        for i in 0..zones.len() {
            for j in (i + 1)..zones.len() {
                total_pairs += 1;
                let area = overlap_area(&zones[i].1, &zones[j].1, samples_n);
                if area <= 0.0 {
                    continue;
                }
                overlapping_pairs += 1;
                tick_had_overlap = true;
                let smaller = polygon_area(&zones[i].1).min(polygon_area(&zones[j].1));
                let frac = if smaller > 0.0 { area / smaller } else { 0.0 };
                if area > worst_area {
                    worst_area = area;
                    worst_frac = frac;
                    worst_desc = format!(
                        "tick {tick}: zone {} ({} pts) x zone {} ({} pts)",
                        zones[i].0,
                        zones[i].1.len(),
                        zones[j].0,
                        zones[j].1.len()
                    );
                }
            }
        }
        if tick_had_overlap {
            ticks_with_overlap += 1;
        }
    }

    println!("\n=== zone overlap probe ===");
    println!("bots={bots} ticks={ticks} sampled every {every} ticks ({checks} checks)");
    println!(
        "checks with at least one overlapping pair: {ticks_with_overlap}/{checks} ({:.1}%)",
        100.0 * ticks_with_overlap as f32 / checks.max(1) as f32
    );
    println!(
        "overlapping pairs: {overlapping_pairs}/{total_pairs} ({:.2}%)",
        100.0 * overlapping_pairs as f32 / total_pairs.max(1) as f32
    );
    println!(
        "worst overlap: {:.2} units^2 ({:.1}% of the smaller zone) - {}",
        worst_area,
        100.0 * worst_frac,
        if worst_desc.is_empty() { "none" } else { &worst_desc }
    );
}

// ---------------------------------------------------------------------------
// Temporary instrumentation for the cut-gap hypothesis. Called from
// `GameEngine::cut_other_zones` under #[cfg(test)] only.
// ---------------------------------------------------------------------------

use std::cell::RefCell;

#[derive(Default)]
pub struct CutStats {
    /// Off unless `zone_cut_gap_probe` turns it on. The hook samples a 40x40
    /// grid per cut attempt, which is fine for one diagnostic run and pure
    /// waste in the 237 tests that share this build.
    pub enabled: bool,
    pub attempts: usize,
    /// Victim polygon genuinely overlaps the capturer's *new* zone polygon.
    pub overlapped: usize,
    /// ...and the cut returned None, or a polygon identical to the original.
    pub overlapped_but_no_cut: usize,
    /// ...and the capturer's trail never touched the victim polygon at all.
    pub no_cut_and_trail_missed_victim: usize,
}

thread_local! {
    pub static CUT_STATS: RefCell<CutStats> = RefCell::new(CutStats::default());
}

fn segments_cross(a: &[[f32; 2]], b: &[[f32; 2]]) -> bool {
    fn ccw(p: [f32; 2], q: [f32; 2], r: [f32; 2]) -> f32 {
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    }
    for i in 0..a.len().saturating_sub(1) {
        for j in 0..b.len() {
            let (p1, p2) = (a[i], a[i + 1]);
            let (p3, p4) = (b[j], b[(j + 1) % b.len()]);
            let d1 = ccw(p3, p4, p1);
            let d2 = ccw(p3, p4, p2);
            let d3 = ccw(p1, p2, p3);
            let d4 = ccw(p1, p2, p4);
            if ((d1 > 0.0) != (d2 > 0.0)) && ((d3 > 0.0) != (d4 > 0.0)) {
                return true;
            }
        }
    }
    false
}

fn polys_equal(a: &[[f32; 2]], b: &[[f32; 2]]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter()
        .zip(b.iter())
        .all(|(p, q)| (p[0] - q[0]).abs() < 1e-4 && (p[1] - q[1]).abs() < 1e-4)
}

pub fn record_cut_attempt(
    victim_poly: &[[f32; 2]],
    trail: &[[f32; 2]],
    capturer_zone: &[[f32; 2]],
    cut_result: &Option<Vec<[f32; 2]>>,
) {
    if !CUT_STATS.with(|s| s.borrow().enabled) {
        return;
    }
    let overlap = overlap_area(victim_poly, capturer_zone, 40);
    let cut_applied = match cut_result {
        None => false,
        Some(new_poly) => new_poly.len() < 3 || !polys_equal(new_poly, victim_poly),
    };
    let trail_missed = !segments_cross(trail, victim_poly)
        && !trail.iter().any(|p| point_in_polygon(p[0], p[1], victim_poly));

    CUT_STATS.with(|s| {
        let mut s = s.borrow_mut();
        s.attempts += 1;
        if overlap > 0.0 {
            s.overlapped += 1;
            if !cut_applied {
                s.overlapped_but_no_cut += 1;
                if trail_missed {
                    s.no_cut_and_trail_missed_victim += 1;
                }
            }
        }
    });
}

#[test]
#[ignore = "diagnostic probe; run explicitly with --ignored --nocapture"]
fn zone_cut_gap_probe() {
    let ticks = env_usize("PROBE_TICKS", 20_000);
    let bots = env_usize("PROBE_BOTS", 8);
    let dt = env_usize("PROBE_DT_MS", 17) as f32 / 1000.0;

    CUT_STATS.with(|s| s.borrow_mut().enabled = true);

    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }
    for _ in 0..ticks {
        engine.tick(dt);
    }

    CUT_STATS.with(|s| {
        let s = s.borrow();
        println!("\n=== zone cut gap probe ===");
        println!("bots={bots} ticks={ticks}");
        println!("cut attempts (capturer x living victim): {}", s.attempts);
        println!(
            "  victim polygon overlapped the capturer's new zone: {} ({:.1}% of attempts)",
            s.overlapped,
            100.0 * s.overlapped as f32 / s.attempts.max(1) as f32
        );
        println!(
            "  ...and no cut was applied: {} ({:.1}% of overlapping attempts)",
            s.overlapped_but_no_cut,
            100.0 * s.overlapped_but_no_cut as f32 / s.overlapped.max(1) as f32
        );
        println!(
            "  ...of those, the trail never touched the victim polygon: {} ({:.1}%)",
            s.no_cut_and_trail_missed_victim,
            100.0 * s.no_cut_and_trail_missed_victim as f32 / s.overlapped_but_no_cut.max(1) as f32
        );
    });
}

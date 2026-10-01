//! Headless tick profiler for the intermittent-stall investigation.
//! See `docs/PERF-DEBUG.md`.
//!
//! Test-only: compiled out of the WASM build entirely, and needs crate-internal
//! access that the public `Game` wrapper does not expose.
//!
//! ```bash
//! PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
//!     -- --ignored --nocapture tick_probe
//! ```

use crate::components::PlayerState;
use crate::engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;
use std::time::Instant;

const SAMPLE: usize = 500;

fn env_usize(key: &str, default: usize) -> usize {
    std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

/// One sampled observation of the state the hypotheses care about.
struct Sample {
    tick: usize,
    max_zone: usize,
    max_trail: usize,
    trail_index_entries: usize,
    /// Worst single cell. H-A predicts this climbs to ~16 per straight pass
    /// because a collinear extension re-registers the same segment on every
    /// movement sample.
    max_cell_entries: usize,
    /// Keys retained for cleanup; inflated by the same duplication.
    cleanup_keys: usize,
    /// Mean tick time over the window ending at this sample, in microseconds —
    /// so cost can be correlated against the counters above.
    tick_us: u128,
}

#[test]
#[ignore = "profiling probe; run explicitly with --ignored --nocapture"]
fn tick_probe() {
    let ticks = env_usize("PROBE_TICKS", 30_000);
    let bots = env_usize("PROBE_BOTS", 5);

    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }

    // Configurable, because the iPad capture shows `dt` pinned at the
    // `Math.min(pendingDt, 0.05)` ceiling while tick cost climbs from 1ms to
    // 46ms. If cost per tick rises faster than dt does, a slow device enters a
    // feedback loop: late frame -> larger dt -> longer movement step -> more
    // cells rasterised and collision-checked -> later frame.
    let dt = env_usize("PROBE_DT_MS", 17) as f32 / 1000.0;
    let mut durations_us: Vec<u128> = Vec::with_capacity(ticks);
    let mut respawn_us: Vec<u128> = Vec::new();
    let mut samples: Vec<Sample> = Vec::new();

    println!(
        "\nrunning {ticks} ticks with {bots} bots at dt={:.1}ms ({:.0}s of game time)\n",
        dt * 1000.0,
        ticks as f32 * dt
    );

    for t in 0..ticks {
        // Long straight runs with occasional right-angle turns — a human
        // driving out from their zone. A sine wave (the previous driver) turns
        // constantly, which forces a new waypoint every sample and therefore
        // never exercises the collinear-extension path that H-A is about.
        const LEG_TICKS: usize = 150; // 2.5s at 60Hz ≈ 20 world units
        let leg = t / LEG_TICKS;
        engine.set_target_angle((leg % 4) as f32 * std::f32::consts::FRAC_PI_2);

        let human_alive = engine
            .player_entities
            .first()
            .and_then(|&e| engine.world.get::<&PlayerState>(e).ok().map(|s| s.alive))
            .unwrap_or(false);
        if !human_alive {
            // Timed separately: respawn runs Grid::spawn_position_where, one
            // distance transform over the grid plus a scan. Neither probe was
            // measuring it.
            let r = Instant::now();
            engine.respawn();
            respawn_us.push(r.elapsed().as_micros());
        }

        let start = Instant::now();
        engine.tick(dt);
        // Take each zone's update the way the worker does every frame, so a
        // zone is re-sent only when it changed or its turn in the re-offer
        // comes round. Left untaken, every flag stays up and every polygon is
        // copied out on every tick, which no real game does.
        for idx in 0..engine.player_entities.len() {
            engine.consume_zone_dirty(idx);
        }
        durations_us.push(start.elapsed().as_micros());

        if t % SAMPLE == 0 {
            let mut s = observe(t, &engine);
            // Mean tick cost over the window just ended, so cost lines up with
            // the counters sampled at the same moment.
            let from = durations_us.len().saturating_sub(SAMPLE);
            let window = &durations_us[from..];
            s.tick_us = if window.is_empty() {
                0
            } else {
                window.iter().sum::<u128>() / window.len() as u128
            };
            samples.push(s);
        }
    }

    if !respawn_us.is_empty() {
        let mut r = respawn_us.clone();
        r.sort_unstable();
        let pick = |p: f64| r[((r.len() as f64 * p) as usize).min(r.len() - 1)];
        println!(
            "\nrespawn() — {} calls, us: median {} p90 {} p99 {} MAX {}",
            r.len(),
            pick(0.50),
            pick(0.90),
            pick(0.99),
            r[r.len() - 1]
        );
        println!(
            "  respawns over the 16.7ms frame budget: {}",
            respawn_us.iter().filter(|&&d| d > 16_667).count()
        );
    }

    report(&durations_us, &samples);

    // Phase split. The browser can only see `tick()` as one opaque block; this
    // says which quarter of it the 40ms on the iPad is actually in.
    let ph = &engine.phase;
    let total = (ph.bots + ph.entities + ph.collisions + ph.render).max(1);
    let pct = |v: u128| (v as f64) * 100.0 / (total as f64);
    let per = |v: u128| (v as f64) / (ticks as f64) / 1000.0;
    println!("\nphase split over {ticks} ticks (us/tick, share of tick):");
    println!("  tick_bots            {:8.1}us  {:5.1}%", per(ph.bots), pct(ph.bots));
    println!("  tick_entity loop     {:8.1}us  {:5.1}%", per(ph.entities), pct(ph.entities));
    println!("  check_trail_collisions{:7.1}us  {:5.1}%", per(ph.collisions), pct(ph.collisions));
    println!("  update_render_buffer {:8.1}us  {:5.1}%", per(ph.render), pct(ph.render));
}

fn observe(tick: usize, engine: &GameEngine) -> Sample {
    let mut max_zone = 0usize;
    for zone in engine.world.query::<&Zone>().iter() {
        max_zone = max_zone.max(zone.points.len());
    }

    let mut max_trail = 0usize;
    for trail in engine.world.query::<&Trail>().iter() {
        max_trail = max_trail.max(trail.points.len());
    }

    let mut trail_index_entries = 0usize;
    let mut max_cell_entries = 0usize;
    for row in 0..engine.grid.size {
        for col in 0..engine.grid.size {
            let n = engine.grid.trail_segments_at(col, row).len();
            trail_index_entries += n;
            max_cell_entries = max_cell_entries.max(n);
        }
    }

    Sample {
        tick,
        max_zone,
        max_trail,
        trail_index_entries,
        max_cell_entries,
        cleanup_keys: engine.grid.trail_cleanup_key_count(),
        tick_us: 0,
    }
}

fn report(durations_us: &[u128], samples: &[Sample]) {
    let mut sorted = durations_us.to_vec();
    sorted.sort_unstable();
    let pct = |p: f64| sorted[((sorted.len() as f64 * p) as usize).min(sorted.len() - 1)];
    let total: u128 = durations_us.iter().sum();

    println!("tick time (us)");
    println!("  median {:>9}", pct(0.50));
    println!("  p90    {:>9}", pct(0.90));
    println!("  p99    {:>9}", pct(0.99));
    println!("  p99.9  {:>9}", pct(0.999));
    println!("  max    {:>9}", sorted[sorted.len() - 1]);
    println!("  mean   {:>9}", total / durations_us.len() as u128);

    // 16667us is the 60fps budget for one tick.
    let over_budget = durations_us.iter().filter(|&&d| d > 16_667).count();
    let stalled = durations_us.iter().filter(|&&d| d > 66_668).count();
    println!("\n  ticks over 16.7ms (misses 60fps): {over_budget}");
    println!("  ticks over 66.7ms (visibly stalled): {stalled}");

    let mut worst: Vec<(usize, u128)> = durations_us.iter().copied().enumerate().collect();
    worst.sort_by_key(|&(_, d)| std::cmp::Reverse(d));
    println!("\n  worst ticks (index: us):");
    for (i, d) in worst.iter().take(10) {
        println!("    {i:>7}: {d}");
    }

    println!("\ngrowth samples");
    println!(
        "  {:>7} {:>9} {:>10} {:>12} {:>9} {:>12} {:>9}",
        "tick", "max_zone", "max_trail", "trail_idx", "maxCell", "cleanupKeys", "tick_us"
    );
    for s in samples {
        println!(
            "  {:>7} {:>9} {:>10} {:>12} {:>9} {:>12} {:>9}",
            s.tick,
            s.max_zone,
            s.max_trail,
            s.trail_index_entries,
            s.max_cell_entries,
            s.cleanup_keys,
            s.tick_us
        );
    }
}

/// Equivalence check for the `update_render_buffer` rewrite.
///
/// The groove pass feeds rendering, and the Rust test suite does not cover it,
/// so a 56x speed-up there could just as easily be a 56x-faster wrong answer.
/// This runs a deterministic game and checksums every buffer the renderer reads,
/// so the optimised and original versions can be compared digit for digit.
#[test]
#[ignore = "run explicitly; compare the printed checksum across code versions"]
fn render_buffer_checksum() {
    let bots = env_usize("PROBE_BOTS", 20);
    let ticks = env_usize("PROBE_TICKS", 2000);
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    for _ in 0..bots {
        engine.add_bot();
    }

    // FNV-1a over the raw bits of every float, so NaN placement and ordering
    // both count. Sensitive to any difference at all.
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let feed = |v: f32, h: &mut u64| {
        for b in v.to_bits().to_le_bytes() {
            *h ^= b as u64;
            *h = h.wrapping_mul(0x100_0000_01b3);
        }
    };

    let mut groove_floats = 0usize;
    for t in 0..ticks {
        const LEG_TICKS: usize = 150;
        let leg = t / LEG_TICKS;
        engine.set_target_angle((leg % 4) as f32 * std::f32::consts::FRAC_PI_2);
        engine.tick(1.0 / 60.0);

        for v in &engine.render_buf.players {
            feed(*v, &mut h);
        }
        for buf in &engine.render_buf.trail_buffers {
            for v in buf {
                feed(*v, &mut h);
            }
        }
        for buf in &engine.render_buf.groove_buffers {
            groove_floats += buf.len();
            for v in buf {
                feed(*v, &mut h);
            }
        }
        for buf in &engine.render_buf.zone_buffers {
            for v in buf {
                feed(*v, &mut h);
            }
        }
        for v in engine.render_buf.collectibles.iter().chain(&engine.render_buf.collect_events) {
            feed(*v, &mut h);
        }
    }

    println!("\nrender_buffer_checksum bots={bots} ticks={ticks}");
    println!("  groove floats produced: {groove_floats}");
    println!("  CHECKSUM: {h:016x}");
    assert!(groove_floats > 0, "groove pass produced nothing — the test would be vacuous");
}

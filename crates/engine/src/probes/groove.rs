//! What does the groove ribbon do while a player drives straight across
//! somebody else's zone?
//!
//! The reported defect is that the growing tip of the groove blinks. The cause
//! is not in the groove buffer but in the rule the renderer used to turn it
//! into a ribbon: it tapered the width to zero at a run's first and last point,
//! to fake an end cap aligned with the zone boundary. A run that is still
//! growing ends at the player's head, not at a boundary — and the head point is
//! dropped from the trail buffer on every frame where it coincides with the
//! last committed waypoint, which at 8 units/s and a 0.3-unit sample distance
//! is every second or third frame. On those frames the taper moves from the
//! head back onto the previous point and the *whole crossing* becomes one long
//! wedge.
//!
//! This probe drives that crossing and reports, per tick, the ribbon area the
//! old rule and the new rule each produce from the same buffer. Area is the
//! honest measure: it is what the eye integrates, and it should only ever grow
//! by about one tick of travel.
//!
//! ```bash
//! PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
//!     -- --ignored --nocapture groove_tip_probe
//! ```

use crate::components::{PlayerState, Steering, Transform};
use crate::engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};
use crate::territory::zone::Zone;

/// `GROOVE_HALF_WIDTH` in `web/src/features/trails/trail-render.ts`.
const HALF_WIDTH: f32 = 0.5 / (1.0 - 0.3 * 0.5);

/// Replace one bot's zone with an axis-aligned rectangle, so the crossing is a
/// known straight line rather than whatever the simulation happened to grow.
fn set_rect_zone(engine: &mut GameEngine, idx: usize, x0: f32, y0: f32, x1: f32, y1: f32) {
    let entity = engine.player_entities[idx];
    let mut zone = engine.world.get::<&mut Zone>(entity).unwrap();
    zone.points = vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    zone.head = [(x0 + x1) * 0.5, (y0 + y1) * 0.5];
    zone.area = (x1 - x0) * (y1 - y0);
}

/// Split a groove buffer into runs of `(x, y)`.
fn runs(buf: &[f32]) -> Vec<Vec<(f32, f32)>> {
    let mut out = Vec::new();
    let mut cur = Vec::new();
    let mut i = 0;
    while i + 3 < buf.len() {
        if buf[i].is_nan() {
            if !cur.is_empty() {
                out.push(std::mem::take(&mut cur));
            }
        } else {
            cur.push((buf[i], buf[i + 1]));
        }
        i += 4;
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

/// Trapezoidal area of a ribbon whose half-width at point `j` of `n` is `w(j, n)`.
fn ribbon_area(run: &[(f32, f32)], w: impl Fn(usize, usize) -> f32) -> f32 {
    let n = run.len();
    let mut area = 0.0;
    for j in 0..n.saturating_sub(1) {
        let (ax, ay) = run[j];
        let (bx, by) = run[j + 1];
        let len = ((bx - ax).powi(2) + (by - ay).powi(2)).sqrt();
        area += (w(j, n) + w(j + 1, n)) * len;
    }
    area
}

#[test]
#[ignore = "diagnostic probe; run explicitly with --ignored --nocapture"]
fn groove_tip_probe() {
    let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
    engine.add_bot();

    // Human is player index 0. Park the foreign rectangle straight ahead of it,
    // far enough out that the trail has left its own zone first.
    let (hx, hy) = {
        let t = engine
            .world
            .get::<&Transform>(engine.player_entities[0])
            .unwrap();
        (t.x, t.y)
    };
    set_rect_zone(&mut engine, 1, hx + 12.0, hy - 10.0, hx + 40.0, hy + 10.0);

    {
        let entity = engine.player_entities[0];
        let mut transform = engine.world.get::<&mut Transform>(entity).unwrap();
        transform.angle = 0.0;
        drop(transform);
        let mut steering = engine.world.get::<&mut Steering>(entity).unwrap();
        steering.target_angle = 0.0;
        steering.moving = true;
    }

    let dt = 0.017f32;
    // PLAYER_SPEED * dt, doubled for slack — the most a run can legitimately grow.
    let travel = 8.0 * dt;
    let budget = travel * HALF_WIDTH * 2.0;

    let mut prev_old = -1.0f32;
    let mut prev_new = -1.0f32;
    let mut worst_old = 0.0f32;
    let mut worst_new = 0.0f32;
    let mut jumps_old = 0usize;
    let mut jumps_new = 0usize;
    let mut samples = 0usize;

    println!("\n=== groove tip probe ===");
    println!("tick   pts  old_area  d(old)   new_area  d(new)");

    for tick in 0..260 {
        engine.set_target_angle(0.0);
        engine.tick(dt);

        let alive = engine
            .world
            .get::<&PlayerState>(engine.player_entities[0])
            .map(|s| s.alive)
            .unwrap_or(false);
        if !alive {
            println!("player died at tick {tick}");
            break;
        }

        let groove = engine.render_buf.groove_data(0).to_vec();
        let rs = runs(&groove);
        let Some(last) = rs.last() else { continue };

        // The rule that shipped: zero width at the first and last point of a run.
        let area_old =
            ribbon_area(last, |j, n| if j == 0 || j + 1 == n { 0.0 } else { HALF_WIDTH });
        // The rule now: one width everywhere, the cap comes from the edge normal.
        let area_new = ribbon_area(last, |_, _| HALF_WIDTH);

        if prev_old >= 0.0 {
            // A run may only grow by one tick of travel. Anything more is the
            // ribbon changing shape under a still camera — the flicker.
            let d_old = (area_old - prev_old).abs();
            let d_new = (area_new - prev_new).abs();
            worst_old = worst_old.max(d_old);
            worst_new = worst_new.max(d_new);
            if d_old > budget {
                jumps_old += 1;
            }
            if d_new > budget {
                jumps_new += 1;
            }
            samples += 1;
            if tick % 20 == 0 {
                println!(
                    "{tick:4}  {:4}  {area_old:8.2}  {d_old:6.2}   {area_new:8.2}  {d_new:6.2}",
                    last.len()
                );
            }
        }
        prev_old = area_old;
        prev_new = area_new;
    }

    println!("\nframes compared: {samples}, per-frame area budget {budget:.3} units^2");
    println!("old taper rule:    {jumps_old} frames over budget, worst jump {worst_old:.2} units^2");
    println!("new constant rule: {jumps_new} frames over budget, worst jump {worst_new:.2} units^2");
}

//! Seeded bot steering: choose a departure, drive out, then curl home with a
//! different reach and curvature each excursion. Nearby ray hits can interrupt
//! expansion; escaping a clipped trail and wall avoidance take priority.
//! Every steering choice made outside home avoids the bot's own trail.

pub(crate) mod hunting;

use crate::engine::{PLAYER_SPEED, ROTATE_SPEED};
use crate::field::Field;
use crate::geometry;
use crate::trail::Trail;
use std::f32::consts::{PI, TAU};

const ENCLOSE_AFTER_TIMID: f32 = 4.0;
const ENCLOSE_AFTER_BOLD: f32 = 9.0;
const TURN_RATE_TIMID: f32 = 3.2;
const TURN_RATE_BOLD: f32 = 2.0;
const EXCURSION_JITTER: f32 = 0.4;
/// How far ahead the loop curve is checked against the bot's own trail.
const TRAIL_LOOKAHEAD: f32 = 3.0;
/// Nearest home points tried when choosing a trail-clear route back.
const HOME_CANDIDATES: usize = 8;
const PREDICT_STEP: f32 = 0.05;
const PREDICT_STEPS: usize = 40;

/// A bounded, smoothly changing curve, sampled once per excursion. Keeping
/// both rates positive preserves a single turn direction and compact loops.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(default)]
struct LoopShape {
    start_rate: f32,
    end_rate: f32,
    sweep: f32,
    curling: bool,
    home_ray: f32,
    wall_margin: f32,
}

impl Default for LoopShape {
    fn default() -> Self {
        Self {
            start_rate: 2.6,
            end_rate: 2.6,
            sweep: 0.0,
            curling: false,
            home_ray: 14.0,
            wall_margin: 0.15,
        }
    }
}

/// Bot AI component — attached to bot entities.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct BotAI {
    pub seed: u32,
    pub respawn_timer: f32,

    /// 0 = timid, 1 = bold. Fixed per bot, drawn from its seed. Sets how far it
    /// ventures before turning back. Curvature also has independent variation.
    #[serde(default)]
    pub boldness: f32,

    /// Currently running for home because its trail was clipped.
    pub escaping: bool,

    #[serde(default)]
    pub(crate) hunt: hunting::Hunting,
    /// The loop plan was abandoned — after a hunt, or because it would cross
    /// the bot's own trail. Head home by a trail-clear route instead.
    #[serde(default)]
    returning: bool,
    /// Debug waypoints: where the loop is planned to start curling, and the
    /// point currently steered at (home, a hunt, or an escape). Each clears
    /// once reached or abandoned. Read only by `GameEngine::bot_waypoints`.
    #[serde(default)]
    turn_point: Option<[f32; 2]>,
    #[serde(default)]
    target_point: Option<[f32; 2]>,

    // -- Enclosure --
    /// Which way this loop curls: +1 or -1. Random when home is behind us,
    /// otherwise biased by geometry toward the nearby side of home.
    #[serde(default)]
    pub loop_turn: f32,
    /// Heading advanced by the excursion curve, independent of steering lag.
    #[serde(default)]
    pub loop_angle: f32,
    /// Has `loop_turn`/`loop_angle` been set for the current excursion?
    #[serde(default)]
    pub loop_armed: bool,
    /// Counts excursions, so each one can jitter its reach differently.
    #[serde(default)]
    pub loop_seq: u32,
    /// This excursion's distance from departure before curling home.
    #[serde(default)]
    pub enclose_at: f32,
    #[serde(default)]
    shape: LoopShape,
    /// Chosen once per crossing of home; never re-rolled every frame.
    #[serde(default)]
    inside_heading: Option<f32>,
    #[serde(default)]
    departure_seq: u32,
    #[serde(default = "fresh_spawn")]
    fresh_spawn: bool,
}

impl BotAI {
    pub fn new(seed: u32) -> Self {
        let boldness = cheap_random(seed, 7);
        Self {
            seed,
            respawn_timer: -1.0,
            boldness,
            escaping: false,
            hunt: hunting::Hunting::default(),
            returning: false,
            turn_point: None,
            target_point: None,
            loop_turn: 1.0,
            loop_angle: 0.0,
            loop_armed: false,
            loop_seq: 0,
            enclose_at: lerp(ENCLOSE_AFTER_TIMID, ENCLOSE_AFTER_BOLD, boldness),
            shape: LoopShape::default(),
            inside_heading: None,
            departure_seq: 0,
            fresh_spawn: true,
        }
    }

    /// Separate channels avoid coupling reach, handedness and curvature to
    /// the same random draw. Sampling depends on decisions, not tick count.
    fn sample(&self, sequence: u32, channel: u32) -> f32 {
        cheap_random(self.seed ^ channel.wrapping_mul(0x9E37_79B9), sequence)
    }

    /// An active, bounded attack on an enemy trail, regardless of territory.
    pub fn is_hunting(&self) -> bool {
        self.hunt.active()
    }

    /// Forget the current excursion — on respawn, or on re-entering the zone.
    pub fn reset_navigation(&mut self) {
        self.escaping = false;
        self.returning = false;
        self.turn_point = None;
        self.target_point = None;
        self.hunt.cancel();
        self.loop_armed = false;
        self.inside_heading = None;
    }

    /// A hunt steered this tick. Keep the loop heading in sync with the
    /// actual one; an attack made outside home ends the excursion's loop.
    pub fn note_hunt(&mut self, angle: f32, outside_zone: bool) {
        self.loop_angle = angle;
        self.returning |= outside_zone;
        self.target_point = self.hunt.point();
        if outside_zone {
            self.turn_point = None;
        }
    }

    /// Debug waypoints: `[planned turn, current target]`.
    pub fn waypoints(&self) -> [Option<[f32; 2]>; 2] {
        [self.turn_point, self.target_point]
    }

    pub fn respawn_delay(&self) -> f32 {
        lerp(1.5, 2.5, self.sample(self.departure_seq, 10))
    }

    pub fn reset_for_respawn(&mut self) {
        self.reset_navigation();
        self.fresh_spawn = true;
        self.hunt = hunting::Hunting::default();
    }

    // -----------------------------------------------------------------------
    // Enclosure: drive out, then curl back into your own territory
    // -----------------------------------------------------------------------

    /// Steering for a bot that is outside its own zone. Returns a heading.
    ///
    /// Three cases, in priority order:
    ///
    /// 1. **Dying** — something clipped this bot's trail and a grace timer is
    ///    running. Head straight at the nearest point of its own zone; getting
    ///    inside before the timer expires cancels the death and banks whatever
    ///    the loop enclosed.
    /// 2. **Zone in sight** — a forward ray reaches its own boundary. Dive in
    ///    and take the capture rather than keep drawing.
    /// 3. **Returning** — after a hunt, or when the loop would cross its own
    ///    trail, head for the nearest home point reachable without crossing it.
    /// 4. **Otherwise** — straight until reaching the sampled departure distance,
    ///    then a smoothly varying turn toward home until the arc closes.
    // Eleven arguments is a real smell — the bot's view of the world wants to
    // be one context struct. That is a change to the bot's interface, left for
    // its own piece of work rather than folded into the warning cleanup.
    #[allow(clippy::too_many_arguments)]
    pub fn steer_outside(
        &mut self,
        dt: f32,
        x: f32,
        y: f32,
        angle: f32,
        trail: &Trail,
        zone_points: &[[f32; 2]],
        zone_cx: f32,
        zone_cy: f32,
        is_dying: bool,
        field: &Field,
    ) -> f32 {
        self.hunt.cancel();
        self.target_point = None;
        // 1. Dying — run for the nearest piece of home.
        if is_dying {
            self.escaping = true;
            let target = if zone_points.len() >= 3 {
                let (_, p) = geometry::closest_edge_projection([x, y], zone_points);
                (p[0], p[1])
            } else {
                (zone_cx, zone_cy)
            };
            self.loop_armed = false;
            self.turn_point = None;
            self.target_point = Some([target.0, target.1]);
            return (target.1 - y).atan2(target.0 - x);
        }
        self.escaping = false;

        let extent = match trail.points.first().copied() {
            Some((sx, sy)) => ((x - sx).powi(2) + (y - sy).powi(2)).sqrt(),
            None => 0.0,
        };

        // Sample a new plan once on leaving home. Independent draws allow
        // long narrow loops, short broad loops, and asymmetric curves.
        if !self.loop_armed {
            self.loop_armed = true;
            self.inside_heading = None;
            self.loop_seq = self.loop_seq.wrapping_add(1);
            let jitter = 1.0 + (self.sample(self.loop_seq, 1) * 2.0 - 1.0) * EXCURSION_JITTER;
            self.enclose_at = lerp(ENCLOSE_AFTER_TIMID, ENCLOSE_AFTER_BOLD, self.boldness) * jitter;
            let tightness = 0.5 * self.boldness + 0.5 * self.sample(0, 2);
            let rate = lerp(TURN_RATE_TIMID, TURN_RATE_BOLD, tightness);
            self.shape = LoopShape {
                start_rate: rate * lerp(0.75, 1.25, self.sample(self.loop_seq, 3)),
                end_rate: rate * lerp(0.7, 1.35, self.sample(self.loop_seq, 4)),
                sweep: 0.0,
                curling: false,
                home_ray: lerp(10.0, 18.0, self.sample(self.loop_seq, 5)),
                wall_margin: lerp(0.12, 0.18, self.sample(self.loop_seq, 6)),
            };
            self.loop_angle = angle;
            let to_home = (zone_cy - y).atan2(zone_cx - x);
            let side = (to_home - angle).sin();
            // Either turn is reasonable when heading directly away from home.
            // Do not let tiny floating-point differences choose every loop's side.
            self.loop_turn = if side.abs() < 0.35 {
                if self.sample(self.loop_seq, 7) < 0.5 {
                    -1.0
                } else {
                    1.0
                }
            } else {
                side.signum()
            };
            let reach = (self.enclose_at - extent).max(0.0);
            self.turn_point = Some([x + angle.cos() * reach, y + angle.sin() * reach]);
        }

        // 2. Own zone straight ahead — go bank the capture.
        if zone_points.len() >= 3 {
            let end = [
                x + angle.cos() * self.shape.home_ray,
                y + angle.sin() * self.shape.home_ray,
            ];
            if let Some((hit, _)) = geometry::segment_polygon_intersection([x, y], end, zone_points)
            {
                if route_clear(trail, [x, y], angle, hit) {
                    self.target_point = Some(hit);
                    return (hit[1] - y).atan2(hit[0] - x);
                }
            }
        }

        // 3. Loop abandoned — take the nearest clear way home.
        if self.returning {
            self.turn_point = None;
            if let Some((heading, point)) = home_heading(trail, [x, y], angle, zone_points) {
                self.target_point = Some(point);
                return heading;
            }
        }

        // Once curling starts, keep closing even when distance from the
        // departure falls below the threshold again.
        let heading = if !self.shape.curling && extent < self.enclose_at {
            self.loop_angle = angle;
            self.avoid_walls(x, y, angle, field)
        } else {
            self.shape.curling = true;
            self.turn_point = None;
            let progress = (self.shape.sweep / PI).clamp(0.0, 1.0);
            let smooth = progress * progress * (3.0 - 2.0 * progress);
            let turn = lerp(self.shape.start_rate, self.shape.end_rate, smooth) * dt;
            self.shape.sweep += turn;
            self.loop_angle += self.loop_turn * turn;
            self.avoid_walls(x, y, self.loop_angle, field)
        };

        // 4. The loop or a wall turn would cut our own trail — go home instead.
        let ahead = [
            x + heading.cos() * TRAIL_LOOKAHEAD,
            y + heading.sin() * TRAIL_LOOKAHEAD,
        ];
        if !route_clear(trail, [x, y], angle, ahead) {
            self.returning = true;
            self.turn_point = None;
            if let Some((home, point)) = home_heading(trail, [x, y], angle, zone_points) {
                self.target_point = Some(point);
                return home;
            }
        }
        heading
    }

    /// Choose a new exit heading once after capturing. Hold it while crossing
    /// home so the bot travels purposefully instead of wobbling every tick.
    pub fn steer_inside(&mut self, x: f32, y: f32, angle: f32, field: &Field) -> f32 {
        self.loop_armed = false;
        self.escaping = false;
        self.returning = false;
        self.turn_point = None;
        self.target_point = None;
        let heading = match self.inside_heading {
            Some(heading) => heading,
            None => {
                self.departure_seq = self.departure_seq.wrapping_add(1);
                let choice = self.sample(self.departure_seq, 8);
                let heading = if self.fresh_spawn {
                    self.fresh_spawn = false;
                    choice * TAU
                } else {
                    angle + lerp(-1.1, 1.1, choice)
                };
                self.inside_heading = Some(heading);
                self.shape.wall_margin = lerp(0.12, 0.18, self.sample(self.departure_seq, 9));
                heading
            }
        };
        self.avoid_walls(x, y, heading, field)
    }

    /// Near the edge, head straight away from it. The edge no longer kills,
    /// but a bot pinned against it slides along the wall instead of closing
    /// its loop, so it still turns back well before reaching it.
    ///
    /// The margin varies from 12–18% of the field's inradius per plan.
    /// Wall normals remain authoritative, including at corners.
    fn avoid_walls(&self, x: f32, y: f32, angle: f32, field: &Field) -> f32 {
        let margin = field.inradius() * self.shape.wall_margin;
        match field.away_from_edge(x, y, margin) {
            Some(v) => v[1].atan2(v[0]),
            None => angle,
        }
    }
}

// ---------------------------------------------------------------------------
// Public utilities
// ---------------------------------------------------------------------------

/// Compute zone centroid from polygon points.
pub fn zone_centroid(points: &[[f32; 2]]) -> (f32, f32) {
    if points.is_empty() {
        return (0.0, 0.0);
    }
    let mut cx = 0.0f32;
    let mut cy = 0.0f32;
    for p in points {
        cx += p[0];
        cy += p[1];
    }
    let n = points.len() as f32;
    (cx / n, cy / n)
}

/// Replay the engine's smoothed turn from `angle` toward `target` and report
/// whether that path stays off the committed trail. The newest committed
/// segment is skipped, matching the engine's self-intersection rule.
pub(crate) fn route_clear(trail: &Trail, from: [f32; 2], angle: f32, target: [f32; 2]) -> bool {
    let checked = &trail.points[..trail.points.len().saturating_sub(1)];
    if checked.len() < 2 {
        return true;
    }
    let crosses = |a: [f32; 2], b: [f32; 2]| {
        checked
            .windows(2)
            .any(|w| geometry::segments_intersect([w[0].0, w[0].1], [w[1].0, w[1].1], a, b))
    };
    let blend = 1.0 - (-ROTATE_SPEED * PREDICT_STEP).exp();
    let step = PLAYER_SPEED * PREDICT_STEP;
    let (mut p, mut a) = (from, angle);
    for _ in 0..PREDICT_STEPS {
        let to = [target[0] - p[0], target[1] - p[1]];
        let diff = (to[1].atan2(to[0]) - a + PI).rem_euclid(TAU) - PI;
        // Once aligned, or arriving, the rest of the way is straight.
        if diff.abs() < 0.02 || to[0].hypot(to[1]) <= step {
            break;
        }
        a += diff * blend;
        let next = [p[0] + a.cos() * step, p[1] + a.sin() * step];
        if crosses(p, next) {
            return false;
        }
        p = next;
    }
    !crosses(p, target)
}

/// Heading toward the nearest point of home reachable without crossing the
/// bot's own trail: the closest boundary projection, then the nearest
/// vertices, with that point. `None` when home is unknown or all are blocked.
fn home_heading(
    trail: &Trail,
    from: [f32; 2],
    angle: f32,
    zone: &[[f32; 2]],
) -> Option<(f32, [f32; 2])> {
    if zone.len() < 3 {
        return None;
    }
    let dist_sq = |p: [f32; 2]| (p[0] - from[0]).powi(2) + (p[1] - from[1]).powi(2);
    let mut nearest = [(f32::MAX, [0.0f32; 2]); HOME_CANDIDATES + 1];
    nearest[0] = {
        let (_, p) = geometry::closest_edge_projection(from, zone);
        (dist_sq(p), p)
    };
    // Keep the closest vertices in a fixed, sorted array: no allocation.
    for &v in zone {
        let d = dist_sq(v);
        if d >= nearest[HOME_CANDIDATES].0 {
            continue;
        }
        let mut i = HOME_CANDIDATES;
        while i > 1 && nearest[i - 1].0 > d {
            nearest[i] = nearest[i - 1];
            i -= 1;
        }
        nearest[i] = (d, v);
    }
    nearest
        .iter()
        .filter(|(d, _)| *d < f32::MAX)
        .find(|(_, p)| route_clear(trail, from, angle, *p))
        .map(|&(_, p)| ((p[1] - from[1]).atan2(p[0] - from[0]), p))
}

fn fresh_spawn() -> bool {
    true
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t.clamp(0.0, 1.0)
}

/// Cheap deterministic pseudo-random in [0, 1).
fn cheap_random(seed: u32, salt: u32) -> f32 {
    let mut h = seed
        .wrapping_mul(2654435761)
        .wrapping_add(salt.wrapping_mul(2246822519));
    h ^= h >> 16;
    h = h.wrapping_mul(0x45d9f3b);
    h ^= h >> 16;
    (h & 0x00FF_FFFF) as f32 / 16777216.0
}

#[cfg(test)]
mod tests;

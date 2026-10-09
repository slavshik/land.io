//! Seeded bot steering: choose a departure, then drive a two-waypoint loop —
//! out to a turn point, across to a second one, and back home — with a
//! different reach, width and corner each excursion. Nearby ray hits can
//! interrupt expansion; escaping a clipped trail and wall avoidance take
//! priority. Every steering choice made outside home avoids the bot's own trail.

pub(crate) mod hunting;

use crate::engine::{PLAYER_SPEED, ROTATE_SPEED};
use crate::field::Field;
use crate::geometry;
use crate::territory::trail::Trail;
use std::f32::consts::{PI, TAU};

const ENCLOSE_AFTER_TIMID: f32 = 4.0;
const ENCLOSE_AFTER_BOLD: f32 = 9.0;
const EXCURSION_JITTER: f32 = 0.4;
/// A waypoint counts as reached within this distance, or once passed.
const WAYPOINT_ARRIVE: f32 = 1.0;
/// How far ahead the steered heading is checked against the bot's own trail.
const TRAIL_LOOKAHEAD: f32 = 3.0;
/// Nearest home points tried when choosing a trail-clear route back.
const HOME_CANDIDATES: usize = 8;
const PREDICT_STEP: f32 = 0.05;
const PREDICT_STEPS: usize = 40;

/// Per-excursion ranges, sampled once on leaving home.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(default)]
struct LoopShape {
    home_ray: f32,
    wall_margin: f32,
}

impl Default for LoopShape {
    fn default() -> Self {
        Self {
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
    /// ventures before turning. Loop width and corners also vary independently.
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
    /// The point steered at when not following the loop's waypoints: home,
    /// a hunt, or an escape. Debug only; read by `GameEngine::bot_waypoints`.
    #[serde(default)]
    target_point: Option<[f32; 2]>,

    // -- Enclosure --
    /// Which way this loop turns at its first waypoint: +1 or -1. Random when
    /// home is behind us, otherwise toward the nearby side of home.
    #[serde(default)]
    pub loop_turn: f32,
    /// Has the current excursion's plan been sampled?
    #[serde(default)]
    pub loop_armed: bool,
    /// The excursion's two waypoints: straight out, then across.
    #[serde(default)]
    legs: [[f32; 2]; 2],
    /// Index of the waypoint being driven to; 2 once both are reached.
    #[serde(default)]
    leg: u8,
    /// Counts excursions, so each one can jitter its reach differently.
    #[serde(default)]
    pub loop_seq: u32,
    /// This excursion's distance from departure to its first waypoint.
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
            target_point: None,
            loop_turn: 1.0,
            loop_armed: false,
            legs: [[0.0; 2]; 2],
            leg: 0,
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
        self.target_point = None;
        self.hunt.cancel();
        self.loop_armed = false;
        self.inside_heading = None;
    }

    /// A hunt steered this tick. An attack made outside home ends the
    /// excursion's loop; the bot then returns home once it is over.
    pub fn note_hunt(&mut self, outside_zone: bool) {
        self.returning |= outside_zone;
        self.target_point = self.hunt.point();
    }

    /// Loop waypoints still ahead of the bot, in order.
    fn pending_legs(&self) -> impl Iterator<Item = [f32; 2]> + '_ {
        let live = self.loop_armed && !self.returning && !self.escaping;
        self.legs
            .iter()
            .skip(usize::from(self.leg))
            .copied()
            .filter(move |_| live)
    }

    /// Debug waypoints: `[first leg, second leg, current target]`, each
    /// `None` once reached or abandoned.
    pub fn waypoints(&self) -> [Option<[f32; 2]>; 3] {
        let mut legs = self.pending_legs();
        let (a, b) = (legs.next(), legs.next());
        match b {
            Some(_) => [a, b, self.target_point],
            None => [None, a, self.target_point],
        }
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
    // Enclosure: drive out, across, then back into your own territory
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
    /// 4. **Otherwise** — drive to the first waypoint straight ahead, turn
    ///    toward home's side to the second, then return as in case 3.
    // Eleven arguments is a real smell — the bot's view of the world wants to
    // be one context struct. That is a change to the bot's interface, left for
    // its own piece of work rather than folded into the warning cleanup.
    #[allow(clippy::too_many_arguments)]
    pub fn steer_outside(
        &mut self,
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
            self.target_point = Some([target.0, target.1]);
            return (target.1 - y).atan2(target.0 - x);
        }
        self.escaping = false;

        // Sample a new plan once on leaving home. Independent draws allow
        // long narrow loops, short broad loops, and slanted corners.
        if !self.loop_armed {
            self.plan_loop(x, y, angle, zone_cx, zone_cy, field);
        }

        // Advance past reached waypoints. Passing one counts, so steering
        // lag at a corner never makes the bot circle back for it.
        let mut from = trail.points.first().map_or([x, y], |p| [p.0, p.1]);
        if self.leg == 1 {
            from = self.legs[0];
        }
        while let Some(&wp) = self.legs.get(usize::from(self.leg)) {
            let to = [wp[0] - x, wp[1] - y];
            let leg = [wp[0] - from[0], wp[1] - from[1]];
            if to[0].hypot(to[1]) > WAYPOINT_ARRIVE && to[0] * leg[0] + to[1] * leg[1] > 0.0 {
                break;
            }
            from = wp;
            self.leg += 1;
        }
        if usize::from(self.leg) >= self.legs.len() {
            self.returning = true;
        }

        // 2. Own zone straight ahead once the loop has turned — bank it.
        if self.leg >= 1 && zone_points.len() >= 3 {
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

        // 3. Loop done or abandoned — take the nearest clear way home.
        if self.returning {
            if let Some((heading, point)) = home_heading(trail, [x, y], angle, zone_points) {
                self.target_point = Some(point);
                return heading;
            }
        }

        // 4. Drive to the current waypoint.
        let heading = match self.legs.get(usize::from(self.leg)) {
            Some(wp) => (wp[1] - y).atan2(wp[0] - x),
            None => angle,
        };
        let heading = self.avoid_walls(x, y, heading, field);

        // The leg or a wall turn would cut our own trail — go home instead.
        let ahead = [
            x + heading.cos() * TRAIL_LOOKAHEAD,
            y + heading.sin() * TRAIL_LOOKAHEAD,
        ];
        if !route_clear(trail, [x, y], angle, ahead) {
            self.returning = true;
            if let Some((home, point)) = home_heading(trail, [x, y], angle, zone_points) {
                self.target_point = Some(point);
                return home;
            }
        }
        heading
    }

    /// Sample this excursion: reach straight ahead to the first waypoint, then
    /// a corner of 70–110° toward home's side and a leg across to the second.
    /// Waypoints are pulled in from walls, and the turn flips if its side has
    /// no room.
    fn plan_loop(&mut self, x: f32, y: f32, angle: f32, zone_cx: f32, zone_cy: f32, field: &Field) {
        self.loop_armed = true;
        self.inside_heading = None;
        self.leg = 0;
        self.loop_seq = self.loop_seq.wrapping_add(1);
        let jitter = 1.0 + (self.sample(self.loop_seq, 1) * 2.0 - 1.0) * EXCURSION_JITTER;
        self.enclose_at = lerp(ENCLOSE_AFTER_TIMID, ENCLOSE_AFTER_BOLD, self.boldness) * jitter;
        self.shape = LoopShape {
            home_ray: lerp(10.0, 18.0, self.sample(self.loop_seq, 5)),
            wall_margin: lerp(0.12, 0.18, self.sample(self.loop_seq, 6)),
        };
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

        let margin = field.inradius() * self.shape.wall_margin;
        let a = fit_leg(field, margin, [x, y], angle, self.enclose_at);
        let breadth = 0.5 * self.boldness + 0.5 * self.sample(0, 2);
        let width = self.enclose_at * lerp(0.5, 1.2, 0.5 * breadth + 0.5 * self.sample(self.loop_seq, 3));
        let corner = lerp(1.22, 1.92, self.sample(self.loop_seq, 4));
        let turn = self.loop_turn;
        let across = |turn: f32| fit_leg(field, margin, a, angle + turn * corner, width);
        let (b, flip) = (across(turn), across(-turn));
        let len = |p: [f32; 2]| (p[0] - a[0]).hypot(p[1] - a[1]);
        // Prefer home's side; flip only when a wall leaves it much less room.
        let b = if len(b) < 0.5 * width && len(flip) > len(b) {
            self.loop_turn = -turn;
            flip
        } else {
            b
        };
        self.legs = [a, b];
    }

    /// Choose a new exit heading once after capturing. Hold it while crossing
    /// home so the bot travels purposefully instead of wobbling every tick.
    pub fn steer_inside(&mut self, x: f32, y: f32, angle: f32, field: &Field) -> f32 {
        self.loop_armed = false;
        self.escaping = false;
        self.returning = false;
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
        // A wall turning the bot away becomes its way out. Holding a heading
        // into the wall instead turned it back once past the margin, and the
        // smoothed turn joined the two into a circle in place.
        let steered = self.avoid_walls(x, y, heading, field);
        if steered != heading {
            self.inside_heading = Some(steered);
        }
        steered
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

/// The point `length` from `from` along `angle`, shortened until it lies at
/// least `margin` inside the field, and on a concave field until the way
/// there does too. Collapses to `from` when there is no room.
fn fit_leg(field: &Field, margin: f32, from: [f32; 2], angle: f32, length: f32) -> [f32; 2] {
    let (sin, cos) = angle.sin_cos();
    let mut length = length;
    for _ in 0..6 {
        let p = [from[0] + cos * length, from[1] + sin * length];
        let clear = if field.is_concave() {
            // `from` may sit closer to a wall than `margin`: judge the way on.
            field.path_inside(p, p, margin) && field.path_inside(from, p, margin.min(field.depth(from[0], from[1])).max(0.0))
        } else {
            field.contains(p[0], p[1], margin)
        };
        if clear {
            return p;
        }
        length *= 0.6;
    }
    from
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

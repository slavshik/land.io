/// Bot AI: 4-waypoint territorial expansion cycle with A* pathfinding,
/// hunting (chase other players' trails), and evasion (escape to own zone).
///
/// Expansion cycle (when bot enters own zone):
///   1. Exit point (random zone boundary vertex)
///   2. Outside point 1 (wander distance away, NOT in own zone)
///   3. Outside point 2 (wander distance from point 1, NOT in own zone)
///   4. Re-enter point (random zone boundary vertex)
///   A* path computed between each pair of keypoints, avoiding own trail cells.
///
/// Hunting (while outside zone, following path):
///   Cast 3 rays: forward, left, right.
///   If a ray intersects another player's trail → pathfind to intersection + offset.
///   If a ray intersects own trail → recompute path to avoid it.
///
/// Evasion (when dying):
///   Cast extended left/right rays against own zone boundary.
///   Pathfind to nearest zone boundary intersection.

use crate::geometry;


// -- Enclosure: how a bot actually carves territory --
//
// Ported from the legacy `LandioBotMovementComponent`, which is the bot whose
// behaviour this game shipped with. It has no pathfinding at all. Outside its
// zone it drives straight until its trail is longer than a zone radius, then
// turns at a *constant rate* until the arc carries it back into its own
// territory. That single rule is what produces compact petal-shaped captures
// and short trails; the random-waypoint wander it replaced left bots outside
// their zone 83.9% of the time, dying every nine seconds and holding exactly
// their spawn circle after eight minutes of play.
//
// Every bot used to carve the identical loop, because both numbers below were
// one global constant each — a field of bots drawing the same keyhole over and
// over. They are now per-bot, spread across one `boldness` trait drawn from the
// bot's seed, so a timid bot nibbles tight little bites close to home and a
// bold one sweeps out wide. The midpoint of each range is the value the sweep
// picked when there was only one, so the population still plays about as well
// as the uniform one did; it just stops looking like a machine.
//
/// Trail length, in world units, before a bot starts curving home.
const ENCLOSE_AFTER_TIMID: f32 = 4.0;
const ENCLOSE_AFTER_BOLD: f32 = 9.0;
/// Turn rate while closing a loop, radians per second — a timid bot snaps round
/// tightly, a bold one sweeps. With PLAYER_SPEED 8 the arc radius is about
/// `8 / rate` world units, so this spans roughly 2.5 to 4 units.
const TURN_RATE_TIMID: f32 = 3.2;
const TURN_RATE_BOLD: f32 = 2.0;
/// How much a single excursion may stretch or shrink that bot's own reach, so
/// its successive loops are not carbon copies either.
const EXCURSION_JITTER: f32 = 0.3;
/// How far ahead a bot looks for its own zone to dive into and bank a capture.
const HOME_RAY_LENGTH: f32 = 14.0;

/// Bot AI component — attached to bot entities.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct BotAI {
    pub seed: u32,
    pub respawn_timer: f32,

    /// 0 = timid, 1 = bold. Fixed per bot, drawn from its seed. Sets how far it
    /// ventures before turning back and how tightly it turns.
    #[serde(default)]
    pub boldness: f32,

    /// Currently running for home because its trail was clipped.
    pub escaping: bool,

    // -- Enclosure --
    /// Which way this loop curls: +1 or -1. Chosen on leaving the zone, so the
    /// arc bends back toward home rather than away from it.
    #[serde(default)]
    pub loop_turn: f32,
    /// Heading the bot is steering to, advanced at a constant rate while
    /// closing a loop. Held here rather than derived from the current angle so
    /// the arc stays a true circle instead of drifting with the steering lag.
    #[serde(default)]
    pub loop_angle: f32,
    /// Has `loop_turn`/`loop_angle` been set for the current excursion?
    #[serde(default)]
    pub loop_armed: bool,
    /// Counts excursions, so each one can jitter its reach differently.
    #[serde(default)]
    pub loop_seq: u32,
    /// This excursion's trail length before curling home.
    #[serde(default)]
    pub enclose_at: f32,
}

impl BotAI {
    pub fn new(seed: u32) -> Self {
        let boldness = cheap_random(seed, 7);
        Self {
            seed,
            respawn_timer: -1.0,
            boldness,
            escaping: false,
            loop_turn: 1.0,
            loop_angle: 0.0,
            loop_armed: false,
            loop_seq: 0,
            enclose_at: lerp(ENCLOSE_AFTER_TIMID, ENCLOSE_AFTER_BOLD, boldness),
        }
    }

    /// Radians per second this bot turns at while closing a loop.
    fn turn_rate(&self) -> f32 {
        lerp(TURN_RATE_TIMID, TURN_RATE_BOLD, self.boldness)
    }

    /// Nothing hunts any more — see docs/DECISIONS.md. Kept because the render
    /// buffer carries the flag; it is simply always false.
    pub fn is_hunting(&self) -> bool {
        false
    }

    /// Forget the current excursion — on respawn, or on re-entering the zone.
    pub fn reset_navigation(&mut self) {
        self.escaping = false;
        self.loop_armed = false;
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
    /// 3. **Otherwise** — straight until the trail is `ENCLOSE_AFTER` long,
    ///    then a constant-rate turn toward home until the arc closes.
    pub fn steer_outside(
        &mut self,
        dt: f32,
        x: f32,
        y: f32,
        angle: f32,
        trail_start: Option<(f32, f32)>,
        zone_points: &[[f32; 2]],
        zone_cx: f32,
        zone_cy: f32,
        is_dying: bool,
        world_half: f32,
    ) -> f32 {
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
            return (target.1 - y).atan2(target.0 - x);
        }
        self.escaping = false;

        let extent = match trail_start {
            Some((sx, sy)) => ((x - sx).powi(2) + (y - sy).powi(2)).sqrt(),
            None => 0.0,
        };

        // Arm the loop on the way out: curl toward home, not away from it.
        if !self.loop_armed {
            self.loop_armed = true;
            self.loop_seq = self.loop_seq.wrapping_add(1);
            let jitter =
                1.0 + (cheap_random(self.seed, self.loop_seq) * 2.0 - 1.0) * EXCURSION_JITTER;
            self.enclose_at =
                lerp(ENCLOSE_AFTER_TIMID, ENCLOSE_AFTER_BOLD, self.boldness) * jitter;
            self.loop_angle = angle;
            let to_home = (zone_cy - y).atan2(zone_cx - x);
            let mut diff = to_home - angle;
            while diff > std::f32::consts::PI {
                diff -= std::f32::consts::TAU;
            }
            while diff < -std::f32::consts::PI {
                diff += std::f32::consts::TAU;
            }
            self.loop_turn = if diff >= 0.0 { 1.0 } else { -1.0 };
        }

        // 2. Own zone straight ahead — go bank the capture.
        if zone_points.len() >= 3 {
            let end = [
                x + angle.cos() * HOME_RAY_LENGTH,
                y + angle.sin() * HOME_RAY_LENGTH,
            ];
            if let Some((hit, _)) = geometry::segment_polygon_intersection([x, y], end, zone_points)
            {
                return (hit[1] - y).atan2(hit[0] - x);
            }
        }

        // 3. Straight until the trail is long enough to be worth closing.
        if extent < self.enclose_at {
            return self.avoid_walls(x, y, angle, world_half);
        }

        self.loop_angle += self.loop_turn * self.turn_rate() * dt;
        self.avoid_walls(x, y, self.loop_angle, world_half)
    }

    /// Steering for a bot inside its own zone: keep going and leave again.
    ///
    /// The legacy bot does exactly this — no planning, no choice of exit. It
    /// works because the bot arrives curving, so it crosses its territory and
    /// leaves somewhere new each time, which is what spreads captures around
    /// the zone instead of repeatedly re-cutting the same lobe.
    pub fn steer_inside(&mut self, x: f32, y: f32, angle: f32, world_half: f32) -> f32 {
        self.loop_armed = false;
        self.escaping = false;
        self.avoid_walls(x, y, angle, world_half)
    }

    fn avoid_walls(&self, x: f32, y: f32, angle: f32, world_half: f32) -> f32 {
        let margin = world_half * 0.15;
        let mut a = angle;

        if x > world_half - margin {
            a = std::f32::consts::PI;
        } else if x < -world_half + margin {
            a = 0.0;
        }
        if y > world_half - margin {
            a = -std::f32::consts::FRAC_PI_2;
        } else if y < -world_half + margin {
            a = std::f32::consts::FRAC_PI_2;
        }
        a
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

/// Cheap deterministic pseudo-random in [0, 1).
fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t.clamp(0.0, 1.0)
}

fn cheap_random(seed: u32, salt: u32) -> f32 {
    let mut h = seed
        .wrapping_mul(2654435761)
        .wrapping_add(salt.wrapping_mul(2246822519));
    h ^= h >> 16;
    h = h.wrapping_mul(0x45d9f3b);
    h ^= h >> 16;
    (h & 0x00FF_FFFF) as f32 / 16777216.0
}


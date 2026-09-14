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
/// Trail length, in world units, before the bot starts curving home.
const ENCLOSE_AFTER: f32 = 6.0;
/// Turn rate while closing a loop, radians per second. With PLAYER_SPEED 8 this
/// arcs on a radius of about `8 / rate` world units.
const ENCLOSE_TURN_RATE: f32 = 2.6;
/// How far ahead a bot looks for its own zone to dive into and bank a capture.
const HOME_RAY_LENGTH: f32 = 14.0;

#[derive(Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub enum BotState {
    /// Inside zone, planning next expansion
    Planning,
    /// Following waypoints along A* path
    FollowingPath,
    /// Fallback: no valid path, steer directly toward target
    DirectSteering,
}

/// Bot AI component — attached to bot entities.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct BotAI {
    pub state: BotState,
    pub seed: u32,
    pub respawn_timer: f32,

    // -- Navigation --
    pub keypoints: Vec<(f32, f32)>,
    pub current_keypoint: usize,
    pub waypoints: Vec<(f32, f32)>,
    pub current_waypoint: usize,
    pub needs_plan: bool,
    pub needs_path: bool,
    pub fallback_angle: f32,

    // -- Hunting & evasion --
    /// Currently chasing another player's trail intersection.
    pub hunting: bool,
    /// Currently escaping to own zone boundary (dying state).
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
}

impl BotAI {
    pub fn new(seed: u32) -> Self {
        Self {
            state: BotState::Planning,
            seed,
            respawn_timer: -1.0,
            keypoints: Vec::new(),
            current_keypoint: 0,
            waypoints: Vec::new(),
            current_waypoint: 0,
            needs_plan: true,
            needs_path: false,
            fallback_angle: cheap_random(seed, 1) * std::f32::consts::TAU,
            hunting: false,
            escaping: false,
            loop_turn: 1.0,
            loop_angle: 0.0,
            loop_armed: false,
        }
    }

    pub fn is_hunting(&self) -> bool {
        self.hunting
    }

    /// Reset navigation state (on respawn or zone re-entry).
    pub fn reset_navigation(&mut self) {
        self.keypoints.clear();
        self.current_keypoint = 0;
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_plan = true;
        self.needs_path = false;
        self.state = BotState::Planning;
        self.hunting = false;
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
        if extent < ENCLOSE_AFTER {
            return self.avoid_walls(x, y, angle, world_half);
        }

        self.loop_angle += self.loop_turn * ENCLOSE_TURN_RATE * dt;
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
        self.hunting = false;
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
fn cheap_random(seed: u32, salt: u32) -> f32 {
    let mut h = seed
        .wrapping_mul(2654435761)
        .wrapping_add(salt.wrapping_mul(2246822519));
    h ^= h >> 16;
    h = h.wrapping_mul(0x45d9f3b);
    h ^= h >> 16;
    (h & 0x00FF_FFFF) as f32 / 16777216.0
}


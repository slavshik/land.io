/// Bot AI component and logic.
/// Simple state machine: expand zone, return to zone, wander.

const BOT_TURN_INTERVAL_MIN: f32 = 0.8;
const BOT_TURN_INTERVAL_MAX: f32 = 2.5;
const BOT_MAX_OUTSIDE_TIME: f32 = 4.0;

#[derive(Clone, Copy, PartialEq)]
pub enum BotState {
    /// Moving outward to expand territory
    Expanding,
    /// Returning to own zone to capture
    Returning,
    /// Wandering inside zone
    Wandering,
}

/// Bot AI component — attached to bot entities.
pub struct BotAI {
    pub state: BotState,
    /// Time until next direction change
    pub turn_timer: f32,
    /// Time spent outside zone
    pub outside_timer: f32,
    /// Target angle the bot is steering toward
    pub wander_angle: f32,
    /// Seed for deterministic randomness
    seed: u32,
    /// Respawn cooldown (counts down when dead)
    pub respawn_timer: f32,
}

impl BotAI {
    pub fn new(seed: u32) -> Self {
        Self {
            state: BotState::Wandering,
            turn_timer: cheap_random(seed, 0) * BOT_TURN_INTERVAL_MAX,
            outside_timer: 0.0,
            wander_angle: cheap_random(seed, 1) * std::f32::consts::TAU,
            seed,
            respawn_timer: -1.0,
        }
    }

    /// Advance AI and return the desired target angle.
    pub fn update(
        &mut self,
        dt: f32,
        x: f32,
        y: f32,
        outside_zone: bool,
        zone_cx: f32,
        zone_cy: f32,
        world_half: f32,
    ) -> f32 {
        self.turn_timer -= dt;

        if outside_zone {
            self.outside_timer += dt;
            self.state = if self.outside_timer > BOT_MAX_OUTSIDE_TIME {
                BotState::Returning
            } else {
                BotState::Expanding
            };
        } else {
            self.outside_timer = 0.0;
            self.state = BotState::Wandering;
        }

        match self.state {
            BotState::Returning => {
                // Steer back toward zone center
                (zone_cy - y).atan2(zone_cx - x)
            }
            BotState::Expanding => {
                // Keep current direction, occasional small turns
                if self.turn_timer <= 0.0 {
                    self.seed = self.seed.wrapping_add(7);
                    let r = cheap_random(self.seed, 2);
                    self.wander_angle += (r - 0.5) * std::f32::consts::FRAC_PI_2;
                    self.turn_timer = BOT_TURN_INTERVAL_MIN
                        + cheap_random(self.seed, 3) * (BOT_TURN_INTERVAL_MAX - BOT_TURN_INTERVAL_MIN);
                }
                self.wander_angle = self.avoid_walls(x, y, self.wander_angle, world_half);
                self.wander_angle
            }
            BotState::Wandering => {
                if self.turn_timer <= 0.0 {
                    self.seed = self.seed.wrapping_add(13);
                    let r = cheap_random(self.seed, 4);
                    self.wander_angle += (r - 0.5) * std::f32::consts::PI;
                    self.turn_timer = BOT_TURN_INTERVAL_MIN
                        + cheap_random(self.seed, 5) * (BOT_TURN_INTERVAL_MAX - BOT_TURN_INTERVAL_MIN);
                }
                self.wander_angle = self.avoid_walls(x, y, self.wander_angle, world_half);
                self.wander_angle
            }
        }
    }

    /// Steer away from world boundaries.
    fn avoid_walls(&self, x: f32, y: f32, angle: f32, world_half: f32) -> f32 {
        let margin = world_half * 0.15;
        let mut a = angle;

        if x > world_half - margin {
            a = std::f32::consts::PI; // go left
        } else if x < -world_half + margin {
            a = 0.0; // go right
        }
        if y > world_half - margin {
            a = -std::f32::consts::FRAC_PI_2; // go up (negative y)
        } else if y < -world_half + margin {
            a = std::f32::consts::FRAC_PI_2; // go down (positive y)
        }
        a
    }
}

/// Cheap deterministic pseudo-random in [0, 1).
fn cheap_random(seed: u32, salt: u32) -> f32 {
    let mut h = seed.wrapping_mul(2654435761).wrapping_add(salt.wrapping_mul(2246822519));
    h ^= h >> 16;
    h = h.wrapping_mul(0x45d9f3b);
    h ^= h >> 16;
    (h & 0x00FF_FFFF) as f32 / 16777216.0
}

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

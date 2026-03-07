use crate::trail::Trail;

const ROTATE_SPEED: f32 = 8.0; // lerp factor for rotation

pub struct Player {
    pub id: u8,
    pub x: f32,
    pub y: f32,
    pub angle: f32,        // current facing angle in radians
    pub target_angle: f32, // angle the joystick is pointing at
    pub speed: f32,
    pub alive: bool,
    pub moving: bool,       // once player starts, never stops
    pub outside_zone: bool, // true when player has left their zone (trail is active)
    pub trail: Trail,
    pub spawn_seed: u32,
}

impl Player {
    pub fn new(id: u8, x: f32, y: f32, speed: f32, spawn_seed: u32) -> Self {
        Self {
            id,
            x,
            y,
            angle: 0.0,
            target_angle: 0.0,
            speed,
            alive: true,
            moving: false,
            outside_zone: false,
            trail: Trail::new(),
            spawn_seed,
        }
    }

    pub fn reset(&mut self, x: f32, y: f32) {
        self.x = x;
        self.y = y;
        self.angle = 0.0;
        self.target_angle = 0.0;
        self.alive = true;
        self.moving = false;
        self.outside_zone = false;
        self.trail.clear();
    }

    /// Smoothly rotate toward target angle using exponential lerp.
    pub fn update_rotation(&mut self, dt: f32) {
        // Shortest-path angle difference
        let mut diff = self.target_angle - self.angle;
        // Wrap to [-PI, PI]
        while diff > std::f32::consts::PI {
            diff -= 2.0 * std::f32::consts::PI;
        }
        while diff < -std::f32::consts::PI {
            diff += 2.0 * std::f32::consts::PI;
        }
        let t = 1.0 - (-ROTATE_SPEED * dt).exp();
        self.angle += diff * t;
    }

    /// Forward direction vector from current angle.
    pub fn forward(&self) -> (f32, f32) {
        (self.angle.cos(), self.angle.sin())
    }
}

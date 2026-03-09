/// ECS Components for the game engine.
/// Each component is a small, focused data struct.
/// Entities are composed by attaching combinations of these components.

/// 2D position and facing angle.
pub struct Transform {
    pub x: f32,
    pub y: f32,
    pub prev_x: f32,
    pub prev_y: f32,
    pub angle: f32,
}

impl Transform {
    pub fn new(x: f32, y: f32) -> Self {
        Self {
            x,
            y,
            prev_x: x,
            prev_y: y,
            angle: 0.0,
        }
    }

    /// Forward direction vector from current angle.
    pub fn forward(&self) -> (f32, f32) {
        (self.angle.cos(), self.angle.sin())
    }
}

/// Movement intent and parameters.
pub struct Steering {
    pub target_angle: f32,
    pub speed: f32,
    pub moving: bool,
}

impl Steering {
    pub fn new(speed: f32) -> Self {
        Self {
            target_angle: 0.0,
            speed,
            moving: false,
        }
    }
}

/// Core player identity and state.
pub struct PlayerState {
    pub id: u8,
    pub alive: bool,
    pub outside_zone: bool,
    pub spawn_seed: u32,
}

impl PlayerState {
    pub fn new(id: u8, spawn_seed: u32) -> Self {
        Self {
            id,
            alive: true,
            outside_zone: false,
            spawn_seed,
        }
    }
}

/// Marker: human-controlled player.
pub struct HumanPlayer;

/// Marker: AI-controlled bot.
pub struct BotPlayer;

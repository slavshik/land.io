//! ECS Components for the game engine.
//! Each component is a small, focused data struct.
//! Entities are composed by attaching combinations of these components.

use serde::{Serialize, Deserialize};

/// 2D position and facing angle.
#[derive(Serialize, Deserialize, Clone)]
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
#[derive(Serialize, Deserialize, Clone)]
pub struct Steering {
    pub target_angle: f32,
    pub speed: f32,
    pub moving: bool,
    /// The target in force when a wall last turned the heading, and which way
    /// round the field it sent the player (true: counter-clockwise). While
    /// the target stays there the wall's turn is the player's way: the heading
    /// is not pulled back toward the target, so a player leaves a wall that
    /// falls away going straight, and keeps going the same way round corners.
    /// Cleared once the target moves. See docs/adr/0093.
    #[serde(default)]
    pub wall_hold: Option<(f32, bool)>,
}

impl Steering {
    pub fn new(speed: f32) -> Self {
        Self {
            target_angle: 0.0,
            speed,
            moving: false,
            wall_hold: None,
        }
    }
}

/// A player's body is a disc this wide in radius: half the unit cube the
/// renderer draws. Bodies do not overlap (docs/adr/0048).
pub const PLAYER_RADIUS: f32 = 0.5;

/// Duration of the dying grace period (seconds).
pub const DYING_DURATION: f32 = 0.3;

/// Seconds a revived player's trail cannot be cut (docs/adr/0097).
pub const REVIVE_SHIELD: f32 = 2.0;

/// Most kills one life remembers. Past this the oldest are forgotten; the
/// renderer draws each as a tail cube, so the list stays short.
pub const MAX_KILLS: usize = 64;

/// Core player identity and state.
#[derive(Serialize, Deserialize, Clone)]
pub struct PlayerState {
    pub id: u8,
    pub alive: bool,
    pub outside_zone: bool,
    pub spawn_seed: u32,
    /// Dying grace period timer. Negative = not dying.
    /// When trail is crossed, set to DYING_DURATION.
    /// Counts down each tick. At 0 → death.
    /// If player captures territory while dying → survives.
    pub dying_timer: f32,
    /// Whose crossing started the dying grace period; 0 when it was our own
    /// trail. Credited with the kill if the grace period runs out.
    #[serde(default)]
    pub dying_killer: u8,
    /// Where that crossing cut the trail, as an arc length along the drawn
    /// trail (`Trail::arc_to`); `None` when not dying. The renderer erases
    /// the trail outwards from here over the grace period. See docs/adr/0078.
    #[serde(default)]
    pub cut_at: Option<f32>,
    /// Ids of the players this life has killed, oldest first. A death clears
    /// it; see `GameEngine::credit_kill`.
    #[serde(default)]
    pub kills: Vec<u8>,
    /// Who ended this player's last life: the killer's id, or 0 for its own
    /// trail or running out of trail. Kept through death for the game over
    /// screen; see `GameEngine::kill_entity`.
    #[serde(default)]
    pub killed_by: u8,
    /// Points from collectibles picked up this life. A death clears it.
    #[serde(default)]
    pub score: u32,
    /// Collectibles picked up this life, per kind (`Kind as usize`). A death
    /// clears it.
    #[serde(default)]
    pub collected: [u32; crate::collectible::KIND_COUNT],
    /// Held between a death and the decision to revive: alive but frozen, out
    /// of every collision, keeping its zone. Level mode only; see
    /// `GameEngine::down_or_kill`.
    #[serde(default)]
    pub downed: bool,
    /// Seconds left in which nothing cuts this player's trail, its own
    /// crossing included. Set on a revive.
    #[serde(default)]
    pub shield: f32,
}

impl PlayerState {
    pub fn new(id: u8, spawn_seed: u32) -> Self {
        Self {
            id,
            alive: true,
            outside_zone: false,
            spawn_seed,
            dying_timer: -1.0,
            dying_killer: 0,
            cut_at: None,
            kills: Vec::new(),
            killed_by: 0,
            score: 0,
            collected: [0; crate::collectible::KIND_COUNT],
            downed: false,
            shield: 0.0,
        }
    }

    pub fn is_dying(&self) -> bool {
        self.dying_timer >= 0.0
    }

    /// Normalized dying progress: 0.0 = just hit, 1.0 = fully faded.
    pub fn dying_progress(&self) -> f32 {
        if self.dying_timer < 0.0 {
            return 0.0;
        }
        1.0 - (self.dying_timer / DYING_DURATION).clamp(0.0, 1.0)
    }
}

/// Marker: human-controlled player.
pub struct HumanPlayer;

/// Marker: AI-controlled bot.
pub struct BotPlayer;

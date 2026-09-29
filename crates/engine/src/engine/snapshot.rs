//! JSON snapshots of the whole game, for bug reports and render tests.

use serde::{Deserialize, Serialize};

use crate::bot::BotAI;
use crate::collectible::Collectible;
use crate::components::*;
use crate::field::Field;
use crate::territory::grid::Grid;
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;

use super::GameEngine;

/// Serializable snapshot of the full game state.
#[derive(Serialize, Deserialize)]
pub struct GameSnapshot {
    pub grid: Grid,
    pub spawn_counter: u32,
    pub players: Vec<PlayerSnapshot>,
    /// The field outline. Absent in snapshots older than the field, which
    /// were all the square world.
    #[serde(default)]
    pub field: Option<Field>,
    /// What is lying on the field. Absent in snapshots older than
    /// collectibles.
    #[serde(default)]
    pub collectibles: Vec<Collectible>,
}

/// Serializable snapshot of a single player entity.
#[derive(Serialize, Deserialize)]
pub struct PlayerSnapshot {
    pub transform: Transform,
    pub steering: Steering,
    pub state: PlayerState,
    pub trail: Trail,
    pub zone: Zone,
    pub bot_ai: Option<BotAI>,
    pub is_human: bool,
}

impl GameEngine {
    /// Create a serializable snapshot of the full game state.
    pub fn snapshot(&self) -> GameSnapshot {
        let mut players = Vec::new();

        for &entity in &self.player_entities {
            let transform = (*self.world.get::<&Transform>(entity).unwrap()).clone();
            let steering = (*self.world.get::<&Steering>(entity).unwrap()).clone();
            let state = (*self.world.get::<&PlayerState>(entity).unwrap()).clone();
            let trail = (*self.world.get::<&Trail>(entity).unwrap()).clone();
            let zone = (*self.world.get::<&Zone>(entity).unwrap()).clone();
            let is_human = self.world.get::<&HumanPlayer>(entity).is_ok();
            let bot_ai = self.world.get::<&BotAI>(entity).ok().map(|ai| (*ai).clone());

            players.push(PlayerSnapshot {
                transform,
                steering,
                state,
                trail,
                zone,
                bot_ai,
                is_human,
            });
        }

        GameSnapshot {
            grid: self.grid.snapshot_clone(),
            spawn_counter: self.spawn_counter,
            players,
            field: Some(self.field.clone()),
            collectibles: self.collectibles.items.clone(),
        }
    }
}

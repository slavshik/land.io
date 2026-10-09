//! Installing a level's field outline, and how a level ends.

use crate::components::*;
use crate::field::Field;
use crate::territory::zone::Zone;

use super::GameEngine;
use super::roster::spawn_fits;

/// Where a level stands. Endless play (`win_share` 0) stays `Playing`.
/// Every other state is final until `configure_level` starts a new one.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
#[repr(u8)]
pub enum LevelState {
    #[default]
    Playing = 0,
    /// The main player's share reached the target.
    Won = 1,
    /// The main player died before reaching it.
    Failed = 2,
    /// The main player is downed, waiting on a revive or its death. Not
    /// final: `revive_human` resumes play, `finish_human_death` fails.
    Down = 3,
}

impl GameEngine {
    /// Make this a level: the main player wins on capturing `win_share` of
    /// the field beyond the land it holds now (its starting circle). 0 (or
    /// anything not in 0..=1) means endless play. Dead bots come back
    /// `bot_respawns` times in all, shared between them, or always with
    /// `None`. Starts the level over as `Playing`.
    pub fn configure_level(&mut self, win_share: f32, bot_respawns: Option<u32>) {
        self.revives = 0;
        self.win_share = if win_share.is_finite() { win_share.clamp(0.0, 1.0) } else { 0.0 };
        self.bot_respawns = bot_respawns;
        self.level_state = LevelState::Playing;
        self.start_area = self
            .player_entities
            .first()
            .and_then(|&main| self.world.get::<&Zone>(main).ok().map(|z| z.area))
            .unwrap_or(0.0);
    }

    /// How many coins a kill leaves: the share of the victim's cells that get
    /// one, 0..1. Not reset by `configure_level`; a new game starts at
    /// `COIN_SHARE`.
    pub fn set_coin_share(&mut self, share: f32) {
        self.coin_share = if share.is_finite() { share.clamp(0.0, 1.0) } else { crate::collectible::COIN_SHARE };
    }

    /// Give the main player `revives` revives for this level. After
    /// `configure_level`, which takes them all away.
    pub fn set_revives(&mut self, revives: u32) {
        self.revives = revives;
    }

    /// Bot respawns left in this level; `None` is unlimited.
    #[cfg(test)]
    pub fn bot_respawns_left(&self) -> Option<u32> {
        self.bot_respawns
    }

    pub fn level_state(&self) -> LevelState {
        self.level_state
    }

    /// After the tick's captures and deaths: a level is won once the main
    /// player has captured its target share beyond its starting land, and
    /// failed once that player is dead. The first of the two to happen stands.
    pub(super) fn update_level_state(&mut self) {
        if self.win_share <= 0.0 || !matches!(self.level_state, LevelState::Playing | LevelState::Down) {
            return;
        }
        let Some(&main) = self.player_entities.first() else {
            return;
        };
        if self.human_downed() {
            self.level_state = LevelState::Down;
            return;
        }
        if !self.world.get::<&PlayerState>(main).is_ok_and(|s| s.alive) {
            self.level_state = LevelState::Failed;
            return;
        }
        let area = self.world.get::<&Zone>(main).map_or(0.0, |z| z.area);
        if (area - self.start_area) / self.field_area() >= self.win_share {
            self.level_state = LevelState::Won;
        }
    }

    /// Replace the field with a simple outline (flat `x, y` pairs; convex or
    /// not, no crossing edges) that fits inside the grid's world, and start
    /// everyone over inside it. Returns false, changing nothing, if the
    /// outline is not simple or does not fit.
    pub fn set_field(&mut self, flat: &[f32]) -> bool {
        if !flat.len().is_multiple_of(2) {
            return false;
        }
        let half = self.grid.world_extent() * 0.5;
        let points: Vec<[f32; 2]> = flat.as_chunks::<2>().0.to_vec();
        if points.iter().any(|p| p[0].abs() > half || p[1].abs() > half) {
            return false;
        }
        let Some(field) = Field::simple(points) else {
            return false;
        };
        self.field = field;
        self.spawn_fits = spawn_fits(&self.grid, &self.field);
        self.collectibles.clear();

        // Every zone may now hang over the edge, so everyone starts again.
        for &entity in &self.player_entities {
            if let Ok(state) = self.world.get::<&PlayerState>(entity) {
                self.grid.clear_owner(state.id);
                self.grid.clear_player_trail(state.id);
            }
        }
        for idx in 0..self.player_entities.len() {
            let entity = self.player_entities[idx];
            if idx == 0 && self.world.get::<&HumanPlayer>(entity).is_ok() {
                self.respawn();
            } else {
                self.respawn_bot(entity, idx);
            }
        }
        self.grid_dirty = true;
        true
    }

    /// A circular field filling the world, as a `segments`-gon.
    pub fn set_field_circle(&mut self, segments: u32) -> bool {
        let r = self.grid.world_extent() * 0.5;
        let flat: Vec<f32> = Field::circle(r, segments as usize)
            .points
            .iter()
            .flat_map(|p| [p[0], p[1]])
            .collect();
        self.set_field(&flat)
    }

    /// Area of the playing field, the denominator of every "share of the
    /// map" figure.
    pub fn field_area(&self) -> f32 {
        self.field.area.max(f32::EPSILON)
    }
}

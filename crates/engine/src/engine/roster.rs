//! Joining and leaving play: autoplay, bots, respawns and the lobby,
//! and where a new player starts.

use crate::bot::BotAI;
use crate::components::*;
use crate::field::{Field, EDGE_MARGIN};
use crate::territory::grid::Grid;
use crate::territory::trail::Trail;
use crate::territory::zone::{self, Zone};

use super::{GameEngine, PLAYER_SPEED};

/// Where to put a new player: a cell the grid says is clear of zones and
/// trails, restricted to `fits` (cells whose whole starting circle is inside
/// the field; see `spawn_fits`). On a crowded map the grid falls back to the
/// most open allowed cell. The field's centre is used only when no allowed
/// cell is free at all.
///
/// This used to try 64 grid picks and fall back to the centre whenever none
/// landed inside the field. On a round field with ~20 bots the only cells
/// clear enough were in the corners outside the circle, so several bots
/// spawned on the centre, on top of each other, and killed each other.
pub(super) fn spawn_point(grid: &Grid, field: &Field, fits: &[bool], seed: u32) -> (f32, f32) {
    grid.spawn_position_where(seed, fits).unwrap_or_else(|| {
        let c = field.centroid();
        (c[0], c[1])
    })
}

/// Per grid cell: is a starting zone centred there wholly inside `field`?
pub(super) fn spawn_fits(grid: &Grid, field: &Field) -> Vec<bool> {
    let need = zone::INITIAL_ZONE_RADIUS + EDGE_MARGIN;
    let n = grid.size;
    let mut fits = Vec::with_capacity((n * n) as usize);
    for row in 0..n {
        for col in 0..n {
            let (x, y) = grid.cell_to_world(col, row);
            fits.push(field.contains(x, y, need));
        }
    }
    fits
}

impl GameEngine {
    /// Let bot AI control the main player, preserving its identity and zone.
    /// Called at startup for autoplay; repeated calls keep the current plan.
    pub fn enable_autoplay(&mut self) {
        let Some(&entity) = self.player_entities.first() else {
            return;
        };
        if self.world.get::<&HumanPlayer>(entity).is_err() {
            return;
        }
        if self.world.insert(entity, (BotPlayer, BotAI::new(0))).is_ok() {
            self.world.remove_one::<HumanPlayer>(entity).ok();
        }
    }

    /// Add a bot player. Returns the player ID (1-based u8), or 0 when every
    /// id is taken.
    pub fn add_bot(&mut self) -> u8 {
        self.add_player(false)
    }

    /// Add another human-steered player (a multiplayer seat). Returns its id,
    /// or 0 when every id is taken. It is steered with `set_target_angle_for`
    /// and comes back only through `respawn_player`.
    pub fn add_human(&mut self) -> u8 {
        self.add_player(true)
    }

    /// The smallest id nobody holds. Ids are grid owners too, where 0 is
    /// nobody, so they run 1..=255. Taking the smallest gives the same ids as
    /// counting up while no one leaves, and lets a seat be reused after.
    fn free_id(&self) -> Option<u8> {
        let mut used = [false; 256];
        for &entity in &self.player_entities {
            if let Ok(state) = self.world.get::<&PlayerState>(entity) {
                used[state.id as usize] = true;
            }
        }
        (1..=255u8).find(|&id| !used[id as usize])
    }

    fn add_player(&mut self, human: bool) -> u8 {
        let Some(id) = self.free_id() else {
            return 0;
        };
        self.spawn_counter += 1;
        let (sx, sy) = spawn_point(&self.grid, &self.field, &self.spawn_fits, self.spawn_counter);
        let player_zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);

        let entity = self.world.spawn((
            Transform::new(sx, sy),
            Steering::new(PLAYER_SPEED),
            PlayerState::new(id, self.spawn_counter),
            Trail::new(),
            player_zone,
        ));
        let tagged = if human {
            self.world.insert_one(entity, HumanPlayer)
        } else {
            self.world.insert(entity, (BotPlayer, BotAI::new(self.spawn_counter)))
        };
        if tagged.is_err() {
            self.world.despawn(entity).ok();
            return 0;
        }

        self.player_entities.push(entity);
        self.zone_dirty_flags.push(true);
        self.render_buf.ensure_capacity(self.player_entities.len());
        self.grid_dirty = true;

        id
    }

    /// Remove a player by ID. Clears their zone from the grid.
    pub fn remove_player(&mut self, id: u8) {
        if let Some(idx) = self.player_index_by_id(id) {
            let entity = self.player_entities[idx];
            self.grid.clear_player_trail(id);
            self.grid.clear_owner(id);
            self.world.despawn(entity).ok();
            self.player_entities.remove(idx);
            self.zone_dirty_flags.remove(idx);
            // Render buffers are kept by index, so everyone after the leaver
            // moved up one slot onto a buffer that held someone else's zone.
            // Offer their zones again, or a slot keeps showing the old one.
            for later in idx..self.player_entities.len() {
                self.set_zone_dirty(later);
            }
            self.grid_dirty = true;
        }
    }

    /// Respawn the human player (first entity).
    pub fn respawn(&mut self) {
        if !self.player_entities.is_empty() {
            self.respawn_at(0);
        }
    }

    /// Respawn the human-steered player `id`, alive or not. False if there is
    /// no such human (bots respawn on their own, through `tick_bots`).
    pub fn respawn_player(&mut self, id: u8) -> bool {
        match self.player_index_by_id(id) {
            Some(idx) => self.respawn_at(idx),
            None => false,
        }
    }

    pub(super) fn respawn_at(&mut self, idx: usize) -> bool {
        let entity = self.player_entities[idx];
        // Autoplay respawns through tick_bots; human UI messages must not
        // bypass that delay or reset an active AI excursion.
        if self.world.get::<&HumanPlayer>(entity).is_err() {
            return false;
        }
        self.spawn_counter += 1;
        let (sx, sy) = spawn_point(&self.grid, &self.field, &self.spawn_fits, self.spawn_counter);

        let id = self.world.get::<&PlayerState>(entity).unwrap().id;

        // Reset components
        {
            let mut transform = self.world.get::<&mut Transform>(entity).unwrap();
            *transform = Transform::new(sx, sy);
        }
        {
            let mut steering = self.world.get::<&mut Steering>(entity).unwrap();
            steering.target_angle = 0.0;
            steering.wall_hold = None;
            steering.moving = false;
        }
        {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.alive = true;
            state.outside_zone = false;
        }
        {
            let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
            trail.clear();
        }
        self.grid.clear_player_trail(id);
        {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            *zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);
        }

        self.grid_dirty = true;
        self.set_zone_dirty(idx);
        self.update_render_buffer();
        true
    }

    /// Every player's id, in slot order.
    pub fn player_ids(&self) -> Vec<u8> {
        self.player_entities
            .iter()
            .filter_map(|&e| self.world.get::<&PlayerState>(e).ok().map(|s| s.id))
            .collect()
    }

    /// Is player `id` in play and alive?
    pub fn player_alive(&self, id: u8) -> bool {
        self.player_index_by_id(id)
            .and_then(|idx| self.world.get::<&PlayerState>(self.player_entities[idx]).ok())
            .is_some_and(|s| s.alive)
    }

    /// Who ended player `id`'s last life: a player id, or 0 for its own trail.
    pub fn killed_by(&self, id: u8) -> u8 {
        self.player_index_by_id(id)
            .and_then(|idx| self.world.get::<&PlayerState>(self.player_entities[idx]).ok())
            .map_or(0, |s| s.killed_by)
    }

    /// Take the human out of play without a death: no zone, no trail, not
    /// alive. The lobby parks it here until `respawn`. Autoplay's player is a
    /// bot and is left alone.
    pub fn leave(&mut self) {
        let Some(&entity) = self.player_entities.first() else {
            return;
        };
        if self.world.get::<&HumanPlayer>(entity).is_err() {
            return;
        }
        self.end_life(entity, 0);
        self.update_render_buffer();
    }

    /// Who ended the human's last life: a player id, or 0 for its own trail.
    pub fn human_killed_by(&self) -> u8 {
        self.player_entities
            .first()
            .and_then(|&e| self.world.get::<&PlayerState>(e).ok())
            .map_or(0, |s| s.killed_by)
    }
}

mod bot;
mod components;
mod engine;
mod field;
#[cfg(test)]
mod perf_probe;
mod geometry;
mod grid;
pub mod protocol;
mod render_buffer;
mod trail;
#[cfg(test)]
mod trail_overlap_probe;
#[cfg(test)]
mod groove_probe;
#[cfg(test)]
mod bot_quality_probe;
mod zone;
#[cfg(test)]
mod zone_overlap_probe;
#[cfg(test)]
mod zone_size_probe;

use wasm_bindgen::prelude::*;

use engine::{GameEngine, DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE};


#[wasm_bindgen]
pub struct Game {
    engine: GameEngine,
}

#[wasm_bindgen]
impl Game {
    #[wasm_bindgen(constructor)]
    pub fn new(grid_size: Option<u32>, cell_size: Option<f32>) -> Self {
        Self {
            engine: GameEngine::new(
                grid_size.unwrap_or(DEFAULT_GRID_SIZE),
                cell_size.unwrap_or(DEFAULT_CELL_SIZE),
            ),
        }
    }

    /// Set target angle in radians (from joystick atan2). Applies to human player (index 0).
    pub fn set_target_angle(&mut self, angle: f32) {
        self.engine.set_target_angle(angle);
    }

    /// Apply input (target angle) to any player by ID. Used for multiplayer.
    pub fn apply_input(&mut self, player_id: u8, angle: f32) {
        self.engine.apply_input(player_id, angle);
    }

    /// Advance simulation by dt seconds (uses fixed-timestep accumulator internally).
    pub fn tick(&mut self, dt: f32) {
        self.engine.tick(dt);
    }

    /// Replace the square field with a convex outline, as flat `x, y` pairs
    /// inside the world. Everyone respawns inside it. False if refused.
    pub fn set_field(&mut self, points: &[f32]) -> bool {
        self.engine.set_field(points)
    }

    /// A circular field filling the world. Everyone respawns inside it.
    pub fn set_field_circle(&mut self, segments: u32) -> bool {
        self.engine.set_field_circle(segments)
    }

    /// The field outline, flat `x, y` pairs, counter-clockwise. A copy: it is
    /// read once, at start-up.
    pub fn field_points(&self) -> Vec<f32> {
        self.engine.field.points.iter().flat_map(|p| [p[0], p[1]]).collect()
    }

    /// Single deterministic simulation step at fixed dt (1/60s).
    /// Use this for multiplayer lockstep instead of tick(dt).
    pub fn tick_fixed(&mut self) {
        self.engine.tick_fixed();
    }

    /// Current simulation tick counter (incremented each tick_fixed call).
    pub fn sim_tick(&self) -> u32 {
        self.engine.sim_tick
    }

    /// Store an input for a specific tick in the ring buffer (multiplayer).
    pub fn set_input_for_tick(&mut self, tick: u32, player_id: u8, angle: f32) {
        self.engine.set_input_for_tick(tick, player_id, angle);
    }

    /// Run one fixed tick using buffered inputs at the current sim_tick.
    pub fn tick_with_buffered_inputs(&mut self) {
        self.engine.tick_with_buffered_inputs();
    }

    /// Respawn the human player after death
    pub fn respawn(&mut self) {
        self.engine.respawn();
    }

    /// Is the human player alive?
    pub fn is_alive(&self) -> bool {
        self.engine
            .player_entities
            .first()
            .and_then(|&e| self.engine.world.get::<&crate::components::PlayerState>(e).ok())
            .is_some_and(|s| s.alive)
    }

    /// Add a human-controlled player. Returns the player ID (1-based).
    pub fn add_human_player(&mut self) -> u8 {
        self.engine.add_human_player()
    }

    /// Add a bot player. Returns the player ID (1-based).
    pub fn add_bot(&mut self) -> u8 {
        self.engine.add_bot()
    }

    /// Add a remote (human) player for multiplayer. Returns the player ID (1-based).
    pub fn add_remote_player(&mut self) -> u8 {
        self.engine.add_remote_player()
    }

    /// Remove a player by ID. Clears their zone from the grid.
    pub fn remove_player(&mut self, id: u8) {
        self.engine.remove_player(id);
    }

    /// Number of active players (human + bots).
    pub fn player_count(&self) -> u8 {
        self.engine.player_count()
    }

    /// Has the grid changed since last check?
    pub fn grid_dirty(&mut self) -> bool {
        let dirty = self.engine.grid_dirty;
        if dirty {
            self.engine.grid_dirty = false;
        }
        dirty
    }

    /// Has a player's zone polygon changed since last check?
    /// Takes player index (0-based).
    pub fn zone_dirty(&mut self, idx: u32) -> bool {
        self.engine.consume_zone_dirty(idx as usize)
    }

    /// Number of floats per player in the players buffer.
    pub fn player_stride(&self) -> u32 {
        self.engine.player_stride() as u32
    }

    // --- Shared memory pointers for zero-copy JS reads ---

    /// Pointer to all-players buffer: [x, y, angle, alive, id, ...] (player_stride floats per player)
    pub fn players_ptr(&self) -> *const f32 {
        self.engine.players_ptr()
    }

    /// Length of all-players buffer in floats.
    pub fn players_len(&self) -> u32 {
        self.engine.players_len() as u32
    }

    /// Pointer to trail buffer for player at index (0-based).
    pub fn trail_ptr(&self, idx: u32) -> *const f32 {
        self.engine.trail_ptr(idx as usize)
    }

    /// Length of trail buffer for player at index (0-based).
    pub fn trail_len(&self, idx: u32) -> u32 {
        self.engine.trail_len(idx as usize) as u32
    }

    /// Pointer to zone polygon buffer for player at index (0-based).
    pub fn zone_polygon_ptr(&self, idx: u32) -> *const f32 {
        self.engine.zone_polygon_ptr(idx as usize)
    }

    /// Length of zone polygon buffer for player at index (0-based).
    pub fn zone_polygon_len(&self, idx: u32) -> u32 {
        self.engine.zone_polygon_len(idx as usize) as u32
    }

    /// Pointer to the capture-piece polygon for player at index (0-based):
    /// just the ground a capture won, non-empty only on the tick it happened.
    pub fn capture_ptr(&self, idx: u32) -> *const f32 {
        self.engine.capture_ptr(idx as usize)
    }

    /// Length of the capture-piece polygon for player at index, in floats.
    pub fn capture_len(&self, idx: u32) -> u32 {
        self.engine.capture_len(idx as usize) as u32
    }

    pub fn grid_cells_ptr(&self) -> *const u8 {
        self.engine.grid_cells_ptr()
    }

    pub fn grid_cells_len(&self) -> u32 {
        self.engine.grid_cells_len() as u32
    }

    pub fn trail_cells_ptr(&self) -> *const u8 {
        self.engine.trail_cells_ptr()
    }

    pub fn trail_cells_len(&self) -> u32 {
        self.engine.trail_cells_len() as u32
    }

    /// Pointer to groove buffer for player at index (0-based).
    /// Sampled trail points over foreign zones, NaN pairs as run separators.
    pub fn groove_ptr(&self, idx: u32) -> *const f32 {
        self.engine.groove_ptr(idx as usize)
    }

    /// Length of groove buffer for player at index (0-based), in floats.
    pub fn groove_len(&self, idx: u32) -> u32 {
        self.engine.groove_len(idx as usize) as u32
    }

    pub fn grid_size(&self) -> u32 {
        self.engine.grid.size
    }

    pub fn cell_size(&self) -> f32 {
        self.engine.grid.cell_size
    }

    /// Serialize the full game state to JSON.
    pub fn snapshot(&self) -> String {
        let snap = self.engine.snapshot();
        serde_json::to_string(&snap).unwrap_or_default()
    }

    /// Restore engine state from a JSON snapshot (for multiplayer late-join / desync correction).
    pub fn restore_from_snapshot_json(&mut self, json: &str) {
        if let Ok(snap) = serde_json::from_str::<engine::GameSnapshot>(json) {
            self.engine.restore_from_snapshot(snap);
        }
    }

    /// Get a player's current steering target angle by ID (1-based).
    /// Returns 0.0 if the player doesn't exist.
    pub fn get_player_angle(&self, player_id: u8) -> f32 {
        self.engine.get_player_angle(player_id)
    }

    /// Convert a player into a bot (add AI). Used after snapshot restore.
    pub fn make_player_bot(&mut self, player_id: u8) {
        self.engine.make_player_bot(player_id);
    }

    /// Convert a player into a remote player (remove AI). Used after snapshot restore.
    pub fn make_player_remote(&mut self, player_id: u8) {
        self.engine.make_player_remote(player_id);
    }
}

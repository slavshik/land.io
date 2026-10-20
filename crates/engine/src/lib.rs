mod bot;
mod collectible;
mod components;
mod engine;
mod field;
mod geometry;
#[cfg(test)]
mod probes;
mod render_buffer;
mod territory;

use wasm_bindgen::prelude::*;

pub use engine::{GameEngine, DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};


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

    /// Give the main player bot steering and automatic bot respawns.
    pub fn enable_autoplay(&mut self) {
        self.engine.enable_autoplay();
    }

    /// Set target angle in radians (from joystick atan2). Applies to human player (index 0).
    pub fn set_target_angle(&mut self, angle: f32) {
        self.engine.set_target_angle(angle);
    }

    /// Advance simulation by dt seconds
    pub fn tick(&mut self, dt: f32) {
        self.engine.tick(dt);
    }

    /// Replace the square field with a simple outline (convex or not), as
    /// flat `x, y` pairs inside the world. Everyone respawns inside it. False
    /// if refused.
    pub fn set_field(&mut self, points: &[f32]) -> bool {
        self.engine.set_field(points)
    }

    /// A circular field filling the world. Everyone respawns inside it.
    pub fn set_field_circle(&mut self, segments: u32) -> bool {
        self.engine.set_field_circle(segments)
    }

    /// Make this game a level won by capturing `win_share` of the field
    /// beyond the starting circle (0 = endless),
    /// whose dead bots come back `bot_respawns` times in all (negative =
    /// always), and whose main player may be revived `revives` times,
    /// starting it as playing.
    pub fn configure_level(&mut self, win_share: f32, bot_respawns: i32, revives: u32) {
        self.engine.configure_level(win_share, u32::try_from(bot_respawns).ok());
        self.engine.set_revives(revives);
    }

    /// The share of a killed player's cells that get a coin, 0..1: the
    /// level's coin balance. A new game starts at the engine's default.
    pub fn set_coin_share(&mut self, share: f32) {
        self.engine.set_coin_share(share);
    }

    /// Bring the downed main player back. False if it is not downed.
    pub fn revive_human(&mut self) -> bool {
        self.engine.revive_human()
    }

    /// End the downed main player's life. False if it is not downed.
    pub fn finish_human_death(&mut self) -> bool {
        self.engine.finish_human_death()
    }

    /// 0 playing, 1 won, 2 failed, 3 the main player downed. See `LevelState`.
    pub fn level_state(&self) -> u8 {
        self.engine.level_state() as u8
    }

    /// The field outline, flat `x, y` pairs, counter-clockwise. A copy: it is
    /// read once, at start-up.
    pub fn field_points(&self) -> Vec<f32> {
        self.engine.field.points.iter().flat_map(|p| [p[0], p[1]]).collect()
    }

    /// Who ended the human's last life: a player id, or 0 for its own trail.
    pub fn human_killed_by(&self) -> u8 {
        self.engine.human_killed_by()
    }

    /// Take the human out of play without a death (the lobby), until `respawn`.
    pub fn leave(&mut self) {
        self.engine.leave();
    }

    /// Respawn the human player after death
    pub fn respawn(&mut self) {
        self.engine.respawn();
    }

    /// Is the main player alive (human or autoplay)?
    pub fn is_alive(&self) -> bool {
        self.engine
            .player_entities
            .first()
            .and_then(|&e| self.engine.world.get::<&crate::components::PlayerState>(e).ok())
            .is_some_and(|s| s.alive)
    }

    /// Add a bot player. Returns the player ID (1-based).
    pub fn add_bot(&mut self) -> u8 {
        self.engine.add_bot()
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

    /// Pointer to the kill list for player at index (0-based): ids of the
    /// players this life has killed, oldest first.
    pub fn kills_ptr(&self, idx: u32) -> *const u8 {
        self.engine.render_buf.kill_data(idx as usize).as_ptr()
    }

    /// Length of the kill list for player at index, in ids.
    pub fn kills_len(&self, idx: u32) -> u32 {
        self.engine.render_buf.kill_data(idx as usize).len() as u32
    }

    /// Has the collectibles buffer changed since last check? Consumes the
    /// signal, like `grid_dirty`.
    pub fn collectibles_dirty(&mut self) -> bool {
        std::mem::take(&mut self.engine.collectibles_dirty)
    }

    /// Pointer to the collectibles buffer: `collectible_stride` floats each,
    /// `id, kind, x, y, ttl`.
    pub fn collectibles_ptr(&self) -> *const f32 {
        self.engine.render_buf.collectibles.as_ptr()
    }

    /// Length of the collectibles buffer in floats.
    pub fn collectibles_len(&self) -> u32 {
        self.engine.render_buf.collectibles.len() as u32
    }

    /// Floats per collectible in the collectibles buffer.
    pub fn collectible_stride(&self) -> u32 {
        collectible::COLLECTIBLE_STRIDE as u32
    }

    /// Pointer to this tick's pickups: `collect_event_stride` floats each,
    /// `player_id, kind, x, y, value, collectible_id`.
    pub fn collect_events_ptr(&self) -> *const f32 {
        self.engine.render_buf.collect_events.as_ptr()
    }

    /// Length of this tick's pickups buffer in floats.
    pub fn collect_events_len(&self) -> u32 {
        self.engine.render_buf.collect_events.len() as u32
    }

    /// Floats per pickup in the pickups buffer.
    pub fn collect_event_stride(&self) -> u32 {
        collectible::COLLECT_EVENT_STRIDE as u32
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

    /// Debug: bot waypoints as flat `[id, kind, x, y]` quads (kind 0 = planned
    /// turn, 1 = current target). Copies; call only when the overlay is on.
    pub fn bot_waypoints(&self) -> Vec<f32> {
        let mut out = Vec::new();
        self.engine.bot_waypoints(&mut out);
        out
    }

    /// Serialize the full game state to JSON.
    pub fn snapshot(&self) -> String {
        let snap = self.engine.snapshot();
        serde_json::to_string(&snap).unwrap_or_default()
    }
}

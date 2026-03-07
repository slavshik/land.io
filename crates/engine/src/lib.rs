mod cell;
mod engine;
mod geometry;
mod grid;
mod player;
mod render_buffer;
mod trail;
mod zone;

use wasm_bindgen::prelude::*;

use engine::GameEngine;

#[wasm_bindgen]
pub struct Game {
    engine: GameEngine,
}

#[wasm_bindgen]
impl Game {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            engine: GameEngine::new(),
        }
    }

    /// Set target angle in radians (from joystick atan2). Starts movement on first call.
    pub fn set_target_angle(&mut self, angle: f32) {
        self.engine.set_target_angle(angle);
    }

    /// Advance simulation by dt seconds
    pub fn tick(&mut self, dt: f32) {
        self.engine.tick(dt);
    }

    /// Respawn the player after death
    pub fn respawn(&mut self) {
        self.engine.respawn();
    }

    /// Is the player alive?
    pub fn is_alive(&self) -> bool {
        self.engine.player.alive
    }

    /// Has the grid changed since last check?
    pub fn grid_dirty(&mut self) -> bool {
        let dirty = self.engine.grid_dirty;
        if dirty {
            self.engine.grid_dirty = false;
        }
        dirty
    }

    /// Has the zone polygon changed since last check?
    pub fn zone_dirty(&mut self) -> bool {
        let dirty = self.engine.zone_dirty;
        if dirty {
            self.engine.zone_dirty = false;
        }
        dirty
    }

    // --- Shared memory pointers for zero-copy JS reads ---

    pub fn player_ptr(&self) -> *const f32 {
        self.engine.player_ptr()
    }

    pub fn player_len(&self) -> u32 {
        self.engine.player_len() as u32
    }

    pub fn trail_ptr(&self) -> *const f32 {
        self.engine.trail_ptr()
    }

    pub fn trail_len(&self) -> u32 {
        self.engine.trail_len() as u32
    }

    pub fn grid_cells_ptr(&self) -> *const u8 {
        self.engine.grid_cells_ptr()
    }

    pub fn grid_cells_len(&self) -> u32 {
        self.engine.grid_cells_len() as u32
    }

    pub fn grid_size(&self) -> u32 {
        self.engine.grid.size
    }

    pub fn cell_size(&self) -> f32 {
        self.engine.grid.cell_size
    }

    pub fn zone_polygon_ptr(&self) -> *const f32 {
        self.engine.zone_polygon_ptr()
    }

    pub fn zone_polygon_len(&self) -> u32 {
        self.engine.zone_polygon_len() as u32
    }
}

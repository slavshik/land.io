use crate::geometry;
use crate::grid::Grid;
use crate::player::Player;
use crate::render_buffer::RenderBuffer;
use crate::zone::{self, Zone};

const GRID_SIZE: u32 = 50;
const CELL_SIZE: f32 = 3.0; // 3x player size — debug mode, exposes all edge cases
const PLAYER_SPEED: f32 = 8.0;
const MAX_TRAIL_LENGTH: f32 = 500.0; // world units (10 cells)

// Minimum distance between consecutive trail waypoints
const TRAIL_SAMPLE_DIST: f32 = 0.3;

/// Per-player floats in the render buffer
const PLAYER_STRIDE: usize = 5; // x, y, angle, alive, id

pub struct GameEngine {
    pub grid: Grid,
    pub players: Vec<Player>,
    pub zones: Vec<Zone>,
    pub render_buf: RenderBuffer,
    spawn_counter: u32,
    /// True when the grid has changed and JS should re-read it
    pub grid_dirty: bool,
    /// Per-player zone dirty flags
    pub zone_dirty_flags: Vec<bool>,
}

impl GameEngine {
    pub fn new() -> Self {
        let mut grid = Grid::new(GRID_SIZE, CELL_SIZE);
        let (sx, sy) = grid.spawn_position(0);
        let player = Player::new(1, sx, sy, PLAYER_SPEED, 0);
        let player_zone = zone::create_initial_zone(&mut grid, sx, sy, player.id);

        let mut render_buf = RenderBuffer::new();
        render_buf.ensure_capacity(1);

        Self {
            grid,
            players: vec![player],
            zones: vec![player_zone],
            render_buf,
            spawn_counter: 0,
            grid_dirty: true,
            zone_dirty_flags: vec![true],
        }
    }

    /// JS sends the target angle from joystick (atan2). Applies to human player (index 0).
    pub fn set_target_angle(&mut self, angle: f32) {
        if let Some(player) = self.players.get_mut(0) {
            if !player.alive {
                return;
            }
            player.target_angle = angle;
            if !player.moving {
                player.moving = true;
                player.angle = angle;
            }
        }
    }

    /// Add a bot player. Returns the player ID (1-based u8).
    /// Bots spawn standing still with initial zones.
    pub fn add_bot(&mut self) -> u8 {
        self.spawn_counter += 1;
        let idx = self.players.len();
        let id = (idx + 1) as u8; // IDs are 1-based: human=1, bots=2,3,...
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        let bot = Player::new(id, sx, sy, PLAYER_SPEED, self.spawn_counter);
        let bot_zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);

        self.players.push(bot);
        self.zones.push(bot_zone);
        self.zone_dirty_flags.push(true);
        self.render_buf.ensure_capacity(self.players.len());
        self.grid_dirty = true;

        id
    }

    /// Remove a player by ID. Clears their zone from the grid.
    pub fn remove_player(&mut self, id: u8) {
        if let Some(idx) = self.player_index(id) {
            self.grid.clear_owner(id);
            self.players.remove(idx);
            self.zones.remove(idx);
            self.zone_dirty_flags.remove(idx);
            self.grid_dirty = true;
        }
    }

    /// Number of active players.
    pub fn player_count(&self) -> u8 {
        self.players.len() as u8
    }

    /// Find the Vec index for a player ID.
    fn player_index(&self, id: u8) -> Option<usize> {
        self.players.iter().position(|p| p.id == id)
    }

    pub fn tick(&mut self, dt: f32) {
        let count = self.players.len();
        for idx in 0..count {
            self.tick_player(idx, dt);
        }
        self.update_render_buffer();
    }

    fn tick_player(&mut self, idx: usize, dt: f32) {
        let player = &self.players[idx];
        if !player.alive || !player.moving {
            return;
        }

        // Smooth rotation toward target
        self.players[idx].update_rotation(dt);

        // Move forward
        let (fx, fy) = self.players[idx].forward();
        let speed = self.players[idx].speed;
        let new_x = self.players[idx].x + fx * speed * dt;
        let new_y = self.players[idx].y + fy * speed * dt;

        // Boundary check
        if !self.grid.in_bounds(new_x, new_y) {
            self.kill_player_at(idx);
            return;
        }

        // Self-intersection check (only when trail is active)
        if self.players[idx].outside_zone
            && self.players[idx].trail.check_self_intersection(new_x, new_y)
        {
            self.kill_player_at(idx);
            return;
        }

        // Save pre-move position for exact exit/entry detection
        let prev_x = self.players[idx].x;
        let prev_y = self.players[idx].y;

        // Move player
        self.players[idx].x = new_x;
        self.players[idx].y = new_y;

        // Use polygon check (precise) for exit/entry
        let in_own_zone_polygon = self.zones[idx].contains_point(new_x, new_y);

        if self.players[idx].outside_zone {
            if in_own_zone_polygon {
                // Find exact entry point where movement segment crosses zone polygon
                let entry_point = geometry::segment_polygon_intersection(
                    [prev_x, prev_y],
                    [new_x, new_y],
                    &self.zones[idx].points,
                );
                self.capture_at(idx, entry_point.map(|(pt, _)| pt));
                return;
            }

            // Player is outside their zone with an active trail
            self.maybe_add_trail_point(idx);

            // Trail length death check
            let px = self.players[idx].x;
            let py = self.players[idx].y;
            let trail_len = self.players[idx].trail.length(px, py);
            if trail_len > MAX_TRAIL_LENGTH {
                self.kill_player_at(idx);
            }
        } else if !in_own_zone_polygon {
            // Just left the zone — find exact exit point on zone polygon
            self.players[idx].outside_zone = true;
            let exit_point = geometry::segment_polygon_intersection(
                [prev_x, prev_y],
                [new_x, new_y],
                &self.zones[idx].points,
            );
            // Anchor inside the zone so the rendered trail overlaps the zone edge
            self.players[idx].trail.set_anchor(prev_x, prev_y);
            if let Some((pt, _)) = exit_point {
                self.players[idx].trail.start(pt[0], pt[1]);
            } else {
                self.players[idx].trail.start(new_x, new_y);
            }
        }
    }

    fn capture_at(&mut self, idx: usize, entry_point: Option<[f32; 2]>) {
        let mut points = self.players[idx].trail.points.clone();
        if let Some(pt) = entry_point {
            points.push((pt[0], pt[1]));
        } else {
            points.push((self.players[idx].x, self.players[idx].y));
        }

        let head = [self.players[idx].x, self.players[idx].y];
        zone::capture_territory(&mut self.grid, &mut self.zones[idx], &points, head);

        self.players[idx].trail.clear();
        self.players[idx].outside_zone = false;
        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    fn maybe_add_trail_point(&mut self, idx: usize) {
        let px = self.players[idx].x;
        let py = self.players[idx].y;
        if let Some(&(lx, ly)) = self.players[idx].trail.points.last() {
            let dx = px - lx;
            let dy = py - ly;
            if dx * dx + dy * dy >= TRAIL_SAMPLE_DIST * TRAIL_SAMPLE_DIST {
                self.players[idx].trail.add_point(px, py);
            }
        }
    }

    fn kill_player_at(&mut self, idx: usize) {
        let id = self.players[idx].id;
        self.players[idx].alive = false;
        self.players[idx].trail.clear();
        self.players[idx].outside_zone = false;
        self.grid.clear_owner(id);
        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    /// Respawn the human player (index 0).
    pub fn respawn(&mut self) {
        if self.players.is_empty() {
            return;
        }
        self.spawn_counter += 1;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        let id = self.players[0].id;
        self.players[0].reset(sx, sy);
        self.zones[0] = zone::create_initial_zone(&mut self.grid, sx, sy, id);
        self.grid_dirty = true;
        self.set_zone_dirty(0);
        self.update_render_buffer();
    }

    fn set_zone_dirty(&mut self, idx: usize) {
        if idx < self.zone_dirty_flags.len() {
            self.zone_dirty_flags[idx] = true;
        }
    }

    /// Check & clear zone dirty flag for a player index.
    pub fn consume_zone_dirty(&mut self, idx: usize) -> bool {
        if idx < self.zone_dirty_flags.len() {
            let dirty = self.zone_dirty_flags[idx];
            if dirty {
                self.zone_dirty_flags[idx] = false;
            }
            dirty
        } else {
            false
        }
    }

    fn update_render_buffer(&mut self) {
        self.render_buf.ensure_capacity(self.players.len());

        // Player data: [x, y, angle, alive, id] per player
        self.render_buf.players.clear();
        for player in &self.players {
            self.render_buf.players.push(player.x);
            self.render_buf.players.push(player.y);
            self.render_buf.players.push(player.angle);
            self.render_buf
                .players
                .push(if player.alive { 1.0 } else { 0.0 });
            self.render_buf.players.push(player.id as f32);
        }

        // Trail and zone data per player
        for (idx, player) in self.players.iter().enumerate() {
            // Trail
            player.trail.write_to_buffer(
                player.x,
                player.y,
                &mut self.render_buf.trail_buffers[idx],
            );

            // Zone polygon (only when dirty)
            if idx < self.zone_dirty_flags.len() && self.zone_dirty_flags[idx] {
                self.render_buf.zone_buffers[idx].clear();
                if idx < self.zones.len() {
                    for p in &self.zones[idx].points {
                        self.render_buf.zone_buffers[idx].push(p[0]);
                        self.render_buf.zone_buffers[idx].push(p[1]);
                    }
                }
            }
        }
    }

    // --- Pointer accessors for JS (per-player) ---

    pub fn players_ptr(&self) -> *const f32 {
        self.render_buf.players.as_ptr()
    }

    pub fn players_len(&self) -> usize {
        self.render_buf.players.len()
    }

    pub fn player_stride(&self) -> usize {
        PLAYER_STRIDE
    }

    pub fn trail_ptr(&self, idx: usize) -> *const f32 {
        self.render_buf.trail_data(idx).as_ptr()
    }

    pub fn trail_len(&self, idx: usize) -> usize {
        self.render_buf.trail_data(idx).len()
    }

    pub fn zone_polygon_ptr(&self, idx: usize) -> *const f32 {
        self.render_buf.zone_data(idx).as_ptr()
    }

    pub fn zone_polygon_len(&self, idx: usize) -> usize {
        self.render_buf.zone_data(idx).len()
    }

    pub fn grid_cells_ptr(&self) -> *const u8 {
        self.grid.cells_ptr()
    }

    pub fn grid_cells_len(&self) -> usize {
        self.grid.cells_len()
    }
}

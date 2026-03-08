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

pub struct GameEngine {
    pub grid: Grid,
    pub player: Player,
    pub player_zone: Zone,
    pub render_buf: RenderBuffer,
    spawn_counter: u32,
    /// True when the grid has changed and JS should re-read it
    pub grid_dirty: bool,
    /// True when zone polygon has changed
    pub zone_dirty: bool,
}

impl GameEngine {
    pub fn new() -> Self {
        let mut grid = Grid::new(GRID_SIZE, CELL_SIZE);
        let (sx, sy) = grid.spawn_position(0);
        let player = Player::new(1, sx, sy, PLAYER_SPEED, 0);

        // Create initial zone around spawn
        let player_zone = zone::create_initial_zone(&mut grid, sx, sy, player.id);

        Self {
            grid,
            player,
            player_zone,
            render_buf: RenderBuffer::new(),
            spawn_counter: 0,
            grid_dirty: true,
            zone_dirty: true,
        }
    }

    /// JS sends the target angle from joystick (atan2). Starts movement on first call.
    pub fn set_target_angle(&mut self, angle: f32) {
        if !self.player.alive {
            return;
        }

        self.player.target_angle = angle;

        if !self.player.moving {
            // First input — start moving
            self.player.moving = true;
            self.player.angle = angle;
            // Don't start trail yet — wait until player leaves their zone
        }
    }

    pub fn tick(&mut self, dt: f32) {
        if !self.player.alive || !self.player.moving {
            self.update_render_buffer();
            return;
        }

        // Smooth rotation toward target
        self.player.update_rotation(dt);

        // Move forward (always)
        let (fx, fy) = self.player.forward();
        let new_x = self.player.x + fx * self.player.speed * dt;
        let new_y = self.player.y + fy * self.player.speed * dt;

        // Boundary check
        if !self.grid.in_bounds(new_x, new_y) {
            self.kill_player();
            return;
        }

        // Self-intersection check (only when trail is active)
        if self.player.outside_zone && self.player.trail.check_self_intersection(new_x, new_y) {
            self.kill_player();
            return;
        }

        // Save pre-move position for exact exit/entry detection
        let prev_x = self.player.x;
        let prev_y = self.player.y;

        // Move player
        self.player.x = new_x;
        self.player.y = new_y;

        // Use polygon check (precise) for exit/entry, not grid cell (coarse)
        let in_own_zone_polygon = self.player_zone.contains_point(new_x, new_y);

        if self.player.outside_zone {
            // Check if re-entered own zone → capture.
            // Must happen BEFORE maybe_add_trail_point so we never append an
            // inside-zone vertex to the trail (union_polygon_and_trail assumes
            // the entire trail lies outside the polygon).
            if in_own_zone_polygon {
                // Find exact entry point where movement segment crosses zone polygon
                let entry_point = geometry::segment_polygon_intersection(
                    [prev_x, prev_y],
                    [new_x, new_y],
                    &self.player_zone.points,
                );
                self.capture(entry_point.map(|(pt, _)| pt));
                return;
            }

            // Player is outside their zone with an active trail
            self.maybe_add_trail_point();

            // Trail length death check
            let trail_len = self.player.trail.length(self.player.x, self.player.y);
            if trail_len > MAX_TRAIL_LENGTH {
                self.kill_player();
                return;
            }
        } else {
            // Player is inside their zone
            if !in_own_zone_polygon {
                // Just left the zone — find exact exit point on zone polygon
                self.player.outside_zone = true;
                let exit_point = geometry::segment_polygon_intersection(
                    [prev_x, prev_y],
                    [new_x, new_y],
                    &self.player_zone.points,
                );
                if let Some((pt, _)) = exit_point {
                    self.player.trail.start(pt[0], pt[1]);
                } else {
                    // Fallback: use current position
                    self.player.trail.start(new_x, new_y);
                }
            }
        }

        self.update_render_buffer();
    }

    fn capture(&mut self, entry_point: Option<[f32; 2]>) {
        // Build trail points with exact entry point on zone boundary
        let mut points = self.player.trail.points.clone();
        if let Some(pt) = entry_point {
            points.push((pt[0], pt[1]));
        } else {
            points.push((self.player.x, self.player.y));
        }

        // Head = current player position (inside zone), used to pick correct polygon side
        let head = [self.player.x, self.player.y];
        zone::capture_territory(&mut self.grid, &mut self.player_zone, &points, head);

        self.player.trail.clear();
        self.player.outside_zone = false;
        self.grid_dirty = true;
        self.zone_dirty = true;
        // Sync render buffer immediately: the dirty flags must be consumed by
        // update_render_buffer() BEFORE the JS zone_dirty() getter clears them.
        // If the caller returns early (as tick() does), and JS calls zone_dirty()
        // before the next tick runs update_render_buffer(), the flag would be
        // cleared while the buffer is still stale — permanently breaking the zone.
        self.update_render_buffer();
    }

    fn maybe_add_trail_point(&mut self) {
        if let Some(&(lx, ly)) = self.player.trail.points.last() {
            let dx = self.player.x - lx;
            let dy = self.player.y - ly;
            if dx * dx + dy * dy >= TRAIL_SAMPLE_DIST * TRAIL_SAMPLE_DIST {
                self.player.trail.add_point(self.player.x, self.player.y);
            }
        }
    }

    fn kill_player(&mut self) {
        self.player.alive = false;
        self.player.trail.clear();
        self.player.outside_zone = false;
        self.grid.clear_owner(self.player.id);
        self.grid_dirty = true;
        self.zone_dirty = true;
        self.update_render_buffer();
    }

    pub fn respawn(&mut self) {
        self.spawn_counter += 1;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        self.player.reset(sx, sy);
        self.player_zone = zone::create_initial_zone(&mut self.grid, sx, sy, self.player.id);
        self.grid_dirty = true;
        self.zone_dirty = true;
        self.update_render_buffer();
    }

    fn update_render_buffer(&mut self) {
        // Player data: [x, y, angle, alive]
        self.render_buf.players.clear();
        self.render_buf.players.push(self.player.x);
        self.render_buf.players.push(self.player.y);
        self.render_buf.players.push(self.player.angle);
        self.render_buf.players.push(if self.player.alive { 1.0 } else { 0.0 });

        // Trail data
        self.player.trail.write_to_buffer(
            self.player.x,
            self.player.y,
            &mut self.render_buf.trail,
        );

        // Zone polygon data: [x0, y0, x1, y1, ...]
        // Only re-serialise when the zone has actually changed — zone_dirty is
        // set on capture, kill, and respawn and cleared by the JS zone_dirty()
        // getter after JS has consumed the update.
        if self.zone_dirty {
            self.render_buf.zone_polygon.clear();
            for p in &self.player_zone.points {
                self.render_buf.zone_polygon.push(p[0]);
                self.render_buf.zone_polygon.push(p[1]);
            }
        }
    }

    // --- Pointer accessors for JS ---

    pub fn player_ptr(&self) -> *const f32 {
        self.render_buf.players.as_ptr()
    }

    pub fn player_len(&self) -> usize {
        self.render_buf.players.len()
    }

    pub fn trail_ptr(&self) -> *const f32 {
        self.render_buf.trail.as_ptr()
    }

    pub fn trail_len(&self) -> usize {
        self.render_buf.trail.len()
    }

    pub fn grid_cells_ptr(&self) -> *const u8 {
        self.grid.cells_ptr()
    }

    pub fn grid_cells_len(&self) -> usize {
        self.grid.cells_len()
    }

    pub fn zone_polygon_ptr(&self) -> *const f32 {
        self.render_buf.zone_polygon.as_ptr()
    }

    pub fn zone_polygon_len(&self) -> usize {
        self.render_buf.zone_polygon.len()
    }
}

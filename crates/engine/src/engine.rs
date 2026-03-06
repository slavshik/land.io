use crate::grid::Grid;
use crate::player::Player;
use crate::render_buffer::RenderBuffer;

const GRID_SIZE: u32 = 50;
const PLAYER_SPEED: f32 = 8.0;
const MAX_TRAIL_LENGTH: f32 = 500.0; // world units (10 cells)

// Minimum distance between consecutive trail waypoints
const TRAIL_SAMPLE_DIST: f32 = 0.3;

pub struct GameEngine {
    pub grid: Grid,
    pub player: Player,
    pub render_buf: RenderBuffer,
    spawn_counter: u32,
}

impl GameEngine {
    pub fn new() -> Self {
        let grid = Grid::new(GRID_SIZE);
        let (sx, sy) = grid.spawn_position(0);
        let player = Player::new(1, sx, sy, PLAYER_SPEED, 0);

        Self {
            grid,
            player,
            render_buf: RenderBuffer::new(),
            spawn_counter: 0,
        }
    }

    /// JS sends the target angle from joystick (atan2). Starts movement on first call.
    pub fn set_target_angle(&mut self, angle: f32) {
        if !self.player.alive {
            return;
        }

        self.player.target_angle = angle;

        if !self.player.moving {
            // First input — start moving and begin trail
            self.player.moving = true;
            self.player.angle = angle;
            self.player.trail.start(self.player.x, self.player.y);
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

        // Self-intersection check
        if self.player.trail.check_self_intersection(new_x, new_y) {
            self.kill_player();
            return;
        }

        // Move player
        self.player.x = new_x;
        self.player.y = new_y;

        // Sample trail waypoint if moved far enough from last point
        self.maybe_add_trail_point();

        // Trail length death check
        let trail_len = self.player.trail.length(self.player.x, self.player.y);
        if trail_len > MAX_TRAIL_LENGTH {
            self.kill_player();
            return;
        }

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
        self.update_render_buffer();
    }

    pub fn respawn(&mut self) {
        self.spawn_counter += 1;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        self.player.reset(sx, sy);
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
}

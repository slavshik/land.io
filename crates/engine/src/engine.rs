use hecs::{Entity, World};

use crate::components::*;
use crate::geometry;
use crate::grid::Grid;
use crate::render_buffer::RenderBuffer;
use crate::trail::Trail;
use crate::zone::{self, Zone};

const GRID_SIZE: u32 = 50;
const CELL_SIZE: f32 = 3.0;
const PLAYER_SPEED: f32 = 8.0;
const MAX_TRAIL_LENGTH: f32 = 500.0;
const TRAIL_SAMPLE_DIST: f32 = 0.3;
const ROTATE_SPEED: f32 = 8.0;

/// Per-player floats in the render buffer
const PLAYER_STRIDE: usize = 5; // x, y, angle, alive, id

pub struct GameEngine {
    pub world: World,
    pub grid: Grid,
    pub render_buf: RenderBuffer,
    /// Ordered list of player entities (for stable index-based buffer API)
    pub player_entities: Vec<Entity>,
    spawn_counter: u32,
    pub grid_dirty: bool,
    pub zone_dirty_flags: Vec<bool>,
}

impl GameEngine {
    pub fn new() -> Self {
        let mut world = World::new();
        let mut grid = Grid::new(GRID_SIZE, CELL_SIZE);
        let (sx, sy) = grid.spawn_position(0);

        let player_zone = zone::create_initial_zone(&mut grid, sx, sy, 1);
        let entity = world.spawn((
            Transform::new(sx, sy),
            Steering::new(PLAYER_SPEED),
            PlayerState::new(1, 0),
            Trail::new(),
            player_zone,
            HumanPlayer,
        ));

        let mut render_buf = RenderBuffer::new();
        render_buf.ensure_capacity(1);

        Self {
            world,
            grid,
            render_buf,
            player_entities: vec![entity],
            spawn_counter: 0,
            grid_dirty: true,
            zone_dirty_flags: vec![true],
        }
    }

    /// JS sends the target angle from joystick. Applies to human player (first entity).
    pub fn set_target_angle(&mut self, angle: f32) {
        if let Some(&entity) = self.player_entities.first() {
            // Only apply to human-controlled player
            if self.world.get::<&HumanPlayer>(entity).is_err() {
                return;
            }
            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                return;
            };
            if !state.alive {
                return;
            }
            drop(state);

            if let Ok(mut steering) = self.world.get::<&mut Steering>(entity) {
                if !steering.moving {
                    steering.moving = true;
                    if let Ok(mut transform) = self.world.get::<&mut Transform>(entity) {
                        transform.angle = angle;
                    }
                }
                steering.target_angle = angle;
            }
        }
    }

    /// Add a bot player. Returns the player ID (1-based u8).
    pub fn add_bot(&mut self) -> u8 {
        self.spawn_counter += 1;
        let idx = self.player_entities.len();
        let id = (idx + 1) as u8;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        let bot_zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);

        let entity = self.world.spawn((
            Transform::new(sx, sy),
            Steering::new(PLAYER_SPEED),
            PlayerState::new(id, self.spawn_counter),
            Trail::new(),
            bot_zone,
            BotPlayer,
        ));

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
            self.grid.clear_owner(id);
            self.world.despawn(entity).ok();
            self.player_entities.remove(idx);
            self.zone_dirty_flags.remove(idx);
            self.grid_dirty = true;
        }
    }

    pub fn player_count(&self) -> u8 {
        self.player_entities.len() as u8
    }

    /// Find the index in player_entities for a player ID.
    fn player_index_by_id(&self, id: u8) -> Option<usize> {
        for (idx, &entity) in self.player_entities.iter().enumerate() {
            if let Ok(state) = self.world.get::<&PlayerState>(entity) {
                if state.id == id {
                    return Some(idx);
                }
            }
        }
        None
    }

    pub fn tick(&mut self, dt: f32) {
        let count = self.player_entities.len();
        for idx in 0..count {
            let entity = self.player_entities[idx];
            self.tick_entity(entity, idx, dt);
        }
        self.update_render_buffer();
    }

    fn tick_entity(&mut self, entity: Entity, idx: usize, dt: f32) {
        // Check alive + moving
        {
            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                return;
            };
            let Ok(steering) = self.world.get::<&Steering>(entity) else {
                return;
            };
            if !state.alive || !steering.moving {
                return;
            }
        }

        // Smooth rotation toward target
        {
            let steering = self.world.get::<&Steering>(entity).unwrap();
            let target = steering.target_angle;
            drop(steering);

            let mut transform = self.world.get::<&mut Transform>(entity).unwrap();
            let mut diff = target - transform.angle;
            while diff > std::f32::consts::PI {
                diff -= 2.0 * std::f32::consts::PI;
            }
            while diff < -std::f32::consts::PI {
                diff += 2.0 * std::f32::consts::PI;
            }
            let t = 1.0 - (-ROTATE_SPEED * dt).exp();
            transform.angle += diff * t;
        }

        // Move forward
        let (new_x, new_y, prev_x, prev_y) = {
            let mut transform = self.world.get::<&mut Transform>(entity).unwrap();
            let (fx, fy) = transform.forward();
            let steering = self.world.get::<&Steering>(entity).unwrap();
            let speed = steering.speed;
            drop(steering);

            transform.prev_x = transform.x;
            transform.prev_y = transform.y;
            transform.x += fx * speed * dt;
            transform.y += fy * speed * dt;
            (transform.x, transform.y, transform.prev_x, transform.prev_y)
        };

        // Boundary check
        if !self.grid.in_bounds(new_x, new_y) {
            self.kill_entity(entity, idx);
            return;
        }

        // Self-intersection check (only when trail is active)
        {
            let state = self.world.get::<&PlayerState>(entity).unwrap();
            if state.outside_zone {
                let trail = self.world.get::<&Trail>(entity).unwrap();
                if trail.check_self_intersection(new_x, new_y) {
                    drop(trail);
                    drop(state);
                    self.kill_entity(entity, idx);
                    return;
                }
            }
        }

        // Zone exit/entry detection
        {
            let outside_zone = self.world.get::<&PlayerState>(entity).unwrap().outside_zone;
            let in_own_zone = self.world.get::<&Zone>(entity).unwrap().contains_point(new_x, new_y);

            if outside_zone {
                if in_own_zone {
                    // Find exact entry point
                    let zone = self.world.get::<&Zone>(entity).unwrap();
                    let entry_point = geometry::segment_polygon_intersection(
                        [prev_x, prev_y],
                        [new_x, new_y],
                        &zone.points,
                    );
                    drop(zone);
                    self.capture_at(entity, idx, entry_point.map(|(pt, _)| pt));
                    return;
                }

                // Add trail point if moved enough
                {
                    let trail = self.world.get::<&Trail>(entity).unwrap();
                    let should_add = if let Some(&(lx, ly)) = trail.points.last() {
                        let dx = new_x - lx;
                        let dy = new_y - ly;
                        dx * dx + dy * dy >= TRAIL_SAMPLE_DIST * TRAIL_SAMPLE_DIST
                    } else {
                        false
                    };
                    drop(trail);
                    if should_add {
                        let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
                        trail.add_point(new_x, new_y);
                    }
                }

                // Trail length death check
                {
                    let trail = self.world.get::<&Trail>(entity).unwrap();
                    if trail.length(new_x, new_y) > MAX_TRAIL_LENGTH {
                        drop(trail);
                        self.kill_entity(entity, idx);
                    }
                }
            } else if !in_own_zone {
                // Just left the zone
                let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
                state.outside_zone = true;
                drop(state);

                let zone = self.world.get::<&Zone>(entity).unwrap();
                let exit_point = geometry::segment_polygon_intersection(
                    [prev_x, prev_y],
                    [new_x, new_y],
                    &zone.points,
                );
                drop(zone);

                let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
                trail.set_anchor(prev_x, prev_y);
                if let Some((pt, _)) = exit_point {
                    trail.start(pt[0], pt[1]);
                } else {
                    trail.start(new_x, new_y);
                }
            }
        }
    }

    fn capture_at(&mut self, entity: Entity, idx: usize, entry_point: Option<[f32; 2]>) {
        let (points, head) = {
            let transform = self.world.get::<&Transform>(entity).unwrap();
            let trail = self.world.get::<&Trail>(entity).unwrap();
            let mut points = trail.points.clone();
            let head = [transform.x, transform.y];
            if let Some(pt) = entry_point {
                points.push((pt[0], pt[1]));
            } else {
                points.push((head[0], head[1]));
            }
            (points, head)
        };

        {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            zone::capture_territory(&mut self.grid, &mut zone, &points, head);
        }

        {
            let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
            trail.clear();
        }
        {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.outside_zone = false;
        }

        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    fn kill_entity(&mut self, entity: Entity, idx: usize) {
        let id = {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.alive = false;
            state.outside_zone = false;
            state.id
        };
        {
            let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
            trail.clear();
        }
        self.grid.clear_owner(id);
        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    /// Respawn the human player (first entity).
    pub fn respawn(&mut self) {
        if self.player_entities.is_empty() {
            return;
        }
        let entity = self.player_entities[0];
        self.spawn_counter += 1;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);

        let id = self.world.get::<&PlayerState>(entity).unwrap().id;

        // Reset components
        {
            let mut transform = self.world.get::<&mut Transform>(entity).unwrap();
            *transform = Transform::new(sx, sy);
        }
        {
            let mut steering = self.world.get::<&mut Steering>(entity).unwrap();
            steering.target_angle = 0.0;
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
        {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            *zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);
        }

        self.grid_dirty = true;
        self.set_zone_dirty(0);
        self.update_render_buffer();
    }

    fn set_zone_dirty(&mut self, idx: usize) {
        if idx < self.zone_dirty_flags.len() {
            self.zone_dirty_flags[idx] = true;
        }
    }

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
        self.render_buf.ensure_capacity(self.player_entities.len());

        // Player data: [x, y, angle, alive, id]
        self.render_buf.players.clear();
        for &entity in &self.player_entities {
            let transform = self.world.get::<&Transform>(entity).unwrap();
            let state = self.world.get::<&PlayerState>(entity).unwrap();

            self.render_buf.players.push(transform.x);
            self.render_buf.players.push(transform.y);
            self.render_buf.players.push(transform.angle);
            self.render_buf
                .players
                .push(if state.alive { 1.0 } else { 0.0 });
            self.render_buf.players.push(state.id as f32);
        }

        // Trail and zone data per player
        for (idx, &entity) in self.player_entities.iter().enumerate() {
            let transform = self.world.get::<&Transform>(entity).unwrap();
            let trail = self.world.get::<&Trail>(entity).unwrap();

            trail.write_to_buffer(
                transform.x,
                transform.y,
                &mut self.render_buf.trail_buffers[idx],
            );

            if idx < self.zone_dirty_flags.len() && self.zone_dirty_flags[idx] {
                self.render_buf.zone_buffers[idx].clear();
                let zone = self.world.get::<&Zone>(entity).unwrap();
                for p in &zone.points {
                    self.render_buf.zone_buffers[idx].push(p[0]);
                    self.render_buf.zone_buffers[idx].push(p[1]);
                }
            }
        }
    }

    // --- Pointer accessors for JS ---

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

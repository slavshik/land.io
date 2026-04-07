use std::collections::HashMap;

use hecs::{Entity, World};
use serde::{Serialize, Deserialize};

use crate::bot::{self, BotAI};
use crate::components::*;
use crate::geometry;
use crate::grid::Grid;
use crate::render_buffer::RenderBuffer;
use crate::trail::Trail;
use crate::zone::{self, Zone};

/// Serializable snapshot of the full game state.
#[derive(Serialize, Deserialize)]
pub struct GameSnapshot {
    pub grid: Grid,
    pub spawn_counter: u32,
    pub players: Vec<PlayerSnapshot>,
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

pub const DEFAULT_GRID_SIZE: u32 = 30;
pub const DEFAULT_CELL_SIZE: f32 = 5.0;
const PLAYER_SPEED: f32 = 8.0;
const MAX_TRAIL_LENGTH: f32 = 500.0;
const TRAIL_SAMPLE_DIST: f32 = 0.3;
const ROTATE_SPEED: f32 = 8.0;

/// Fixed timestep for deterministic simulation (60 Hz).
pub const FIXED_DT: f32 = 1.0 / 60.0;

/// Per-player floats in the render buffer
const PLAYER_STRIDE: usize = 7; // x, y, angle, alive, id, dying_progress, hunting

pub struct GameEngine {
    pub world: World,
    pub grid: Grid,
    pub render_buf: RenderBuffer,
    /// Ordered list of player entities (for stable index-based buffer API)
    pub player_entities: Vec<Entity>,
    pub spawn_counter: u32,
    pub grid_dirty: bool,
    pub zone_dirty_flags: Vec<bool>,
    /// Monotonically increasing tick counter (incremented each tick_fixed call).
    pub sim_tick: u32,
    /// Accumulator for fixed-timestep integration (used by tick(dt)).
    accumulator: f32,
    /// Ring buffer of inputs per tick for multiplayer replay/rollback.
    /// Indexed by sim_tick % INPUT_BUFFER_SIZE.
    input_buffer: Vec<HashMap<u8, f32>>,
}

/// Size of the input ring buffer (~2 seconds at 60 Hz).
const INPUT_BUFFER_SIZE: usize = 128;

impl GameEngine {
    pub fn new(grid_size: u32, cell_size: f32) -> Self {
        Self {
            world: World::new(),
            grid: Grid::new(grid_size, cell_size),
            render_buf: RenderBuffer::new(),
            player_entities: Vec::new(),
            spawn_counter: 0,
            grid_dirty: true,
            zone_dirty_flags: Vec::new(),
            sim_tick: 0,
            accumulator: 0.0,
            input_buffer: (0..INPUT_BUFFER_SIZE).map(|_| HashMap::new()).collect(),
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

    /// Add a human-controlled player. Returns the player ID (1-based u8).
    pub fn add_human_player(&mut self) -> u8 {
        self.spawn_counter += 1;
        let idx = self.player_entities.len();
        let id = (idx + 1) as u8;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        let player_zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);

        let entity = self.world.spawn((
            Transform::new(sx, sy),
            Steering::new(PLAYER_SPEED),
            PlayerState::new(id, self.spawn_counter),
            Trail::new(),
            player_zone,
            HumanPlayer,
        ));

        self.player_entities.push(entity);
        self.zone_dirty_flags.push(true);
        self.render_buf.ensure_capacity(self.player_entities.len());
        self.grid_dirty = true;
        id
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
            BotAI::new(self.spawn_counter),
        ));

        self.player_entities.push(entity);
        self.zone_dirty_flags.push(true);
        self.render_buf.ensure_capacity(self.player_entities.len());
        self.grid_dirty = true;

        id
    }

    /// Apply input (target angle) to any player by ID. Used for multiplayer to
    /// set steering for both local and remote players.
    pub fn apply_input(&mut self, player_id: u8, angle: f32) {
        let idx = match self.player_index_by_id(player_id) {
            Some(i) => i,
            None => return,
        };
        let entity = self.player_entities[idx];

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

    /// Store an input for a specific tick in the ring buffer (for multiplayer replay).
    pub fn set_input_for_tick(&mut self, tick: u32, player_id: u8, angle: f32) {
        let slot = (tick as usize) % INPUT_BUFFER_SIZE;
        self.input_buffer[slot].insert(player_id, angle);
    }

    /// Clear the input buffer slot for a specific tick.
    pub fn clear_input_slot(&mut self, tick: u32) {
        let slot = (tick as usize) % INPUT_BUFFER_SIZE;
        self.input_buffer[slot].clear();
    }

    /// Run one tick_fixed() using inputs from the ring buffer at the current sim_tick.
    /// Applies all buffered inputs for this tick, then advances the simulation.
    pub fn tick_with_buffered_inputs(&mut self) {
        let slot = (self.sim_tick as usize) % INPUT_BUFFER_SIZE;
        // Clone to avoid borrow conflict (apply_input borrows &mut self)
        let inputs: Vec<(u8, f32)> = self.input_buffer[slot].drain().collect();
        for (player_id, angle) in inputs {
            self.apply_input(player_id, angle);
        }
        self.tick_fixed();
    }

    /// Add a remote (human) player for multiplayer. No BotAI, no HumanPlayer marker.
    /// Returns the player ID (1-based u8).
    pub fn add_remote_player(&mut self) -> u8 {
        self.spawn_counter += 1;
        let idx = self.player_entities.len();
        let id = (idx + 1) as u8;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        let player_zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);

        let entity = self.world.spawn((
            Transform::new(sx, sy),
            Steering::new(PLAYER_SPEED),
            PlayerState::new(id, self.spawn_counter),
            Trail::new(),
            player_zone,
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
            self.grid.clear_player_trail(id);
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

    /// Get a player's current steering target angle by ID (1-based).
    pub fn get_player_angle(&self, player_id: u8) -> f32 {
        if let Some(idx) = self.player_index_by_id(player_id) {
            let entity = self.player_entities[idx];
            if let Ok(steering) = self.world.get::<&Steering>(entity) {
                return steering.target_angle;
            }
        }
        0.0
    }

    /// Convert a remote/human player into a bot (add BotPlayer + BotAI).
    /// Used after snapshot restore so the late-joiner's local player runs AI.
    pub fn make_player_bot(&mut self, player_id: u8) {
        if let Some(idx) = self.player_index_by_id(player_id) {
            let entity = self.player_entities[idx];
            // Remove HumanPlayer if present
            self.world.remove_one::<HumanPlayer>(entity).ok();
            // Add BotPlayer + BotAI if not already present
            if self.world.get::<&BotPlayer>(entity).is_err() {
                let seed = self.spawn_counter.wrapping_add(player_id as u32 * 7919);
                self.world.insert_one(entity, BotPlayer).ok();
                self.world.insert_one(entity, BotAI::new(seed)).ok();
            }
        }
    }

    /// Convert a bot player into a remote player (remove BotPlayer + BotAI).
    /// Used after snapshot restore so the authority's bot doesn't run AI locally.
    pub fn make_player_remote(&mut self, player_id: u8) {
        if let Some(idx) = self.player_index_by_id(player_id) {
            let entity = self.player_entities[idx];
            self.world.remove_one::<HumanPlayer>(entity).ok();
            self.world.remove_one::<BotPlayer>(entity).ok();
            self.world.remove_one::<BotAI>(entity).ok();
        }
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

    /// Advance simulation by dt seconds using fixed-timestep accumulator.
    /// Internally calls tick_fixed() one or more times to maintain determinism.
    pub fn tick(&mut self, dt: f32) {
        self.accumulator += dt;
        while self.accumulator >= FIXED_DT {
            self.tick_fixed();
            self.accumulator -= FIXED_DT;
        }
    }

    /// Single deterministic simulation step at FIXED_DT.
    /// All game logic runs at exactly 1/60s intervals for cross-client determinism.
    pub fn tick_fixed(&mut self) {
        let dt = FIXED_DT;

        // Bot AI system: update steering for all bots
        self.tick_bots(dt);

        // Dying timer system: countdown and kill when expired
        self.tick_dying(dt);

        let count = self.player_entities.len();
        for idx in 0..count {
            let entity = self.player_entities[idx];
            self.tick_entity(entity, idx, dt);
        }

        // Trail collision system: check all players against all other trails
        self.check_trail_collisions();

        self.update_render_buffer();

        self.sim_tick += 1;
    }

    /// Countdown dying timers. Kill entities whose grace period expired.
    fn tick_dying(&mut self, dt: f32) {
        let mut to_kill: Vec<(Entity, usize)> = Vec::new();

        for (idx, &entity) in self.player_entities.iter().enumerate() {
            let Ok(mut state) = self.world.get::<&mut PlayerState>(entity) else {
                continue;
            };
            if !state.alive || !state.is_dying() {
                continue;
            }
            state.dying_timer -= dt;
            if state.dying_timer <= 0.0 {
                state.dying_timer = -1.0;
                drop(state);
                to_kill.push((entity, idx));
            }
        }

        for (entity, idx) in to_kill {
            self.kill_entity(entity, idx);
        }
    }

    fn tick_bots(&mut self, dt: f32) {
        let world_half = self.grid.world_extent() * 0.5;

        // Collect trail snapshots for all alive, outside-zone players (for ray hunting).
        // Done once before the bot loop so each bot can check all other trails.
        let other_trails = self.collect_trail_snapshots();

        // Collect bots that need respawning
        let mut to_respawn: Vec<(Entity, usize)> = Vec::new();

        for (idx, &entity) in self.player_entities.iter().enumerate() {
            if self.world.get::<&BotPlayer>(entity).is_err() {
                continue;
            }

            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                continue;
            };

            if !state.alive {
                drop(state);
                // Dead bot: count down respawn timer
                let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) else {
                    continue;
                };
                if ai.respawn_timer < 0.0 {
                    ai.respawn_timer = 2.0; // 2 second respawn delay
                }
                ai.respawn_timer -= dt;
                if ai.respawn_timer <= 0.0 {
                    ai.respawn_timer = -1.0;
                    drop(ai);
                    to_respawn.push((entity, idx));
                }
                continue;
            }
            let outside_zone = state.outside_zone;
            let player_id = state.id;
            let is_dying = state.is_dying();
            drop(state);

            let transform = self.world.get::<&Transform>(entity).unwrap();
            let x = transform.x;
            let y = transform.y;
            let angle = transform.angle;
            drop(transform);

            let zone = self.world.get::<&Zone>(entity).unwrap();
            let (zone_cx, zone_cy) = bot::zone_centroid(&zone.points);
            let zone_points = zone.points.clone();
            drop(zone);

            let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) else {
                continue;
            };

            // --- Evasion: highest priority, when dying try to escape to zone ---
            if is_dying && outside_zone {
                ai.try_escape(x, y, angle, &zone_points, &self.grid, player_id);
            }

            // --- Hunting + own-trail avoidance: cast rays when outside zone ---
            if outside_zone && !is_dying {
                ai.check_rays(x, y, angle, player_id, &other_trails, &self.grid);
            }

            // --- Normal planning ---
            if !outside_zone && ai.needs_plan {
                ai.plan(&zone_points, &self.grid, player_id);
            }

            // Compute A* path to current keypoint when needed
            if ai.needs_path {
                ai.compute_path(x, y, &self.grid, player_id);
            }

            let target_angle = ai.update(dt, x, y, outside_zone, zone_cx, zone_cy, world_half);
            drop(ai);

            let mut steering = self.world.get::<&mut Steering>(entity).unwrap();
            steering.target_angle = target_angle;
            if !steering.moving {
                steering.moving = true;
                let mut transform = self.world.get::<&mut Transform>(entity).unwrap();
                transform.angle = target_angle;
            }
        }

        // Respawn dead bots
        for (entity, idx) in to_respawn {
            self.respawn_bot(entity, idx);
        }
    }

    /// Collect trail snapshots for all alive players that are outside their zone.
    /// Used by bot ray checks to detect other players' trails.
    fn collect_trail_snapshots(&self) -> Vec<bot::OtherTrail> {
        let mut trails = Vec::new();
        for &entity in &self.player_entities {
            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                continue;
            };
            if !state.alive || !state.outside_zone {
                continue;
            }
            let pid = state.id;
            drop(state);

            let Ok(trail) = self.world.get::<&Trail>(entity) else {
                continue;
            };
            if trail.points.len() < 2 {
                continue;
            }
            let points = trail.points.clone();
            drop(trail);

            let Ok(transform) = self.world.get::<&Transform>(entity) else {
                continue;
            };
            trails.push(bot::OtherTrail {
                player_id: pid,
                points,
                cur_x: transform.x,
                cur_y: transform.y,
            });
        }
        trails
    }

    fn respawn_bot(&mut self, entity: Entity, idx: usize) {
        self.spawn_counter += 1;
        let (sx, sy) = self.grid.spawn_position(self.spawn_counter);
        let id = self.world.get::<&PlayerState>(entity).unwrap().id;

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
        self.grid.clear_player_trail(id);
        {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            *zone = zone::create_initial_zone(&mut self.grid, sx, sy, id);
        }

        self.grid_dirty = true;
        self.set_zone_dirty(idx);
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
            // Deterministic linear lerp (no transcendentals like exp() that could drift).
            let t = (ROTATE_SPEED * dt).min(1.0);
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

        // Self-intersection check — same as enemy trail crossing: start dying grace period
        {
            let state = self.world.get::<&PlayerState>(entity).unwrap();
            if state.outside_zone && !state.is_dying() {
                let trail = self.world.get::<&Trail>(entity).unwrap();
                if trail.check_self_intersection_segment(prev_x, prev_y, new_x, new_y) {
                    drop(trail);
                    drop(state);
                    let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
                    state.dying_timer = crate::components::DYING_DURATION;
                }
            }
        }

        // Zone exit/entry detection
        {
            let outside_zone = self.world.get::<&PlayerState>(entity).unwrap().outside_zone;
            let in_own_zone = self
                .world
                .get::<&Zone>(entity)
                .unwrap()
                .contains_point(new_x, new_y);

            if outside_zone {
                if in_own_zone {
                    let is_dying = self.world.get::<&PlayerState>(entity).unwrap().is_dying();

                    if is_dying {
                        // Trail self-intersected (death timer ticking) — don't capture.
                        // Just clear the trail and let player survive.
                        self.world.get::<&mut Trail>(entity).unwrap().clear();
                        let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
                        state.outside_zone = false;
                        state.dying_timer = -1.0; // cancel death
                        return;
                    }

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
                        let player_id = self.world.get::<&PlayerState>(entity).unwrap().id;
                        let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
                        let result = trail.add_point(new_x, new_y);
                        drop(trail);
                        if let Some(add_result) = result {
                            self.grid.register_trail_segment(
                                player_id,
                                add_result.segment_index,
                                add_result.from,
                                add_result.to,
                            );
                        }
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

    /// Trail collision: if player A's movement segment crosses player B's trail,
    /// B enters a dying state (grace period). If B captures before it expires, B survives.
    /// Uses cell-level spatial indexing: only checks trail segments in cells along
    /// the attacker's movement, instead of iterating all trail points.
    fn check_trail_collisions(&mut self) {
        // Gather data for all alive players
        let mut player_data: Vec<(Entity, f32, f32, f32, f32, u8, bool, bool)> = Vec::new();
        for &entity in &self.player_entities {
            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                continue;
            };
            if !state.alive {
                continue;
            }
            let id = state.id;
            let outside = state.outside_zone;
            let already_dying = state.is_dying();
            drop(state);

            let transform = self.world.get::<&Transform>(entity).unwrap();
            player_data.push((
                entity,
                transform.prev_x,
                transform.prev_y,
                transform.x,
                transform.y,
                id,
                outside,
                already_dying,
            ));
        }

        // Build O(1) lookup: player_id → index in player_data
        let mut data_by_id: [Option<usize>; 256] = [None; 256];
        for (i, d) in player_data.iter().enumerate() {
            data_by_id[d.5 as usize] = Some(i);
        }

        let mut to_mark_dying: Vec<Entity> = Vec::new();

        for &(_, prev_x, prev_y, cur_x, cur_y, attacker_id, _, _) in &player_data {
            let dx = cur_x - prev_x;
            let dy = cur_y - prev_y;
            if dx * dx + dy * dy < 1e-10 {
                continue;
            }

            // Cell-indexed check: find cells along attacker's movement
            let movement_cells = self.grid.get_cells_line(prev_x, prev_y, cur_x, cur_y);

            // Check committed trail segments in those cells
            for &(col, row) in &movement_cells {
                for &(victim_id, seg_idx) in self.grid.trail_segments_at(col, row) {
                    if victim_id == attacker_id {
                        continue;
                    }

                    let Some(&di) = data_by_id.get(victim_id as usize).and_then(|o| o.as_ref())
                    else {
                        continue;
                    };
                    let (victim_entity, _, _, _, _, _, victim_outside, already_dying) =
                        player_data[di];
                    if !victim_outside || already_dying || to_mark_dying.contains(&victim_entity) {
                        continue;
                    }

                    let trail = self.world.get::<&Trail>(victim_entity).unwrap();
                    if trail.check_segment_intersection(seg_idx, prev_x, prev_y, cur_x, cur_y) {
                        drop(trail);
                        to_mark_dying.push(victim_entity);
                    }
                }
            }

            // Check live segments (last waypoint → current position, not cell-indexed)
            for &(
                victim_entity,
                _,
                _,
                victim_x,
                victim_y,
                victim_id,
                victim_outside,
                already_dying,
            ) in &player_data
            {
                if attacker_id == victim_id
                    || !victim_outside
                    || already_dying
                    || to_mark_dying.contains(&victim_entity)
                {
                    continue;
                }
                let trail = self.world.get::<&Trail>(victim_entity).unwrap();
                if trail.check_live_segment_intersection(
                    prev_x, prev_y, cur_x, cur_y, victim_x, victim_y,
                ) {
                    drop(trail);
                    to_mark_dying.push(victim_entity);
                }
            }
        }

        // Start dying grace period for victims
        for entity in to_mark_dying {
            if let Ok(mut state) = self.world.get::<&mut PlayerState>(entity) {
                if state.alive && !state.is_dying() {
                    state.dying_timer = crate::components::DYING_DURATION;
                }
            }
        }
    }

    fn capture_at(&mut self, entity: Entity, idx: usize, entry_point: Option<[f32; 2]>) {
        // Build trail points array with entry point
        let (trail_points, head) = {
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

        // 1. Expand capturer's zone (union with trail)
        {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            zone::capture_territory(&mut self.grid, &mut zone, &trail_points, head);
        }

        // 2. Cut other players' zones that overlap with the captured area
        let capturer_zone_points = {
            let zone = self.world.get::<&Zone>(entity).unwrap();
            zone.points.clone()
        };
        let capturer_id = self.world.get::<&PlayerState>(entity).unwrap().id;

        // Convert trail to [f32; 2] for geometry functions
        let trail_arr: Vec<[f32; 2]> = trail_points.iter().map(|&(x, y)| [x, y]).collect();

        self.cut_other_zones(entity, capturer_id, &trail_arr, &capturer_zone_points);

        // 3. Clean up capturer state
        {
            let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
            trail.clear();
        }
        self.grid.clear_player_trail(capturer_id);
        {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.outside_zone = false;
            // Survived! Cancel dying grace period
            state.dying_timer = -1.0;
        }
        // Reset bot navigation so it plans a new expansion cycle
        if let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) {
            ai.reset_navigation();
        }

        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    /// Cut all other players' zones that overlap with the captured trail area.
    fn cut_other_zones(
        &mut self,
        capturer_entity: Entity,
        capturer_id: u8,
        trail: &[[f32; 2]],
        capturer_zone: &[[f32; 2]],
    ) {
        // Collect other players' zone data
        let mut victims: Vec<(Entity, usize, [f32; 2])> = Vec::new();
        for (other_idx, &other_entity) in self.player_entities.iter().enumerate() {
            if other_entity == capturer_entity {
                continue;
            }
            let Ok(other_state) = self.world.get::<&PlayerState>(other_entity) else {
                continue;
            };
            if !other_state.alive {
                continue;
            }
            drop(other_state);

            let other_zone = self.world.get::<&Zone>(other_entity).unwrap();
            // Use the fixed interior anchor point (set at spawn, always inside polygon)
            // rather than the live player position which may be outside the zone.
            let victim_head = other_zone.head;
            drop(other_zone);

            victims.push((other_entity, other_idx, victim_head));
        }

        let mut to_kill: Vec<(Entity, usize)> = Vec::new();
        let mut any_zone_cut = false;

        for (victim_entity, victim_idx, victim_head) in victims {
            let victim_zone = self.world.get::<&Zone>(victim_entity).unwrap();
            if victim_zone.points.len() < 3 {
                continue;
            }
            let victim_poly = victim_zone.points.clone();
            drop(victim_zone);

            // Try to cut the victim's zone polygon with the capturer's trail
            let cut_result =
                geometry::cut_trail_from_polygon(&victim_poly, trail, capturer_zone, victim_head);

            let Some(new_poly) = cut_result else {
                continue;
            };

            if polygons_equal_approx(&new_poly, &victim_poly) {
                continue;
            }

            let victim_id = self.world.get::<&PlayerState>(victim_entity).unwrap().id;
            self.transfer_cut_cells(
                victim_id,
                capturer_id,
                &victim_poly,
                &new_poly,
                capturer_zone,
            );
            any_zone_cut = true;

            if new_poly.len() < 3 {
                // Zone destroyed — kill the victim after the loop.
                to_kill.push((victim_entity, victim_idx));
                continue;
            }

            // Rebuild victim ownership from the new polygon.
            self.grid.clear_owner(victim_id);
            {
                let mut zone = self.world.get::<&mut Zone>(victim_entity).unwrap();
                zone.points = new_poly;
                zone.area = geometry::polygon_area(&zone.points);
                zone.update_grid_cells(&mut self.grid);
            }
            self.set_zone_dirty(victim_idx);
        }

        // Re-stamp capturer after all cuts so transferred overlap is guaranteed
        // to belong to capturer in the grid model.
        if any_zone_cut {
            if let Ok(zone) = self.world.get::<&Zone>(capturer_entity) {
                zone.update_grid_cells(&mut self.grid);
            }
            self.grid_dirty = true;
        }

        // Kill victims whose zones were completely destroyed
        for (victim_entity, victim_idx) in to_kill {
            self.kill_entity(victim_entity, victim_idx);
        }
    }

    fn transfer_cut_cells(
        &mut self,
        victim_id: u8,
        capturer_id: u8,
        victim_old_poly: &[[f32; 2]],
        victim_new_poly: &[[f32; 2]],
        capturer_zone: &[[f32; 2]],
    ) {
        if victim_old_poly.is_empty() {
            return;
        }

        // Compute bounding box of the victim's old polygon — only these cells matter.
        let mut min_x = f32::MAX;
        let mut min_y = f32::MAX;
        let mut max_x = f32::MIN;
        let mut max_y = f32::MIN;
        for p in victim_old_poly {
            min_x = min_x.min(p[0]);
            min_y = min_y.min(p[1]);
            max_x = max_x.max(p[0]);
            max_y = max_y.max(p[1]);
        }

        // Convert world bbox to grid cell range
        let half = self.grid.world_extent() * 0.5;
        let cs = self.grid.cell_size;
        let col_min = ((min_x + half) / cs).floor().max(0.0) as u32;
        let col_max = (((max_x + half) / cs).ceil() as u32).min(self.grid.size - 1);
        let row_min = ((min_y + half) / cs).floor().max(0.0) as u32;
        let row_max = (((max_y + half) / cs).ceil() as u32).min(self.grid.size - 1);

        for row in row_min..=row_max {
            for col in col_min..=col_max {
                if self.grid.get(col, row) != victim_id {
                    continue;
                }

                let (wx, wy) = self.grid.cell_to_world(col, row);
                if !geometry::point_in_polygon(wx, wy, victim_old_poly) {
                    continue;
                }
                if geometry::point_in_polygon(wx, wy, victim_new_poly) {
                    continue;
                }
                if geometry::point_in_polygon(wx, wy, capturer_zone) {
                    self.grid.set(col, row, capturer_id);
                }
            }
        }
    }

    fn kill_entity(&mut self, entity: Entity, idx: usize) {
        let id = {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.alive = false;
            state.outside_zone = false;
            state.dying_timer = -1.0;
            state.id
        };
        {
            let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
            trail.clear();
        }
        self.grid.clear_player_trail(id);
        {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            zone.points.clear();
            zone.area = 0.0;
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
        self.grid.clear_player_trail(id);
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

        // Player data: [x, y, angle, alive, id, dying_progress, hunting]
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
            self.render_buf.players.push(state.dying_progress());

            // Hunting flag (1.0 if bot is in hunting mode, 0.0 otherwise)
            let hunting = self.world.get::<&BotAI>(entity)
                .map_or(false, |ai| ai.is_hunting());
            self.render_buf.players.push(if hunting { 1.0 } else { 0.0 });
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

            // Build groove buffer: find exact intersections between trail segments
            // and foreign zone polygon edges. Groove starts/ends precisely at zone boundaries.
            let player_id = self.world.get::<&PlayerState>(entity).unwrap().id;
            let trail_buf = &self.render_buf.trail_buffers[idx];
            let point_count = trail_buf.len() / 2;
            self.render_buf.groove_buffers[idx].clear();

            if point_count >= 2 {
                // Collect foreign zone polygons (clone to avoid borrow issues with hecs)
                let mut foreign_zones: Vec<Vec<[f32; 2]>> = Vec::new();
                for &other_entity in &self.player_entities {
                    let other_state = self.world.get::<&PlayerState>(other_entity).unwrap();
                    if other_state.id == player_id || !other_state.alive {
                        drop(other_state);
                        continue;
                    }
                    drop(other_state);
                    let other_zone = self.world.get::<&Zone>(other_entity).unwrap();
                    if other_zone.points.len() >= 3 {
                        foreign_zones.push(other_zone.points.clone());
                    }
                }

                let is_in_foreign = |x: f32, y: f32| -> bool {
                    for poly in &foreign_zones {
                        if geometry::point_in_polygon(x, y, poly) { return true; }
                    }
                    false
                };

                // Helper: compute inward normal for a polygon edge.
                let edge_inward_normal = |poly: &[[f32; 2]], edge_idx: usize| -> (f32, f32) {
                    let e0 = poly[edge_idx];
                    let e1 = poly[(edge_idx + 1) % poly.len()];
                    let tx = e1[0] - e0[0];
                    let ty = e1[1] - e0[1];
                    let len = (tx * tx + ty * ty).sqrt();
                    if len < 1e-8 { return (0.0, 0.0); }
                    let nx = -ty / len;
                    let ny = tx / len;
                    let mid_x = (e0[0] + e1[0]) * 0.5 + nx * 0.01;
                    let mid_y = (e0[1] + e1[1]) * 0.5 + ny * 0.01;
                    if geometry::point_in_polygon(mid_x, mid_y, poly) {
                        (nx, ny)
                    } else {
                        (-nx, -ny)
                    }
                };

                const EDGE_EPS: f32 = 0.17;
                let buf = &mut self.render_buf.groove_buffers[idx];
                let mut in_run = false;

                for seg in 0..point_count - 1 {
                    let ax = trail_buf[seg * 2];
                    let ay = trail_buf[seg * 2 + 1];
                    let bx = trail_buf[(seg + 1) * 2];
                    let by = trail_buf[(seg + 1) * 2 + 1];

                    // Find all intersections with edge info
                    let mut hits: Vec<(f32, usize, usize)> = Vec::new();
                    for (pi, poly) in foreign_zones.iter().enumerate() {
                        for (t, ei) in geometry::segment_polygon_hits(ax, ay, bx, by, poly) {
                            hits.push((t, pi, ei));
                        }
                    }
                    hits.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());

                    let mut prev_t: f32 = 0.0;
                    let mut prev_inside = is_in_foreign(ax, ay);

                    for &(t, pi, ei) in &hits {
                        if t <= prev_t + 1e-6 || t >= 1.0 - 1e-6 { continue; }
                        let ix = ax + (bx - ax) * t;
                        let iy = ay + (by - ay) * t;
                        let (nx, ny) = edge_inward_normal(&foreign_zones[pi], ei);

                        if prev_inside {
                            // Exiting: end run with helper + intersection
                            if !in_run {
                                if !buf.is_empty() { buf.push(f32::NAN); buf.push(f32::NAN); }
                                let sx = ax + (bx - ax) * prev_t;
                                let sy = ay + (by - ay) * prev_t;
                                buf.push(sx); buf.push(sy);
                            }
                            buf.push(ix + nx * EDGE_EPS); buf.push(iy + ny * EDGE_EPS);
                            buf.push(ix); buf.push(iy);
                            in_run = false;
                        } else {
                            // Entering: start run with intersection + helper
                            if !buf.is_empty() { buf.push(f32::NAN); buf.push(f32::NAN); }
                            buf.push(ix); buf.push(iy);
                            buf.push(ix + nx * EDGE_EPS); buf.push(iy + ny * EDGE_EPS);
                            in_run = true;
                        }

                        prev_t = t;
                        prev_inside = !prev_inside;
                    }

                    // Final sub-segment
                    let end_inside = is_in_foreign(bx, by);
                    if prev_inside {
                        if !in_run {
                            if !buf.is_empty() { buf.push(f32::NAN); buf.push(f32::NAN); }
                            in_run = true;
                            let sx = ax + (bx - ax) * prev_t;
                            let sy = ay + (by - ay) * prev_t;
                            buf.push(sx); buf.push(sy);
                        }
                        buf.push(bx); buf.push(by);
                        if !end_inside { in_run = false; }
                    } else if end_inside {
                        if !buf.is_empty() { buf.push(f32::NAN); buf.push(f32::NAN); }
                        buf.push(bx); buf.push(by);
                        in_run = true;
                    }
                }
            }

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

    pub fn trail_cells_ptr(&self) -> *const u8 {
        self.grid.trail_cells_ptr()
    }

    pub fn trail_cells_len(&self) -> usize {
        self.grid.trail_cells_len()
    }

    pub fn groove_ptr(&self, idx: usize) -> *const f32 {
        self.render_buf.groove_data(idx).as_ptr()
    }

    pub fn groove_len(&self, idx: usize) -> usize {
        self.render_buf.groove_data(idx).len()
    }

    /// Restore engine state from a snapshot (for multiplayer late-join and desync correction).
    /// Clears all entities and rebuilds from the snapshot data.
    pub fn restore_from_snapshot(&mut self, snap: GameSnapshot) {
        // Despawn all existing entities
        for &entity in &self.player_entities {
            self.world.despawn(entity).ok();
        }
        self.player_entities.clear();
        self.zone_dirty_flags.clear();

        // Restore grid (cells only — indices are skipped by serde)
        let size = snap.grid.size;
        let cell_size = snap.grid.cell_size;
        self.grid = Grid::new(size, cell_size);
        // Copy cell ownership from snapshot
        self.grid.cells.copy_from_slice(&snap.grid.cells);

        self.spawn_counter = snap.spawn_counter;

        // Rebuild entities from snapshot
        for ps in &snap.players {
            let entity = if ps.is_human {
                self.world.spawn((
                    ps.transform.clone(),
                    ps.steering.clone(),
                    ps.state.clone(),
                    ps.trail.clone(),
                    ps.zone.clone(),
                    HumanPlayer,
                ))
            } else if let Some(ref ai) = ps.bot_ai {
                self.world.spawn((
                    ps.transform.clone(),
                    ps.steering.clone(),
                    ps.state.clone(),
                    ps.trail.clone(),
                    ps.zone.clone(),
                    BotPlayer,
                    ai.clone(),
                ))
            } else {
                // Remote player (no HumanPlayer, no BotAI)
                self.world.spawn((
                    ps.transform.clone(),
                    ps.steering.clone(),
                    ps.state.clone(),
                    ps.trail.clone(),
                    ps.zone.clone(),
                ))
            };

            self.player_entities.push(entity);
            self.zone_dirty_flags.push(true);
        }

        // Rebuild trail spatial indices in the grid
        for ps in &snap.players {
            let points = &ps.trail.points;
            if points.len() >= 2 {
                for seg_idx in 0..points.len() - 1 {
                    let from = points[seg_idx];
                    let to = points[seg_idx + 1];
                    self.grid.register_trail_segment(ps.state.id, seg_idx, from, to);
                }
            }
        }

        // Update render buffer capacity
        self.render_buf.ensure_capacity(self.player_entities.len());
        self.grid_dirty = true;
    }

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
        }
    }

}

fn polygons_equal_approx(a: &[[f32; 2]], b: &[[f32; 2]]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    for (pa, pb) in a.iter().zip(b.iter()) {
        let dx = pa[0] - pb[0];
        let dy = pa[1] - pb[1];
        if dx * dx + dy * dy > 0.01 {
            return false;
        }
    }
    true
}

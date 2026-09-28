use hecs::{Entity, World};
use serde::{Serialize, Deserialize};

use crate::bot::{self, BotAI};
use crate::collectible::{Body, Collectible, Collectibles};
use crate::components::*;
use crate::field::{Field, EDGE_MARGIN};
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
    /// The field outline. Absent in snapshots older than the field, which
    /// were all the square world.
    #[serde(default)]
    pub field: Option<Field>,
    /// What is lying on the field. Absent in snapshots older than
    /// collectibles.
    #[serde(default)]
    pub collectibles: Vec<Collectible>,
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
fn spawn_point(grid: &Grid, field: &Field, fits: &[bool], seed: u32) -> (f32, f32) {
    grid.spawn_position_where(seed, fits).unwrap_or_else(|| {
        let c = field.centroid();
        (c[0], c[1])
    })
}

/// Per grid cell: is a starting zone centred there wholly inside `field`?
fn spawn_fits(grid: &Grid, field: &Field) -> Vec<bool> {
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

pub const DEFAULT_GRID_SIZE: u32 = 100;
pub const DEFAULT_CELL_SIZE: f32 = 2.0;
pub(crate) const PLAYER_SPEED: f32 = 8.0;
const MAX_TRAIL_LENGTH: f32 = 500.0;
const TRAIL_SAMPLE_DIST: f32 = 0.3;
pub(crate) const ROTATE_SPEED: f32 = 8.0;

/// Per-player floats in the render buffer
/// x, y, angle, alive, id, dying_progress, hunting, zone_share, capture_share,
/// score
const PLAYER_STRIDE: usize = 10;

/// Nanoseconds accumulated per tick phase. Native builds only.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Default)]
pub(crate) struct PhaseTimes {
    pub bots: u128,
    pub entities: u128,
    pub collisions: u128,
    pub render: u128,
}

pub struct GameEngine {
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) phase: PhaseTimes,
    pub world: World,
    pub grid: Grid,
    /// The playing field; its edge is a wall. See `field.rs`.
    pub field: Field,
    pub render_buf: RenderBuffer,
    /// Ordered list of player entities (for stable index-based buffer API)
    pub player_entities: Vec<Entity>,
    spawn_counter: u32,
    pub grid_dirty: bool,
    pub zone_dirty_flags: Vec<bool>,
    /// Round-robin cursor for the zone re-offer. See `update_render_buffer`.
    zone_resync_cursor: usize,
    /// Reused by `resolve_body_collisions`: (entity, x, y, pushed).
    body_scratch: Vec<(Entity, f32, f32, bool)>,
    /// Cells a spawn may use, rebuilt when the field changes. See `spawn_fits`.
    spawn_fits: Vec<bool>,
    /// Skulls and anything else lying on the field. See `collectible.rs`.
    pub collectibles: Collectibles,
    /// Reused by `tick_collectibles`: the living players' bodies.
    collect_bodies: Vec<Body>,
}

impl GameEngine {
    pub fn new(grid_size: u32, cell_size: f32) -> Self {
        let mut world = World::new();
        let mut grid = Grid::new(grid_size, cell_size);
        let field = Field::square(grid.world_extent() * 0.5);
        let fits = spawn_fits(&grid, &field);
        let (sx, sy) = spawn_point(&grid, &field, &fits, 0);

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
            #[cfg(not(target_arch = "wasm32"))]
            phase: PhaseTimes::default(),
            world,
            grid,
            field,
            render_buf,
            player_entities: vec![entity],
            spawn_counter: 0,
            grid_dirty: true,
            zone_dirty_flags: vec![true],
            zone_resync_cursor: 0,
            body_scratch: Vec::new(),
            spawn_fits: fits,
            collectibles: Collectibles::new(),
            collect_bodies: Vec::new(),
        }
    }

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
        let (sx, sy) = spawn_point(&self.grid, &self.field, &self.spawn_fits, self.spawn_counter);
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
        // Phase timing, native builds only (`Instant` does not exist on wasm32
        // and this must cost nothing in the shipped module). The browser-side
        // instrumentation can only see `tick()` as a single 40ms block; this is
        // what splits it. See docs/PERF-WORKER.md.
        #[cfg(not(target_arch = "wasm32"))]
        let mut mark = std::time::Instant::now();
        macro_rules! phase {
            ($field:ident) => {
                // Every phase restarts the clock for the next one, so the last
                // phase's restart is never read. Uniform on purpose.
                #[cfg(not(target_arch = "wasm32"))]
                #[allow(unused_assignments)]
                {
                    self.phase.$field += mark.elapsed().as_nanos();
                    mark = std::time::Instant::now();
                }
            };
        }

        // Bot AI system: update steering for all bots
        self.tick_bots(dt);
        phase!(bots);

        // Dying timer system: countdown and kill when expired
        self.tick_dying(dt);

        // Everyone moves first, then everyone's trail and zone react to where
        // they ended up. Movement reads nothing another player's zone logic
        // writes, so this is the same game as moving-and-reacting one player
        // at a time; the split is the seam where the field edge (and anything
        // else that adjusts positions) goes. See docs/adr/0047.
        let count = self.player_entities.len();
        for idx in 0..count {
            let entity = self.player_entities[idx];
            self.integrate_motion(entity, dt);
        }
        self.resolve_body_collisions();
        for idx in 0..count {
            let entity = self.player_entities[idx];
            self.update_trail_and_zone(entity, idx);
        }
        phase!(entities);

        // Trail collision system: check all players against all other trails
        self.check_trail_collisions();
        phase!(collisions);

        // After every death this tick: the dead collect nothing, and the
        // skulls they dropped start moving now.
        self.tick_collectibles(dt);

        self.update_render_buffer();
        phase!(render);
    }

    /// Countdown dying timers. Kill entities whose grace period expired.
    fn tick_dying(&mut self, dt: f32) {
        let mut to_kill: Vec<(Entity, usize, u8, u8)> = Vec::new();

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
                let (victim, killer) = (state.id, state.dying_killer);
                drop(state);
                to_kill.push((entity, idx, victim, killer));
            }
        }

        for (entity, idx, victim, killer) in to_kill {
            self.credit_kill(killer, victim);
            self.kill_entity(entity, idx);
        }
    }

    /// Debug: every live bot's waypoints as flat `[id, kind, x, y]` quads,
    /// kind 0 = pending loop waypoint, 1 = current target. Not on the per-frame path.
    pub fn bot_waypoints(&self, out: &mut Vec<f32>) {
        out.clear();
        for &entity in &self.player_entities {
            let (Ok(state), Ok(ai)) = (
                self.world.get::<&PlayerState>(entity),
                self.world.get::<&BotAI>(entity),
            ) else {
                continue;
            };
            if !state.alive {
                continue;
            }
            for (i, point) in ai.waypoints().into_iter().enumerate() {
                if let Some([x, y]) = point {
                    let kind = if i < 2 { 0.0 } else { 1.0 };
                    out.extend_from_slice(&[f32::from(state.id), kind, x, y]);
                }
            }
        }
    }

    fn tick_bots(&mut self, dt: f32) {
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
                    ai.respawn_timer = ai.respawn_delay();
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
            let is_dying = state.is_dying();
            drop(state);

            let Ok(transform) = self.world.get::<&Transform>(entity) else {
                continue;
            };
            let x = transform.x;
            let y = transform.y;
            let angle = transform.angle;
            drop(transform);

            let Ok(zone) = self.world.get::<&Zone>(entity) else {
                continue;
            };
            let (zone_cx, zone_cy) = bot::zone_centroid(&zone.points);

            let Ok(trail) = self.world.get::<&Trail>(entity) else {
                continue;
            };

            let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) else {
                continue;
            };

            ai.hunt.tick(dt);
            let hunt_angle = if is_dying {
                ai.hunt.cancel();
                None
            } else {
                ai.hunt.steer(
                    bot::hunting::HuntView {
                        origin: [x, y],
                        angle,
                        field: &self.field,
                    },
                    &self.world,
                    entity,
                    &self.player_entities,
                )
            };
            let target_angle = if let Some(heading) = hunt_angle {
                // The attack invalidates the loop plan; return home once it ends.
                ai.note_hunt(outside_zone);
                heading
            } else if outside_zone {
                ai.steer_outside(
                    x,
                    y,
                    angle,
                    &trail,
                    &zone.points,
                    zone_cx,
                    zone_cy,
                    is_dying,
                    &self.field,
                )
            } else {
                ai.steer_inside(x, y, angle, &self.field)
            };
            drop(ai);
            drop(zone);
            drop(trail);

            let Ok(mut steering) = self.world.get::<&mut Steering>(entity) else {
                continue;
            };
            steering.target_angle = target_angle;
            if !steering.moving {
                steering.moving = true;
                if let Ok(mut transform) = self.world.get::<&mut Transform>(entity) {
                    transform.angle = target_angle;
                }
            }
        }

        // Respawn dead bots
        for (entity, idx) in to_respawn {
            self.respawn_bot(entity, idx);
        }
    }

    /// Respawn a bot with a fresh zone and navigation state.
    fn respawn_bot(&mut self, entity: Entity, idx: usize) {
        self.spawn_counter += 1;
        let (sx, sy) = spawn_point(&self.grid, &self.field, &self.spawn_fits, self.spawn_counter);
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

        if let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) {
            ai.reset_for_respawn();
        }

        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    /// Is this player alive and under way? Nothing else moves or leaves a trail.
    fn is_moving(&self, entity: Entity) -> bool {
        let Ok(state) = self.world.get::<&PlayerState>(entity) else {
            return false;
        };
        let Ok(steering) = self.world.get::<&Steering>(entity) else {
            return false;
        };
        state.alive && steering.moving
    }

    /// Turn toward the target heading and step forward, staying inside the
    /// field. `prev_x/prev_y` is where the step started.
    fn integrate_motion(&mut self, entity: Entity, dt: f32) {
        // Every step starts where the player stands, moving or not. A player
        // standing still can still be shoved (`resolve_body_collisions`), and
        // `prev → cur` is what the trail checks read as this tick's movement;
        // a stale `prev` from ticks ago made one short shove sweep across
        // everything between, killing whoever's trail lay there.
        if let Ok(mut t) = self.world.get::<&mut Transform>(entity) {
            t.prev_x = t.x;
            t.prev_y = t.y;
        }
        if !self.is_moving(entity) {
            return;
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

        // Move forward. The edge of the field is a wall: a step into it is
        // projected back onto it, which keeps the part of the step along the
        // wall, so holding into the edge slides along it.
        let mut transform = self.world.get::<&mut Transform>(entity).unwrap();
        let (fx, fy) = transform.forward();
        let speed = self.world.get::<&Steering>(entity).unwrap().speed;
        transform.prev_x = transform.x;
        transform.prev_y = transform.y;
        let (x, y) = self.field.clamp(
            transform.x + fx * speed * dt,
            transform.y + fy * speed * dt,
            EDGE_MARGIN,
        );
        transform.x = x;
        transform.y = y;
    }

    /// Players are solid discs of equal mass: where two overlap after
    /// moving, each is pushed back half the overlap along the line between
    /// them, then held inside the field again.
    ///
    /// Equal mass is the whole rule. A player driving into one standing still
    /// shoves it at half speed; two driving head-on stall against each other
    /// until one turns away; a glancing hit deflects both. The push lands in
    /// `Transform.x/y` after `prev` was set, so it is part of this tick's step
    /// and the trail rules see it: shoved across someone's trail kills that
    /// trail's owner, shoved into your own kills you. See docs/adr/0048.
    ///
    /// Pairwise over the living players: at ~20 players that is ~190
    /// distance checks, cheaper than keeping a spatial index for it. A few
    /// relaxation passes settle a player caught between two others.
    fn resolve_body_collisions(&mut self) {
        let mut bodies = std::mem::take(&mut self.body_scratch);
        bodies.clear();
        for &entity in &self.player_entities {
            if !self.world.get::<&PlayerState>(entity).is_ok_and(|s| s.alive) {
                continue;
            }
            if let Ok(t) = self.world.get::<&Transform>(entity) {
                bodies.push((entity, t.x, t.y, false));
            }
        }

        let reach = 2.0 * PLAYER_RADIUS;
        for _ in 0..3 {
            let mut any = false;
            for i in 0..bodies.len() {
                for j in (i + 1)..bodies.len() {
                    let dx = bodies[j].1 - bodies[i].1;
                    let dy = bodies[j].2 - bodies[i].2;
                    let d2 = dx * dx + dy * dy;
                    if d2 >= reach * reach {
                        continue;
                    }
                    let d = d2.sqrt();
                    // Exactly on top of each other: any axis will do, but it
                    // must be the same one every time.
                    let (nx, ny) = if d > 1e-6 { (dx / d, dy / d) } else { (1.0, 0.0) };
                    let push = (reach - d) * 0.5;
                    bodies[i].1 -= nx * push;
                    bodies[i].2 -= ny * push;
                    bodies[j].1 += nx * push;
                    bodies[j].2 += ny * push;
                    bodies[i].3 = true;
                    bodies[j].3 = true;
                    any = true;
                }
            }
            if !any {
                break;
            }
            for b in bodies.iter_mut().filter(|b| b.3) {
                (b.1, b.2) = self.field.clamp(b.1, b.2, EDGE_MARGIN);
            }
        }

        for &(entity, x, y, pushed) in &bodies {
            if pushed {
                if let Ok(mut t) = self.world.get::<&mut Transform>(entity) {
                    t.x = x;
                    t.y = y;
                }
            }
        }
        self.body_scratch = bodies;
    }

    /// React to this tick's step: self-intersection, leaving or re-entering
    /// the zone, capture, trail growth and the trail-length limit.
    fn update_trail_and_zone(&mut self, entity: Entity, idx: usize) {
        if !self.is_moving(entity) {
            return;
        }
        let (new_x, new_y, prev_x, prev_y) = {
            let t = self.world.get::<&Transform>(entity).unwrap();
            (t.x, t.y, t.prev_x, t.prev_y)
        };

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
                    state.dying_killer = 0;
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
                        state.dying_killer = 0;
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
        /// (entity, prev_x, prev_y, x, y, id, outside_zone, already_dying)
        type Mover = (Entity, f32, f32, f32, f32, u8, bool, bool);
        let mut player_data: Vec<Mover> = Vec::new();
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

        // (victim, attacker id). The first crossing of a trail takes the kill.
        let mut to_mark_dying: Vec<(Entity, u8)> = Vec::new();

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
                    if !victim_outside || already_dying || to_mark_dying.iter().any(|&(e, _)| e == victim_entity) {
                        continue;
                    }

                    let trail = self.world.get::<&Trail>(victim_entity).unwrap();
                    if trail.check_segment_intersection(seg_idx, prev_x, prev_y, cur_x, cur_y) {
                        drop(trail);
                        to_mark_dying.push((victim_entity, attacker_id));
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
                    || to_mark_dying.iter().any(|&(e, _)| e == victim_entity)
                {
                    continue;
                }
                let trail = self.world.get::<&Trail>(victim_entity).unwrap();
                if trail.check_live_segment_intersection(
                    prev_x, prev_y, cur_x, cur_y, victim_x, victim_y,
                ) {
                    drop(trail);
                    to_mark_dying.push((victim_entity, attacker_id));
                }
            }
        }

        // Start dying grace period for victims
        for (entity, attacker_id) in to_mark_dying {
            if let Ok(mut state) = self.world.get::<&mut PlayerState>(entity) {
                if state.alive && !state.is_dying() {
                    state.dying_timer = crate::components::DYING_DURATION;
                    state.dying_killer = attacker_id;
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
            state.dying_killer = 0;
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

            #[cfg(test)]
            crate::zone_overlap_probe::record_cut_attempt(
                &victim_poly,
                trail,
                capturer_zone,
                &cut_result,
            );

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
            if let Ok(victim) = self.world.get::<&PlayerState>(victim_entity).map(|s| s.id) {
                self.credit_kill(capturer_id, victim);
            }
            // The capturer took the last of it: that is who killed them.
            if let Ok(mut state) = self.world.get::<&mut PlayerState>(victim_entity) {
                state.dying_killer = capturer_id;
            }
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

    /// Add `victim` to `killer`'s kill list. A killer of 0 (a player's own
    /// trail, or running out of trail) credits no one, and neither does a
    /// killer who is already dead: their list went with them.
    fn credit_kill(&mut self, killer: u8, victim: u8) {
        if killer == 0 || killer == victim {
            return;
        }
        let Some(idx) = self.player_index_by_id(killer) else {
            return;
        };
        let Ok(mut state) = self.world.get::<&mut PlayerState>(self.player_entities[idx]) else {
            return;
        };
        if !state.alive {
            return;
        }
        if state.kills.len() >= MAX_KILLS {
            state.kills.remove(0);
        }
        state.kills.push(victim);
    }

    /// Collectibles fly, slide and bounce, then the living players knock them
    /// about or pick them up and score their value. See `collectible.rs`.
    fn tick_collectibles(&mut self, dt: f32) {
        if self.collectibles.items.is_empty() {
            self.collectibles.collected.clear();
            return;
        }
        let mut bodies = std::mem::take(&mut self.collect_bodies);
        bodies.clear();
        let per_second = if dt > 0.0 { 1.0 / dt } else { 0.0 };
        for &entity in &self.player_entities {
            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                continue;
            };
            if !state.alive {
                continue;
            }
            let id = state.id;
            drop(state);
            if let Ok(t) = self.world.get::<&Transform>(entity) {
                bodies.push(Body {
                    id,
                    x: t.x,
                    y: t.y,
                    vx: (t.x - t.prev_x) * per_second,
                    vy: (t.y - t.prev_y) * per_second,
                });
            }
        }
        self.collectibles.tick(dt, &self.field, &bodies);
        self.collect_bodies = bodies;

        for i in 0..self.collectibles.collected.len() {
            let pickup = self.collectibles.collected[i];
            let Some(idx) = self.player_index_by_id(pickup.player) else {
                continue;
            };
            if let Ok(mut state) = self.world.get::<&mut PlayerState>(self.player_entities[idx]) {
                state.score = state.score.saturating_add(pickup.value);
            }
        }
    }

    /// A player dies: it drops a skull where it fell, then leaves play.
    fn kill_entity(&mut self, entity: Entity, idx: usize) {
        self.drop_skull(entity);
        self.end_life(entity, idx);
    }

    /// Throw a skull out of a living player, carrying its momentum.
    fn drop_skull(&mut self, entity: Entity) {
        if !self.world.get::<&PlayerState>(entity).is_ok_and(|s| s.alive) {
            return;
        }
        let speed = if self.is_moving(entity) {
            self.world.get::<&Steering>(entity).map_or(0.0, |s| s.speed)
        } else {
            0.0
        };
        let Ok(t) = self.world.get::<&Transform>(entity) else {
            return;
        };
        let (x, y, angle) = (t.x, t.y, t.angle);
        drop(t);
        self.collectibles.drop_skull(x, y, angle, speed);
    }

    /// Take a player out of play: no zone, no trail, not alive, and nothing
    /// kept from the life. A death and the lobby both end here.
    fn end_life(&mut self, entity: Entity, idx: usize) {
        if let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) {
            ai.hunt.cancel();
        }
        let id = {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.killed_by = state.dying_killer;
            state.alive = false;
            state.outside_zone = false;
            state.dying_timer = -1.0;
            state.dying_killer = 0;
            state.kills.clear();
            state.score = 0;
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

    /// Who ended the human's last life: a player id, or 0 for its own trail.
    pub fn human_killed_by(&self) -> u8 {
        self.player_entities
            .first()
            .and_then(|&e| self.world.get::<&PlayerState>(e).ok())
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

    /// Respawn the human player (first entity).
    pub fn respawn(&mut self) {
        if self.player_entities.is_empty() {
            return;
        }
        let entity = self.player_entities[0];
        // Autoplay respawns through tick_bots; human UI messages must not
        // bypass that delay or reset an active AI excursion.
        if self.world.get::<&HumanPlayer>(entity).is_err() {
            return;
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

    /// Replace the field with a convex outline (flat `x, y` pairs) that fits
    /// inside the grid's world, and start everyone over inside it. Returns
    /// false, changing nothing, if the outline is not convex or does not fit.
    pub fn set_field(&mut self, flat: &[f32]) -> bool {
        if !flat.len().is_multiple_of(2) {
            return false;
        }
        let half = self.grid.world_extent() * 0.5;
        let points: Vec<[f32; 2]> = flat.as_chunks::<2>().0.to_vec();
        if points.iter().any(|p| p[0].abs() > half || p[1].abs() > half) {
            return false;
        }
        let Some(field) = Field::convex(points) else {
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

        // Re-offer one player's zone per tick, whether or not it changed.
        //
        // `zone_dirty_flags` is an edge, not a level: a zone is handed to the
        // renderer once, on the tick it changes, and never again. So a single
        // update that does not make it across leaves the renderer drawing a
        // stale outline — or none at all, if what went missing was the update
        // after a cut — and it stays that way for as long as that player's
        // zone then holds still, which can be the rest of the match. That is
        // the shape of "my territory vanished but I am still alive and still
        // have a trail".
        //
        // Rotating through the players bounds the damage to one cycle. It
        // costs one polygon per tick, which at the measured ceiling of ~300
        // points is ~600 floats — small against the trails already shipped
        // every tick for every player — and the renderer compares before it
        // rebuilds, so an unchanged zone costs nothing beyond the compare.
        if !self.player_entities.is_empty() {
            self.zone_resync_cursor = (self.zone_resync_cursor + 1) % self.player_entities.len();
            let cursor = self.zone_resync_cursor;
            self.set_zone_dirty(cursor);
        }

        // Player data: [x, y, angle, alive, id, dying_progress, hunting,
        //               zone_share, capture_share, score]
        let field_area = self.field_area();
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
                .is_ok_and(|ai| ai.is_hunting());
            self.render_buf.players.push(if hunting { 1.0 } else { 0.0 });

            // Share of the field this player holds, and what the capture on
            // this tick added to it (0 on every other tick). The gain is
            // cleared below, with the capture piece it belongs to.
            let (share, gain) = self
                .world
                .get::<&Zone>(entity)
                .map_or((0.0, 0.0), |z| (z.area / field_area, z.last_capture_gain / field_area));
            self.render_buf.players.push(share);
            self.render_buf.players.push(gain);
            self.render_buf.players.push(state.score as f32);
        }

        self.collectibles.write_render(&mut self.render_buf.collectibles);
        self.collectibles.write_events(&mut self.render_buf.collect_events);

        // Zone polygons for the groove pass, collected ONCE per tick.
        //
        // This used to sit inside the per-player loop below and clone every
        // other player's polygon for every player: at 51 players that is ~2550
        // heap allocations and ~35k point copies per tick. Phase timing put
        // `update_render_buffer` at 96.9% of the whole tick at 50 bots, and
        // this was the bulk of it. The polygons cannot change while the loop
        // runs, so one pass is enough.
        //
        // Points are concatenated into one flat buffer with (owner, range,
        // bbox) metadata alongside, so there is no per-polygon Vec at all.
        let mut zone_pts: Vec<[f32; 2]> = Vec::new();
        let mut zone_meta: Vec<(u8, usize, usize, [f32; 4])> = Vec::new();
        for &other in &self.player_entities {
            let Ok(other_state) = self.world.get::<&PlayerState>(other) else {
                continue;
            };
            if !other_state.alive {
                continue;
            }
            let owner = other_state.id;
            drop(other_state);
            let Ok(other_zone) = self.world.get::<&Zone>(other) else {
                continue;
            };
            if other_zone.points.len() < 3 {
                continue;
            }
            let from = zone_pts.len();
            let mut bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
            for pt in &other_zone.points {
                bb[0] = bb[0].min(pt[0]);
                bb[1] = bb[1].min(pt[1]);
                bb[2] = bb[2].max(pt[0]);
                bb[3] = bb[3].max(pt[1]);
            }
            zone_pts.extend_from_slice(&other_zone.points);
            zone_meta.push((owner, from, zone_pts.len(), bb));
        }

        // Do two axis-aligned boxes overlap? `[min_x, min_y, max_x, max_y]`.
        fn bb_overlap(a: &[f32; 4], b: &[f32; 4]) -> bool {
            a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
        }

        // Reused across players and segments so the inner loops allocate nothing.
        let mut near: Vec<usize> = Vec::new();
        let mut hits: Vec<(f32, usize, usize)> = Vec::new();

        // Trail and zone data per player
        for (idx, &entity) in self.player_entities.iter().enumerate() {
            {
                let kills = &mut self.render_buf.kill_buffers[idx];
                kills.clear();
                if let Ok(state) = self.world.get::<&PlayerState>(entity) {
                    kills.extend_from_slice(&state.kills);
                }
            }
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
                // Whole-trail bounding box: a player's trail is local, so most
                // foreign zones are nowhere near it and can be dropped once
                // here instead of being re-tested for every segment.
                let mut trail_bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
                for i in 0..point_count {
                    let x = trail_buf[i * 2];
                    let y = trail_buf[i * 2 + 1];
                    trail_bb[0] = trail_bb[0].min(x);
                    trail_bb[1] = trail_bb[1].min(y);
                    trail_bb[2] = trail_bb[2].max(x);
                    trail_bb[3] = trail_bb[3].max(y);
                }

                near.clear();
                for (zi, &(owner, _, _, bb)) in zone_meta.iter().enumerate() {
                    if owner != player_id && bb_overlap(&trail_bb, &bb) {
                        near.push(zi);
                    }
                }

                if !near.is_empty() {
                    let poly_of = |zi: usize| -> &[[f32; 2]] {
                        let (_, from, to, _) = zone_meta[zi];
                        &zone_pts[from..to]
                    };

                    let is_in_foreign = |x: f32, y: f32| -> bool {
                        for &zi in &near {
                            let (_, _, _, bb) = zone_meta[zi];
                            if x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3] {
                                continue;
                            }
                            if geometry::point_in_polygon(x, y, poly_of(zi)) {
                                return true;
                            }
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

                    // A groove point is four floats: `x, y, cap_nx, cap_ny`.
                    // The cap normal is the zone edge's inward normal where a
                    // run starts or ends on a zone boundary, and (0, 0)
                    // everywhere else. The renderer uses it to cut the ribbon's
                    // end flush with the zone edge rather than square across
                    // the trail, so an oblique crossing neither pokes out past
                    // the zone nor stops short of it.
                    //
                    // This replaced a pair of "helper" points pushed a fixed
                    // 0.17 inside the boundary, which faked a cap by having the
                    // renderer taper the ribbon to zero width at the first and
                    // last point of a run. That taper is what made entries and
                    // exits look torn, and — because the renderer applied it to
                    // whichever point happened to be last — collapsed the whole
                    // groove to a long wedge on every frame where the live head
                    // point coincided with the last committed trail point.
                    // See docs/RENDER-GROOVE.md.
                    let buf = &mut self.render_buf.groove_buffers[idx];
                    let mut in_run = false;

                    for seg in 0..point_count - 1 {
                        let ax = trail_buf[seg * 2];
                        let ay = trail_buf[seg * 2 + 1];
                        let bx = trail_buf[(seg + 1) * 2];
                        let by = trail_buf[(seg + 1) * 2 + 1];

                        let seg_bb = [ax.min(bx), ay.min(by), ax.max(bx), ay.max(by)];

                        // Find all intersections with edge info
                        hits.clear();
                        for &zi in &near {
                            let (_, _, _, bb) = zone_meta[zi];
                            if !bb_overlap(&seg_bb, &bb) {
                                continue;
                            }
                            for (t, ei) in
                                geometry::segment_polygon_hits(ax, ay, bx, by, poly_of(zi))
                            {
                                hits.push((t, zi, ei));
                            }
                        }
                        hits.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());

                        let mut prev_t: f32 = 0.0;
                        let mut prev_inside = is_in_foreign(ax, ay);

                        for &(t, zi, ei) in &hits {
                            if t <= prev_t + 1e-6 || t >= 1.0 - 1e-6 { continue; }
                            let ix = ax + (bx - ax) * t;
                            let iy = ay + (by - ay) * t;
                            let (nx, ny) = edge_inward_normal(poly_of(zi), ei);

                            if prev_inside {
                                // Leaving the zone: close the run on the boundary.
                                if !in_run {
                                    if !buf.is_empty() { buf.extend_from_slice(&[f32::NAN; 4]); }
                                    let sx = ax + (bx - ax) * prev_t;
                                    let sy = ay + (by - ay) * prev_t;
                                    buf.extend_from_slice(&[sx, sy, 0.0, 0.0]);
                                }
                                buf.extend_from_slice(&[ix, iy, nx, ny]);
                                in_run = false;
                            } else {
                                // Entering the zone: open the run on the boundary.
                                if !buf.is_empty() { buf.extend_from_slice(&[f32::NAN; 4]); }
                                buf.extend_from_slice(&[ix, iy, nx, ny]);
                                in_run = true;
                            }

                            prev_t = t;
                            prev_inside = !prev_inside;
                        }

                        // Final sub-segment. A trail waypoint is never on a zone
                        // boundary, so these points carry no cap.
                        let end_inside = is_in_foreign(bx, by);
                        if prev_inside {
                            if !in_run {
                                if !buf.is_empty() { buf.extend_from_slice(&[f32::NAN; 4]); }
                                in_run = true;
                                let sx = ax + (bx - ax) * prev_t;
                                let sy = ay + (by - ay) * prev_t;
                                buf.extend_from_slice(&[sx, sy, 0.0, 0.0]);
                            }
                            buf.extend_from_slice(&[bx, by, 0.0, 0.0]);
                            if !end_inside { in_run = false; }
                        } else if end_inside {
                            if !buf.is_empty() { buf.extend_from_slice(&[f32::NAN; 4]); }
                            buf.extend_from_slice(&[bx, by, 0.0, 0.0]);
                            in_run = true;
                        }
                    }
                }
            }

            // The ground a capture just won, handed over for one tick and then
            // dropped. Cleared unconditionally: leaving the last one in place
            // would have the renderer raise the same piece again every frame.
            self.render_buf.capture_buffers[idx].clear();
            if let Ok(mut zone) = self.world.get::<&mut Zone>(entity) {
                if !zone.last_capture.is_empty() {
                    for p in &zone.last_capture {
                        self.render_buf.capture_buffers[idx].push(p[0]);
                        self.render_buf.capture_buffers[idx].push(p[1]);
                    }
                    zone.last_capture.clear();
                }
                zone.last_capture_gain = 0.0;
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

    pub fn capture_ptr(&self, idx: usize) -> *const f32 {
        self.render_buf.capture_data(idx).as_ptr()
    }

    pub fn capture_len(&self, idx: usize) -> usize {
        self.render_buf.capture_data(idx).len()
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
            field: Some(self.field.clone()),
            collectibles: self.collectibles.items.clone(),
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

#[cfg(test)]
mod resync_tests {
    use super::*;

    /// Drain whatever flags the opening ticks raise, so what is left is the
    /// rotation and nothing else.
    fn settle(engine: &mut GameEngine, players: usize) {
        for _ in 0..(players * 3) {
            engine.tick(0.016);
            for i in 0..players {
                engine.consume_zone_dirty(i);
            }
        }
    }

    #[test]
    fn a_still_players_zone_is_re_offered_within_one_rotation() {
        // The human stands still unless steered, so nothing in the simulation
        // marks its zone changed — which is exactly the state in which a lost
        // update used to be permanent.
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..3 {
            engine.add_bot();
        }
        let players = engine.player_entities.len();
        settle(&mut engine, players);

        let mut offered = false;
        for _ in 0..players {
            engine.tick(0.016);
            if engine.consume_zone_dirty(0) {
                offered = true;
            }
        }
        assert!(
            offered,
            "a zone that never changes must still be re-offered once per rotation"
        );
    }

    #[test]
    fn every_player_is_re_offered_within_one_rotation() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..5 {
            engine.add_bot();
        }
        let players = engine.player_entities.len();
        settle(&mut engine, players);

        let mut offered = vec![false; players];
        for _ in 0..players {
            engine.tick(0.016);
            for (i, seen) in offered.iter_mut().enumerate() {
                if engine.consume_zone_dirty(i) {
                    *seen = true;
                }
            }
        }
        let missed: Vec<usize> = offered
            .iter()
            .enumerate()
            .filter(|(_, &seen)| !seen)
            .map(|(i, _)| i)
            .collect();
        assert!(missed.is_empty(), "players never re-offered: {missed:?}");
    }
}

#[cfg(test)]
mod dead_human_tests {
    use super::*;

    /// The worker used to skip `tick()` entirely while the human was dead, so
    /// every bot froze for the respawn delay. That gate is gone; this pins the
    /// two things that make it safe to drop: ticking with a dead human does not
    /// bring it back or move it, and the bots carry on.
    #[test]
    fn bots_keep_playing_while_the_human_is_dead() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..5 {
            engine.add_bot();
        }
        for _ in 0..60 {
            engine.tick(0.016);
        }

        let human = engine.player_entities[0];
        engine.kill_entity(human, 0);
        let human_pos = {
            let t = engine.world.get::<&Transform>(human).unwrap();
            (t.x, t.y)
        };
        let bot_pos = |e: &GameEngine| -> Vec<(f32, f32)> {
            e.player_entities[1..]
                .iter()
                .map(|&b| {
                    let t = e.world.get::<&Transform>(b).unwrap();
                    (t.x, t.y)
                })
                .collect()
        };
        let before = bot_pos(&engine);

        // One second: the human's respawn delay.
        for _ in 0..60 {
            engine.tick(0.016);
        }

        let after = bot_pos(&engine);
        let moved = before.iter().zip(&after).filter(|(a, b)| a != b).count();
        assert!(moved > 0, "no bot moved while the human was dead");

        let state = engine.world.get::<&PlayerState>(human).unwrap();
        assert!(!state.alive, "ticking must not revive the human");
        let zone = engine.world.get::<&Zone>(human).unwrap();
        assert!(zone.points.is_empty(), "a dead human must not regain a zone");
        let t = engine.world.get::<&Transform>(human).unwrap();
        assert_eq!((t.x, t.y), human_pos, "a dead human must not move");
    }

    /// The lobby parks the human with `leave` while the bots play on, and
    /// Play brings it in with `respawn`.
    #[test]
    fn leave_parks_the_human_until_respawn() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.add_bot();
        engine.leave();

        let human = engine.player_entities[0];
        assert!(!engine.world.get::<&PlayerState>(human).unwrap().alive);
        assert!(engine.world.get::<&Zone>(human).unwrap().points.is_empty());
        assert_eq!(engine.render_buf.players[3], 0.0, "render buffer must say dead");
        for _ in 0..60 {
            engine.tick(0.016);
        }
        assert!(!engine.world.get::<&PlayerState>(human).unwrap().alive);

        engine.respawn();
        assert!(engine.world.get::<&PlayerState>(human).unwrap().alive);
        assert!(engine.world.get::<&Zone>(human).unwrap().points.len() >= 3);
    }

    /// A crossing's killer is remembered through death; a self-crossing is 0.
    #[test]
    fn killed_by_names_the_killer() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.add_bot();
        let human = engine.player_entities[0];
        engine.world.get::<&mut PlayerState>(human).unwrap().dying_killer = 2;
        engine.kill_entity(human, 0);
        assert_eq!(engine.human_killed_by(), 2);

        engine.respawn();
        engine.kill_entity(human, 0);
        assert_eq!(engine.human_killed_by(), 0);
    }

    /// Autoplay's main player is a bot; `leave` must not strand it.
    #[test]
    fn leave_ignores_autoplay() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.enable_autoplay();
        engine.leave();
        let human = engine.player_entities[0];
        assert!(engine.world.get::<&PlayerState>(human).unwrap().alive);
    }
}

#[cfg(test)]
mod share_tests {
    use super::*;

    const ZONE_SHARE: usize = 7;
    const CAPTURE_SHARE: usize = 8;

    fn human(engine: &GameEngine, field: usize) -> f32 {
        engine.render_buf.players[field]
    }

    /// Drive the human out of its spawn circle and around back into it, a
    /// square loop that closes on its own zone.
    fn drive_a_loop(engine: &mut GameEngine) -> Option<(f32, f32, f32)> {
        let legs = [0.0, std::f32::consts::FRAC_PI_2, std::f32::consts::PI, -std::f32::consts::FRAC_PI_2];
        engine.tick(1.0 / 60.0);
        let mut before = human(engine, ZONE_SHARE);
        for t in 0..600 {
            let leg = (t / 60).min(legs.len() - 1);
            engine.set_target_angle(legs[leg]);
            engine.tick(1.0 / 60.0);
            let gain = human(engine, CAPTURE_SHARE);
            if gain > 0.0 {
                return Some((before, gain, human(engine, ZONE_SHARE)));
            }
            before = human(engine, ZONE_SHARE);
        }
        None
    }

    #[test]
    fn a_capture_reports_its_gain_for_one_tick_and_the_new_share() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let (before, gain, after) = drive_a_loop(&mut engine).expect("the loop never captured");

        assert!(after > before, "a capture must grow the share: {before} -> {after}");
        assert!(
            (after - before - gain).abs() < 1e-4,
            "the reported gain must be what the share grew by: {before} + {gain} != {after}"
        );

        let zone_area = engine.world.get::<&Zone>(engine.player_entities[0]).unwrap().area;
        assert!((after - zone_area / engine.field_area()).abs() < 1e-6);

        engine.tick(1.0 / 60.0);
        assert_eq!(human(&engine, CAPTURE_SHARE), 0.0, "the gain is a one-tick signal");
    }

    #[test]
    fn a_dead_player_holds_no_share() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.tick(1.0 / 60.0);
        assert!(human(&engine, ZONE_SHARE) > 0.0);
        let h = engine.player_entities[0];
        engine.kill_entity(h, 0);
        engine.tick(1.0 / 60.0);
        assert_eq!(human(&engine, ZONE_SHARE), 0.0);
    }
}

#[cfg(test)]
mod field_tests {
    use super::*;

    fn human_pos(engine: &GameEngine) -> (f32, f32) {
        let t = engine.world.get::<&Transform>(engine.player_entities[0]).unwrap();
        (t.x, t.y)
    }

    fn human_alive(engine: &GameEngine) -> bool {
        engine.world.get::<&PlayerState>(engine.player_entities[0]).unwrap().alive
    }

    #[test]
    fn driving_into_the_edge_slides_along_it_instead_of_dying() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let half = engine.grid.world_extent() * 0.5;

        // Mostly right, a little up: into the right wall at a shallow angle.
        // Long enough to reach the wall from anywhere, not long enough for the
        // trail-length limit.
        let heading = 0.3f32;
        let mut at_wall = None;
        for _ in 0..(60 * 25) {
            engine.set_target_angle(heading);
            engine.tick(1.0 / 60.0);
            assert!(human_alive(&engine), "the edge must not kill");
            let (x, y) = human_pos(&engine);
            assert!(x <= half - EDGE_MARGIN + 1e-4, "went through the wall: x={x}");
            if at_wall.is_none() && x >= half - EDGE_MARGIN - 1e-4 {
                at_wall = Some(y);
            }
            if let Some(y0) = at_wall {
                if y - y0 > 3.0 {
                    return; // pinned to the wall and still moving along it
                }
            }
        }
        panic!("never slid along the wall (reached it at y={at_wall:?})");
    }

    #[test]
    fn a_circular_field_holds_every_player_and_zone_inside_it() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..10 {
            engine.add_bot();
        }
        assert!(engine.set_field_circle(64));
        let circle_area = std::f32::consts::PI * (engine.grid.world_extent() * 0.5).powi(2);
        assert!((engine.field_area() / circle_area - 1.0).abs() < 0.01);

        for t in 0..3000 {
            // The human spins so it hits the edge from every direction.
            engine.set_target_angle((t / 90) as f32 * 1.1);
            engine.tick(1.0 / 60.0);
            if !human_alive(&engine) {
                engine.respawn();
            }
            for &e in &engine.player_entities {
                if !engine.world.get::<&PlayerState>(e).unwrap().alive {
                    continue;
                }
                let tr = engine.world.get::<&Transform>(e).unwrap();
                let d = engine.field.depth(tr.x, tr.y);
                assert!(d >= EDGE_MARGIN - 1e-3, "tick {t}: player outside the field, depth {d}");
                for p in &engine.world.get::<&Zone>(e).unwrap().points {
                    let d = engine.field.depth(p[0], p[1]);
                    assert!(d >= -1e-2, "tick {t}: zone point outside the field, depth {d}");
                }
            }
        }
    }

    #[test]
    fn set_field_refuses_a_concave_or_oversized_outline_and_changes_nothing() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let before = engine.field.points.clone();
        let notch = [-50.0, -50.0, 50.0, -50.0, 50.0, 50.0, 0.0, 0.0, -50.0, 50.0];
        assert!(!engine.set_field(&notch));
        let huge = [-500.0, -500.0, 500.0, -500.0, 0.0, 500.0];
        assert!(!engine.set_field(&huge));
        assert!(!engine.set_field(&[-10.0, -10.0, 10.0, -10.0, 0.0, 10.0, 5.0]));
        assert!(!engine.set_field(&[-10.0, -10.0, f32::NAN, -10.0, 0.0, 10.0]));
        assert_eq!(engine.field.points, before);
    }

    #[test]
    fn set_field_respawns_everyone_inside_the_new_field() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        for _ in 0..8 {
            engine.add_bot();
        }
        // A small triangle in one corner of the world.
        assert!(engine.set_field(&[0.0, 0.0, 70.0, 0.0, 0.0, 70.0]));
        for &e in &engine.player_entities {
            let tr = engine.world.get::<&Transform>(e).unwrap();
            assert!(engine.field.contains(tr.x, tr.y, 0.0), "spawned outside at ({}, {})", tr.x, tr.y);
        }
    }
}

#[cfg(test)]
mod body_tests {
    use super::*;
    use std::f32::consts::PI;

    const DT: f32 = 1.0 / 60.0;

    /// A player the test steers by hand: a bot with its AI taken away, so
    /// `tick_bots` leaves it alone.
    fn puppet(engine: &mut GameEngine) -> Entity {
        engine.add_bot();
        let e = *engine.player_entities.last().unwrap();
        engine.world.remove_one::<BotPlayer>(e).unwrap();
        engine.world.remove_one::<BotAI>(e).unwrap();
        e
    }

    fn place(engine: &mut GameEngine, e: Entity, x: f32, y: f32, angle: f32, speed: f32) {
        {
            let mut t = engine.world.get::<&mut Transform>(e).unwrap();
            *t = Transform::new(x, y);
            t.angle = angle;
        }
        let mut s = engine.world.get::<&mut Steering>(e).unwrap();
        s.target_angle = angle;
        s.speed = speed;
        s.moving = speed > 0.0;
    }

    fn pos(engine: &GameEngine, e: Entity) -> (f32, f32) {
        let t = engine.world.get::<&Transform>(e).unwrap();
        (t.x, t.y)
    }

    fn gap(engine: &GameEngine, a: Entity, b: Entity) -> f32 {
        let (ax, ay) = pos(engine, a);
        let (bx, by) = pos(engine, b);
        ((bx - ax).powi(2) + (by - ay).powi(2)).sqrt()
    }

    /// Two puppets side by side on open ground, 4 units apart on x.
    fn pair() -> (GameEngine, Entity, Entity) {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let a = puppet(&mut engine);
        let b = puppet(&mut engine);
        (engine, a, b)
    }

    #[test]
    fn head_on_bodies_never_overlap() {
        let (mut engine, a, b) = pair();
        place(&mut engine, a, -2.0, 0.0, 0.0, 8.0);
        place(&mut engine, b, 2.0, 0.0, PI, 8.0);
        for _ in 0..120 {
            engine.tick(DT);
            assert!(
                gap(&engine, a, b) >= 2.0 * PLAYER_RADIUS - 1e-3,
                "bodies overlap: gap {}",
                gap(&engine, a, b)
            );
        }
    }

    /// Dead on is an unstable balance: the float residue in `sin(PI)` grows
    /// until the two slide off each other sideways. So they stall, then go
    /// round each other — never through.
    #[test]
    fn head_on_players_stall_then_slide_round_not_through() {
        let (mut engine, a, b) = pair();
        place(&mut engine, a, -2.0, 0.0, 0.0, 8.0);
        place(&mut engine, b, 2.0, 0.0, PI, 8.0);
        let mut stalled_ticks = 0;
        let mut swapped = false;
        for _ in 0..180 {
            let (ax0, _) = pos(&engine, a);
            engine.tick(DT);
            let (ax, ay) = pos(&engine, a);
            let (bx, by) = pos(&engine, b);
            if (ax - ax0).abs() < 0.01 {
                stalled_ticks += 1;
            }
            if !swapped && ax >= bx {
                swapped = true;
                assert!(
                    (ay - by).abs() >= 2.0 * PLAYER_RADIUS - 1e-3,
                    "crossed with only {} between them in y",
                    (ay - by).abs()
                );
            }
        }
        assert!(stalled_ticks > 20, "barely stalled: {stalled_ticks} ticks");
        assert!(swapped, "never got past each other");
    }

    #[test]
    fn a_moving_player_shoves_a_standing_one_at_half_speed() {
        let (mut engine, a, b) = pair();
        place(&mut engine, a, -2.0, 0.0, 0.0, 8.0);
        place(&mut engine, b, 0.0, 0.0, 0.0, 0.0);
        for _ in 0..60 {
            engine.tick(DT);
        }
        for e in [a, b] {
            let s = engine.world.get::<&PlayerState>(e).unwrap();
            assert!(s.alive && !s.is_dying(), "a shove alone must not kill anyone");
        }
        let (bx, by) = pos(&engine, b);
        // One second: 8 units of drive, one of which closes the gap, the rest
        // shared equally between the two.
        assert!(bx > 2.5 && bx < 4.5, "b was shoved to x={bx}");
        assert!(by.abs() < 1e-3, "a straight shove moves b straight: y={by}");
        assert!(gap(&engine, a, b) >= 2.0 * PLAYER_RADIUS - 1e-3);
    }

    #[test]
    fn a_glancing_hit_deflects_both() {
        let (mut engine, a, b) = pair();
        // b crosses a's path from below, a little ahead of a.
        place(&mut engine, a, -3.0, 0.0, 0.0, 8.0);
        place(&mut engine, b, 0.0, -3.3, PI / 2.0, 8.0);
        let mut min_gap = f32::MAX;
        for _ in 0..60 {
            engine.tick(DT);
            min_gap = min_gap.min(gap(&engine, a, b));
        }
        assert!(min_gap >= 2.0 * PLAYER_RADIUS - 1e-3, "overlapped: {min_gap}");
        let (_, ay) = pos(&engine, a);
        let (bx, _) = pos(&engine, b);
        assert!(ay.abs() > 0.05, "a was not deflected: y={ay}");
        assert!(bx.abs() > 0.05, "b was not deflected: x={bx}");
    }

    #[test]
    fn a_player_shoved_back_across_its_own_trail_starts_dying() {
        let (mut engine, pusher, victim) = pair();
        // The victim's zone is far away, so everything here is trail. It drives
        // up, then turns right: a vertical trail at x≈0 with the victim to its
        // right.
        place(&mut engine, victim, 0.0, 0.0, PI / 2.0, 8.0);
        for _ in 0..30 {
            engine.tick(DT);
        }
        engine.world.get::<&mut Steering>(victim).unwrap().target_angle = 0.0;
        for _ in 0..20 {
            engine.tick(DT);
        }
        let (vx, vy) = pos(&engine, victim);
        assert!(vx > 1.0, "the victim should be right of its trail: x={vx}");
        {
            let s = engine.world.get::<&PlayerState>(victim).unwrap();
            assert!(s.alive && !s.is_dying() && s.outside_zone, "set-up went wrong");
        }

        // Now crawl right while a fast player rams it head-on from the right.
        engine.world.get::<&mut Steering>(victim).unwrap().speed = 1.0;
        place(&mut engine, pusher, vx + 1.2, vy, PI, 8.0);
        for _ in 0..60 {
            engine.tick(DT);
            let s = engine.world.get::<&PlayerState>(victim).unwrap();
            if s.is_dying() || !s.alive {
                return;
            }
        }
        panic!("shoved back across its own trail without consequence, now at {:?}", pos(&engine, victim));
    }

    #[test]
    fn a_shove_never_pushes_anyone_out_of_the_field() {
        let (mut engine, a, b) = pair();
        let half = engine.grid.world_extent() * 0.5;
        // b stands against the right wall, a rams it into the wall.
        place(&mut engine, b, half - EDGE_MARGIN, 0.0, 0.0, 0.0);
        place(&mut engine, a, half - 4.0, 0.0, 0.0, 8.0);
        for _ in 0..90 {
            engine.tick(DT);
            for e in [a, b] {
                let (x, y) = pos(&engine, e);
                assert!(engine.field.depth(x, y) >= EDGE_MARGIN - 1e-3, "pushed out: ({x}, {y})");
            }
        }
    }
}

#[cfg(test)]
mod kill_tests {
    use super::*;
    use std::f32::consts::PI;

    const DT: f32 = 1.0 / 60.0;

    /// A bot with its AI taken away, steered by the test.
    fn puppet(engine: &mut GameEngine) -> Entity {
        engine.add_bot();
        let e = *engine.player_entities.last().unwrap();
        engine.world.remove_one::<BotPlayer>(e).unwrap();
        engine.world.remove_one::<BotAI>(e).unwrap();
        e
    }

    fn place(engine: &mut GameEngine, e: Entity, x: f32, y: f32, angle: f32) {
        {
            let mut t = engine.world.get::<&mut Transform>(e).unwrap();
            *t = Transform::new(x, y);
            t.angle = angle;
        }
        let mut s = engine.world.get::<&mut Steering>(e).unwrap();
        s.target_angle = angle;
        s.moving = true;
    }

    fn state(engine: &GameEngine, e: Entity) -> PlayerState {
        (*engine.world.get::<&PlayerState>(e).unwrap()).clone()
    }

    /// The victim lays a vertical trail at x≈0; the killer then drives
    /// across it from the left.
    fn cross_a_trail() -> (GameEngine, Entity, Entity) {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let killer = puppet(&mut engine);
        let victim = puppet(&mut engine);
        place(&mut engine, victim, 0.0, 0.0, PI / 2.0);
        for _ in 0..30 {
            engine.tick(DT);
        }
        place(&mut engine, killer, -3.0, 2.0, 0.0);
        for _ in 0..60 {
            engine.tick(DT);
        }
        (engine, killer, victim)
    }

    #[test]
    fn crossing_a_trail_credits_the_kill_to_whoever_crossed_it() {
        let (engine, killer, victim) = cross_a_trail();
        let v = state(&engine, victim);
        assert!(!v.alive, "the victim should be dead");
        assert_eq!(state(&engine, killer).kills, vec![v.id]);
        assert_eq!(engine.render_buf.kill_data(1), &[v.id][..]);
    }

    #[test]
    fn dying_forgets_your_own_kills() {
        let (mut engine, killer, _) = cross_a_trail();
        let idx = engine.player_entities.iter().position(|&e| e == killer).unwrap();
        engine.kill_entity(killer, idx);
        engine.tick(DT);
        assert!(state(&engine, killer).kills.is_empty());
        assert!(engine.render_buf.kill_data(idx).is_empty());
    }

    #[test]
    fn destroying_a_whole_zone_credits_the_capturer() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let killer = puppet(&mut engine);
        let victim = puppet(&mut engine);
        let [cx, cy] = engine.world.get::<&Zone>(victim).unwrap().head;
        // A trail slicing through the victim's starting circle, closing a
        // capture whose new zone takes the circle's anchor point.
        let r = zone::INITIAL_ZONE_RADIUS + 3.0;
        let trail = [[cx - r, cy + 1.0], [cx + r, cy + 1.0]];
        let won = [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + 1.0], [cx - r, cy + 1.0]];
        let killer_id = state(&engine, killer).id;
        engine.cut_other_zones(killer, killer_id, &trail, &won);
        let v = state(&engine, victim);
        assert!(!v.alive, "the victim's zone should be gone");
        assert_eq!(state(&engine, killer).kills, vec![v.id]);
    }

    #[test]
    fn getting_home_inside_the_grace_period_credits_no_one() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let killer = puppet(&mut engine);
        let victim = puppet(&mut engine);
        let killer_id = state(&engine, killer).id;
        // The victim's trail was just crossed, and it is back in its own zone.
        let [hx, hy] = engine.world.get::<&Zone>(victim).unwrap().head;
        place(&mut engine, victim, hx, hy, 0.0);
        {
            let mut s = engine.world.get::<&mut PlayerState>(victim).unwrap();
            s.outside_zone = true;
            s.dying_timer = DYING_DURATION;
            s.dying_killer = killer_id;
        }
        for _ in 0..60 {
            engine.tick(DT);
        }
        assert!(state(&engine, victim).alive, "the victim should have escaped");
        assert!(state(&engine, killer).kills.is_empty());
    }

    #[test]
    fn a_long_streak_forgets_its_oldest_kills() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let killer = puppet(&mut engine);
        let killer_id = state(&engine, killer).id;
        for victim in 0..(MAX_KILLS as u8 + 6) {
            engine.credit_kill(killer_id, victim.wrapping_add(10));
        }
        let kills = state(&engine, killer).kills;
        assert_eq!(kills.len(), MAX_KILLS);
        assert_eq!(kills.first(), Some(&16), "the six oldest should be gone");
        assert_eq!(kills.last(), Some(&(MAX_KILLS as u8 + 15)));
    }

    #[test]
    fn crossing_your_own_trail_credits_no_one() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let a = puppet(&mut engine);
        place(&mut engine, a, 0.0, 0.0, PI / 2.0);
        // A tight left-hand spiral closes on its own trail.
        for _ in 0..240 {
            let angle = engine.world.get::<&Transform>(a).unwrap().angle;
            engine.world.get::<&mut Steering>(a).unwrap().target_angle = angle + 1.0;
            engine.tick(DT);
            if !state(&engine, a).alive {
                break;
            }
        }
        assert!(!state(&engine, a).alive, "the spiral never closed on itself");
        for &e in &engine.player_entities {
            assert!(state(&engine, e).kills.is_empty(), "someone was credited");
        }
    }
}

#[cfg(test)]
mod autoplay_tests;

#[cfg(test)]
mod spawn_tests {
    use super::*;

    fn spawns(engine: &GameEngine) -> Vec<(f32, f32)> {
        engine
            .player_entities
            .iter()
            .map(|&p| {
                let t = engine.world.get::<&Transform>(p).unwrap();
                (t.x, t.y)
            })
            .collect()
    }

    /// Regression: on a round field with ~20+ bots, the old picker ran out of
    /// clear cells inside the circle and put the rest on the field's centre,
    /// on top of each other. Up to the URL maximum of 50 bots, every starting
    /// zone must now be separate and inside the field.
    #[test]
    fn many_bots_on_a_round_field_spawn_apart() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        assert!(engine.set_field_circle(64));
        for _ in 0..50 {
            engine.add_bot();
        }
        let pos = spawns(&engine);
        let need = zone::INITIAL_ZONE_RADIUS + EDGE_MARGIN;
        for (i, &(x, y)) in pos.iter().enumerate() {
            assert!(engine.field.contains(x, y, need), "player {i} spawned with its zone outside the field");
            for &(u, w) in &pos[i + 1..] {
                let d = ((x - u).powi(2) + (y - w).powi(2)).sqrt();
                assert!(d >= 2.0 * zone::INITIAL_ZONE_RADIUS, "two players spawned {d} apart");
            }
        }
    }
}

#[cfg(test)]
mod collectible_tests {
    use super::*;
    use crate::collectible::{Kind, PICKUP_DELAY};

    const DT: f32 = 1.0 / 60.0;

    /// A bot with its AI taken away, steered by the test.
    fn puppet(engine: &mut GameEngine) -> (Entity, usize) {
        engine.add_bot();
        let idx = engine.player_entities.len() - 1;
        let e = engine.player_entities[idx];
        engine.world.remove_one::<BotPlayer>(e).unwrap();
        engine.world.remove_one::<BotAI>(e).unwrap();
        (e, idx)
    }

    fn place(engine: &mut GameEngine, e: Entity, x: f32, y: f32, angle: f32, moving: bool) {
        {
            let mut t = engine.world.get::<&mut Transform>(e).unwrap();
            *t = Transform::new(x, y);
            t.angle = angle;
        }
        let mut s = engine.world.get::<&mut Steering>(e).unwrap();
        s.target_angle = angle;
        s.moving = moving;
    }

    fn state(engine: &GameEngine, e: Entity) -> PlayerState {
        (*engine.world.get::<&PlayerState>(e).unwrap()).clone()
    }

    /// A skull lying still at `(x, y)`, ready to collect.
    fn resting_skull(engine: &mut GameEngine, x: f32, y: f32) {
        engine.collectibles.spawn(Kind::Skull, [x, y], [0.0, 0.0], 0.0, 0.0);
        if let Some(s) = engine.collectibles.items.last_mut() {
            s.age = PICKUP_DELAY;
        }
    }

    #[test]
    fn a_death_drops_one_skull_where_the_player_fell() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let (e, idx) = puppet(&mut engine);
        place(&mut engine, e, 10.0, -20.0, 0.0, true);
        engine.kill_entity(e, idx);
        assert_eq!(engine.collectibles.items.len(), 1);
        let s = &engine.collectibles.items[0];
        assert_eq!((s.kind, s.x, s.y), (Kind::Skull, 10.0, -20.0));

        engine.kill_entity(e, idx);
        assert_eq!(engine.collectibles.items.len(), 1, "the dead do not die twice");
    }

    #[test]
    fn leaving_for_the_lobby_drops_nothing() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.leave();
        assert!(engine.collectibles.items.is_empty());
    }

    #[test]
    fn driving_over_a_resting_skull_scores_it() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let (e, idx) = puppet(&mut engine);
        place(&mut engine, e, 0.0, 30.0, 0.0, true);
        resting_skull(&mut engine, 3.0, 30.0);

        let mut events = 0;
        for _ in 0..30 {
            engine.tick(DT);
            events += engine.render_buf.collect_events.len();
        }
        let id = state(&engine, e).id;
        assert_eq!(state(&engine, e).score, Kind::Skull.value());
        assert!(engine.collectibles.items.is_empty());
        assert_eq!(events, crate::collectible::COLLECT_EVENT_STRIDE, "one event, on one tick");
        assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 9], Kind::Skull.value() as f32);
        assert_eq!(engine.render_buf.players[idx * PLAYER_STRIDE + 4], f32::from(id));
    }

    #[test]
    fn dying_clears_the_score_and_the_dead_collect_nothing() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        let (e, idx) = puppet(&mut engine);
        place(&mut engine, e, 0.0, 30.0, 0.0, false);
        engine.world.get::<&mut PlayerState>(e).unwrap().score = 40;
        engine.kill_entity(e, idx);
        assert_eq!(state(&engine, e).score, 0);

        engine.collectibles.clear();
        resting_skull(&mut engine, 0.0, 30.0);
        engine.tick(DT);
        assert_eq!(engine.collectibles.items.len(), 1, "a corpse picks nothing up");
    }
}

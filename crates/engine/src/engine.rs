//! The simulation: `GameEngine` owns the world and runs one tick in a fixed
//! order. Each system lives in its own file below as an `impl GameEngine`
//! block; `tick` is the one place that says what runs when.

mod bots;
mod capture;
mod collectibles;
mod level;
mod life;
mod movement;
mod render;
mod roster;
mod snapshot;
mod trail_hits;
#[cfg(test)]
mod tests;

use hecs::{Entity, World};

use crate::collectible::{Body, Collectibles};
use crate::components::*;
use crate::field::Field;
use crate::render_buffer::RenderBuffer;
use crate::territory::grid::Grid;
use crate::territory::trail::Trail;
use crate::territory::zone;

pub use level::LevelState;
use roster::{spawn_fits, spawn_point};

pub const DEFAULT_GRID_SIZE: u32 = 100;
pub const DEFAULT_CELL_SIZE: f32 = 2.0;
pub(crate) const PLAYER_SPEED: f32 = 8.0;
const MAX_TRAIL_LENGTH: f32 = 500.0;
const TRAIL_SAMPLE_DIST: f32 = 0.3;
pub(crate) const ROTATE_SPEED: f32 = 8.0;

/// Per-player floats in the render buffer
/// x, y, angle, alive, id, dying_progress, hunting, zone_share, capture_share,
/// score, skulls, coins, cut_at (-1 when not dying)
const PLAYER_STRIDE: usize = 13;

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
    /// Skulls, coins and anything else lying on the field. See
    /// `collectible.rs`.
    pub collectibles: Collectibles,
    /// The collectibles buffer was rewritten since the worker last took it.
    /// Consumed like `grid_dirty`: the set changes only on a drop, a pickup
    /// or an expiry, so the worker sends it only then.
    pub collectibles_dirty: bool,
    /// Reused by `tick_collectibles`: the living players' bodies.
    collect_bodies: Vec<Body>,
    /// The groove pass's scratch and per-trail caches. See `render.rs`.
    groove: render::GrooveScratch,
    /// Reused by `tick_bots`: the box round each player's trail, for hunting.
    hunt_boxes: Vec<[f32; 4]>,
    /// The main player's target share of the field, beyond `start_area`;
    /// 0 is endless play. See `level.rs`.
    win_share: f32,
    /// The main player's zone area when the level was configured.
    start_area: f32,
    level_state: LevelState,
    /// Bot respawns left, shared by every bot; `None` is unlimited.
    bot_respawns: Option<u32>,
    /// Share of a killed player's cells that get a coin; the level's knob for
    /// how many coins it hands out. See `level.rs`.
    coin_share: f32,
    /// Revives the main player has left in this level. See `life.rs`.
    revives: u32,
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
        let collectibles = Collectibles::new(grid.size, grid.cell_size);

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
            collectibles,
            collectibles_dirty: true,
            collect_bodies: Vec::new(),
            groove: render::GrooveScratch::default(),
            hunt_boxes: Vec::new(),
            win_share: 0.0,
            start_area: 0.0,
            level_state: LevelState::Playing,
            bot_respawns: None,
            coin_share: crate::collectible::COIN_SHARE,
            revives: 0,
        }
    }

    pub fn player_count(&self) -> u8 {
        self.player_entities.len() as u8
    }

    /// Find the index in player_entities for a player ID.
    pub(super) fn player_index_by_id(&self, id: u8) -> Option<usize> {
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
        // Time only runs forward. A negative step sent systems that walk
        // their state forward in `dt`-sized pieces into a loop with no end,
        // freezing the simulation for good (ADR 117); NaN poisons positions.
        // Such a step is a step of nothing.
        let dt = if dt.is_finite() { dt.max(0.0) } else { 0.0 };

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

        // Pickups are reported per tick; a capture below can already make one.
        self.collectibles.begin_tick();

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
        self.update_level_state();

        self.update_render_buffer();
        phase!(render);
    }
}

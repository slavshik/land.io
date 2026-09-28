//! The engine side of collectibles: what a death leaves behind, and the
//! living players picking it up for points. See `crate::collectible` and
//! docs/adr/0073.

use hecs::Entity;

use crate::collectible::{Body, Kind};
use crate::components::*;

use super::GameEngine;

impl GameEngine {
    /// Collectibles age out, then every living player takes the ready ones
    /// it touches. Every pickup this tick, by touch or by a capture, is
    /// tallied here.
    pub(super) fn tick_collectibles(&mut self, dt: f32) {
        let mut bodies = std::mem::take(&mut self.collect_bodies);
        bodies.clear();
        if !self.collectibles.items.is_empty() {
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
                    bodies.push(Body { id, x: t.x, y: t.y });
                }
            }
        }
        self.collectibles.tick(dt, &bodies);
        self.collect_bodies = bodies;

        for i in 0..self.collectibles.collected.len() {
            let pickup = self.collectibles.collected[i];
            let Some(idx) = self.player_index_by_id(pickup.player) else {
                continue;
            };
            if let Ok(mut state) = self.world.get::<&mut PlayerState>(self.player_entities[idx]) {
                state.score = state.score.saturating_add(pickup.value);
                let tally = &mut state.collected[pickup.kind as usize];
                *tally = tally.saturating_add(1);
            }
        }
    }

    /// What a living player leaves when it dies: a skull where it fell and,
    /// when someone killed it, a coin on every grid cell its zone still
    /// held. A zone a capture swallowed whole is already the capturer's
    /// ground by now, so that kill leaves the skull alone.
    pub(super) fn drop_loot(&mut self, entity: Entity) {
        let Ok(state) = self.world.get::<&PlayerState>(entity) else {
            return;
        };
        if !state.alive {
            return;
        }
        let (id, killer) = (state.id, state.dying_killer);
        drop(state);
        let Ok(t) = self.world.get::<&Transform>(entity) else {
            return;
        };
        let (x, y) = (t.x, t.y);
        drop(t);

        self.collectibles.drop_skull(x, y);
        if killer == 0 || killer == id {
            return;
        }
        let n = self.grid.size;
        for (i, &owner) in self.grid.cells.iter().enumerate() {
            if owner != id {
                continue;
            }
            let (cx, cy) = self.grid.cell_to_world(i as u32 % n, i as u32 / n);
            if !self.collectibles.spawn(Kind::Coin, cx, cy) {
                break;
            }
        }
    }
}

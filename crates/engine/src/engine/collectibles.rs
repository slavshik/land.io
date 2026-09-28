//! The engine side of collectibles: ticking them against the living
//! players, scoring pickups, and the skull a death drops. See
//! `crate::collectible` and docs/adr/0071.

use hecs::Entity;

use crate::collectible::Body;
use crate::components::*;

use super::GameEngine;

impl GameEngine {
    /// Collectibles fly, slide and bounce, then the living players knock them
    /// about or pick them up and score their value. See `collectible.rs`.
    pub(super) fn tick_collectibles(&mut self, dt: f32) {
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

    /// Throw a skull out of a living player, carrying its momentum.
    pub(super) fn drop_skull(&mut self, entity: Entity) {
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
}

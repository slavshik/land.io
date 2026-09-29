//! Dying, kill credit, and taking a player out of play.

use hecs::Entity;

use crate::bot::BotAI;
use crate::components::*;
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;

use super::GameEngine;

impl GameEngine {
    /// Countdown dying timers. Kill entities whose grace period expired.
    pub(super) fn tick_dying(&mut self, dt: f32) {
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

    /// Add `victim` to `killer`'s kill list. A killer of 0 (a player's own
    /// trail, or running out of trail) credits no one, and neither does a
    /// killer who is already dead: their list went with them.
    pub(super) fn credit_kill(&mut self, killer: u8, victim: u8) {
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

    /// A player dies: it leaves its loot (a skull, and coins if it was
    /// killed), then leaves play.
    pub(super) fn kill_entity(&mut self, entity: Entity, idx: usize) {
        self.drop_loot(entity);
        self.end_life(entity, idx);
    }

    /// Take a player out of play: no zone, no trail, not alive, and nothing
    /// kept from the life. A death and the lobby both end here.
    pub(super) fn end_life(&mut self, entity: Entity, idx: usize) {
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
            state.cut_at = None;
            state.kills.clear();
            state.score = 0;
            state.collected = [0; crate::collectible::KIND_COUNT];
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
}

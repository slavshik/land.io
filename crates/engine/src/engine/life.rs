//! Dying, kill credit, and taking a player out of play.

use hecs::Entity;

use crate::bot::BotAI;
use crate::components::*;
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;

use super::{GameEngine, LevelState};

impl GameEngine {
    /// Countdown dying timers. Kill entities whose grace period expired.
    pub(super) fn tick_dying(&mut self, dt: f32) {
        let mut to_kill: Vec<(Entity, usize, u8, u8)> = Vec::new();

        for (idx, &entity) in self.player_entities.iter().enumerate() {
            let Ok(mut state) = self.world.get::<&mut PlayerState>(entity) else {
                continue;
            };
            state.shield = (state.shield - dt).max(0.0);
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

        for (entity, idx, _, killer) in to_kill {
            self.down_or_kill(entity, idx, killer);
        }
    }

    /// A player's life ends at `killer`'s hand (0: its own doing). In a
    /// level, a main player with a revive left and land to its name is only
    /// downed: held where it is until `revive_human` or `finish_human_death`.
    /// Anyone else dies.
    pub(super) fn down_or_kill(&mut self, entity: Entity, idx: usize, killer: u8) {
        let can_down = idx == 0
            && self.win_share > 0.0
            && self.revives > 0
            && self.world.get::<&HumanPlayer>(entity).is_ok()
            && self.world.get::<&Zone>(entity).is_ok_and(|z| z.area > 0.0);
        let Ok(mut state) = self.world.get::<&mut PlayerState>(entity) else {
            return;
        };
        state.dying_killer = killer;
        state.dying_timer = -1.0;
        if can_down {
            state.downed = true;
            return;
        }
        let victim = state.id;
        drop(state);
        self.credit_kill(killer, victim);
        self.kill_entity(entity, idx);
    }

    /// The main player is downed and waiting on the revive decision.
    pub fn human_downed(&self) -> bool {
        self.player_entities
            .first()
            .and_then(|&e| self.world.get::<&PlayerState>(e).ok())
            .is_some_and(|s| s.alive && s.downed)
    }

    /// Bring a downed main player back, spending a revive: its cut trail
    /// gone, standing where that trail left its land, and uncuttable for
    /// `REVIVE_SHIELD`. Returns false, changing nothing, if it is not downed.
    pub fn revive_human(&mut self) -> bool {
        if !self.human_downed() {
            return false;
        }
        let entity = self.player_entities[0];
        let id = {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.downed = false;
            state.outside_zone = false;
            state.dying_killer = 0;
            state.cut_at = None;
            state.shield = REVIVE_SHIELD;
            state.id
        };
        let back = {
            let mut trail = self.world.get::<&mut Trail>(entity).unwrap();
            // The anchor is the last point inside the land before the trail
            // began; failing that, where the trail began.
            let back = trail.anchor.or_else(|| trail.points.first().copied());
            trail.clear();
            back
        };
        self.grid.clear_player_trail(id);
        if let Some((x, y)) = back {
            let mut t = self.world.get::<&mut Transform>(entity).unwrap();
            t.x = x;
            t.y = y;
            t.prev_x = x;
            t.prev_y = y;
        }
        self.revives = self.revives.saturating_sub(1);
        self.level_state = LevelState::Playing;
        self.update_render_buffer();
        true
    }

    /// End a downed main player's life as the death it was: loot, and kill
    /// credit to whoever cut it. Returns false if it is not downed.
    pub fn finish_human_death(&mut self) -> bool {
        if !self.human_downed() {
            return false;
        }
        let entity = self.player_entities[0];
        let (victim, killer) = {
            let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
            state.downed = false;
            (state.id, state.dying_killer)
        };
        self.credit_kill(killer, victim);
        self.kill_entity(entity, 0);
        self.update_level_state();
        self.update_render_buffer();
        true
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
            state.downed = false;
            state.shield = 0.0;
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

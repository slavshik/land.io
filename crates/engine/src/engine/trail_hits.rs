//! Crossing another player's trail starts its owner's dying grace period.

use hecs::Entity;

use crate::components::*;
use crate::territory::trail::Trail;

use super::GameEngine;

impl GameEngine {
    /// Trail collision: if player A's movement segment crosses player B's trail,
    /// B enters a dying state (grace period). If B captures before it expires, B survives.
    /// Uses cell-level spatial indexing: only checks trail segments in cells along
    /// the attacker's movement, instead of iterating all trail points.
    pub(super) fn check_trail_collisions(&mut self) {
        // Gather data for all alive players
        /// (entity, prev_x, prev_y, x, y, id, outside_zone, already_dying)
        type Mover = (Entity, f32, f32, f32, f32, u8, bool, bool);
        let mut player_data: Vec<Mover> = Vec::new();
        for &entity in &self.player_entities {
            let Ok(state) = self.world.get::<&PlayerState>(entity) else {
                continue;
            };
            if !state.alive || state.downed {
                continue;
            }
            let id = state.id;
            // A shielded trail cannot be cut: as good as not being out.
            let outside = state.outside_zone && state.shield <= 0.0;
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

        // (victim, attacker id, arc length of the cut along the victim's
        // trail). The first crossing of a trail takes the kill.
        let mut to_mark_dying: Vec<(Entity, u8, f32)> = Vec::new();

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
                    if !victim_outside || already_dying || to_mark_dying.iter().any(|&(e, _, _)| e == victim_entity) {
                        continue;
                    }

                    let trail = self.world.get::<&Trail>(victim_entity).unwrap();
                    if trail.check_segment_intersection(seg_idx, prev_x, prev_y, cur_x, cur_y) {
                        let arc = trail.cut_arc(seg_idx, prev_x, prev_y, cur_x, cur_y);
                        drop(trail);
                        to_mark_dying.push((victim_entity, attacker_id, arc));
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
                    || to_mark_dying.iter().any(|&(e, _, _)| e == victim_entity)
                {
                    continue;
                }
                let trail = self.world.get::<&Trail>(victim_entity).unwrap();
                if trail.check_live_segment_intersection(
                    prev_x, prev_y, cur_x, cur_y, victim_x, victim_y,
                ) {
                    let arc = trail.live_cut_arc(prev_x, prev_y, cur_x, cur_y, victim_x, victim_y);
                    drop(trail);
                    to_mark_dying.push((victim_entity, attacker_id, arc));
                }
            }
        }

        // Start dying grace period for victims
        for (entity, attacker_id, arc) in to_mark_dying {
            if let Ok(mut state) = self.world.get::<&mut PlayerState>(entity) {
                if state.alive && !state.is_dying() {
                    state.dying_timer = crate::components::DYING_DURATION;
                    state.dying_killer = attacker_id;
                    state.cut_at = Some(arc);
                }
            }
        }
    }
}

//! A step's effect on the stepper's own trail and zone: leaving home,
//! laying trail, coming home to capture, and cutting other zones.

use hecs::Entity;

use crate::bot::BotAI;
use crate::components::*;
use crate::geometry;
use crate::territory::trail::Trail;
use crate::territory::zone::{self, Zone};

use super::{GameEngine, MAX_TRAIL_LENGTH, TRAIL_SAMPLE_DIST};

impl GameEngine {
    /// React to this tick's step: self-intersection, leaving or re-entering
    /// the zone, capture, trail growth and the trail-length limit.
    pub(super) fn update_trail_and_zone(&mut self, entity: Entity, idx: usize) {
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
            if state.outside_zone && !state.is_dying() && state.shield <= 0.0 {
                let trail = self.world.get::<&Trail>(entity).unwrap();
                if let Some(arc) = trail.self_cut_arc(prev_x, prev_y, new_x, new_y) {
                    drop(trail);
                    drop(state);
                    let mut state = self.world.get::<&mut PlayerState>(entity).unwrap();
                    state.dying_timer = crate::components::DYING_DURATION;
                    state.dying_killer = 0;
                    state.cut_at = Some(arc);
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
                        state.cut_at = None;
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
                        self.down_or_kill(entity, idx, 0);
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

    pub(super) fn capture_at(&mut self, entity: Entity, idx: usize, entry_point: Option<[f32; 2]>) {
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
        let old_zone_points = {
            let mut zone = self.world.get::<&mut Zone>(entity).unwrap();
            let old = zone.points.clone();
            zone::capture_territory(&mut self.grid, &mut zone, &trail_points, head);
            old
        };

        // 2. Cut other players' zones that overlap with the captured area
        let capturer_zone_points = {
            let zone = self.world.get::<&Zone>(entity).unwrap();
            zone.points.clone()
        };
        let capturer_id = self.world.get::<&PlayerState>(entity).unwrap().id;

        // Convert trail to [f32; 2] for geometry functions
        let trail_arr: Vec<[f32; 2]> = trail_points.iter().map(|&(x, y)| [x, y]).collect();

        self.cut_other_zones(entity, capturer_id, &trail_arr, &capturer_zone_points);

        // Everything lying in the ground just enclosed is the capturer's,
        // loot from anyone the cut just killed included.
        self.collectibles
            .collect_enclosed(capturer_id, &capturer_zone_points, &old_zone_points);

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
            state.cut_at = None;
        }
        // Reset bot navigation so it plans a new expansion cycle
        if let Ok(mut ai) = self.world.get::<&mut BotAI>(entity) {
            ai.reset_navigation();
        }

        self.grid_dirty = true;
        self.set_zone_dirty(idx);
    }

    /// Cut all other players' zones that overlap with the captured trail area.
    pub(super) fn cut_other_zones(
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
        let trail_bb = bounding_box(trail);

        for (victim_entity, victim_idx, victim_head) in victims {
            let victim_zone = self.world.get::<&Zone>(victim_entity).unwrap();
            if victim_zone.points.len() < 3 {
                continue;
            }
            // A zone the trail's box does not touch cannot be cut: the cut
            // needs the trail to cross it or end inside it, and without two
            // such points `cut_trail_from_polygon` hands the zone back as it
            // was. Most zones are elsewhere on the field; testing each of
            // their edges against every trail segment was the bulk of a
            // capture after the grid stamp. See docs/adr/0079.
            let victim_bb = bounding_box(&victim_zone.points);
            if victim_bb[0] > trail_bb[2]
                || victim_bb[2] < trail_bb[0]
                || victim_bb[1] > trail_bb[3]
                || victim_bb[3] < trail_bb[1]
            {
                continue;
            }
            let victim_poly = victim_zone.points.clone();
            drop(victim_zone);

            // Try to cut the victim's zone polygon with the capturer's trail
            let cut_result =
                geometry::cut_trail_from_polygon(&victim_poly, trail, capturer_zone, victim_head);

            #[cfg(test)]
            crate::probes::zone_overlap::record_cut_attempt(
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

    pub(super) fn transfer_cut_cells(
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

/// `[min_x, min_y, max_x, max_y]` of `points`.
fn bounding_box(points: &[[f32; 2]]) -> [f32; 4] {
    points.iter().fold([f32::MAX, f32::MAX, f32::MIN, f32::MIN], |b, p| {
        [b[0].min(p[0]), b[1].min(p[1]), b[2].max(p[0]), b[3].max(p[1])]
    })
}

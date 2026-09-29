//! Filling the flat render buffers the worker reads, and the pointers
//! into them.

use crate::bot::BotAI;
use crate::components::*;
use crate::geometry;
use crate::territory::trail::Trail;
use crate::territory::zone::Zone;

use super::{GameEngine, PLAYER_STRIDE};

impl GameEngine {
    pub(super) fn set_zone_dirty(&mut self, idx: usize) {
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

    pub(super) fn update_render_buffer(&mut self) {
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
            for &n in &state.collected {
                self.render_buf.players.push(n as f32);
            }
            self.render_buf.players.push(state.cut_at.unwrap_or(-1.0));
        }

        if self.collectibles.changed {
            self.collectibles.changed = false;
            self.collectibles.write_render(&mut self.render_buf.collectibles);
            self.collectibles_dirty = true;
        }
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
}

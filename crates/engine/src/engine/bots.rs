//! Bot AI each tick, bot respawns, and the debug waypoint export.

use hecs::Entity;

use crate::bot::{self, BotAI};
use crate::components::*;
use crate::territory::trail::Trail;
use crate::territory::zone::{self, Zone};

use super::GameEngine;
use super::roster::spawn_point;

impl GameEngine {
    pub(super) fn tick_bots(&mut self, dt: f32) {
        // Collect bots that need respawning
        let mut to_respawn: Vec<(Entity, usize)> = Vec::new();

        // The box round every huntable trail and its head, once for all the
        // bots: nothing a bot does below moves a trail. See `HuntView`.
        let mut boxes = std::mem::take(&mut self.hunt_boxes);
        boxes.clear();
        for &entity in &self.player_entities {
            let mut bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
            let huntable = self
                .world
                .get::<&PlayerState>(entity)
                .is_ok_and(|s| s.alive && s.outside_zone && !s.is_dying());
            if huntable {
                if let (Ok(trail), Ok(head)) = (self.world.get::<&Trail>(entity), self.world.get::<&Transform>(entity)) {
                    if !trail.points.is_empty() {
                        for &(x, y) in trail.points.iter().chain(std::iter::once(&(head.x, head.y))) {
                            bb = [bb[0].min(x), bb[1].min(y), bb[2].max(x), bb[3].max(y)];
                        }
                    }
                }
            }
            boxes.push(bb);
        }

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
                        trail_boxes: Some(&boxes),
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

        self.hunt_boxes = boxes;

        // Respawn dead bots, while the level has respawns left. One that
        // finds none stays dead; its timer just runs again.
        for (entity, idx) in to_respawn {
            match &mut self.bot_respawns {
                Some(0) => continue,
                Some(left) => *left -= 1,
                None => {}
            }
            self.respawn_bot(entity, idx);
        }
    }

    /// Respawn a bot with a fresh zone and navigation state.
    pub(super) fn respawn_bot(&mut self, entity: Entity, idx: usize) {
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
            steering.wall_hold = None;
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
}

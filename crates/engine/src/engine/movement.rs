//! Steering input, the step forward inside the field, and bodies pushing
//! each other apart. See docs/adr/0047 and 0048.

use hecs::Entity;

use crate::components::*;
use crate::field::EDGE_MARGIN;

use super::{GameEngine, ROTATE_SPEED};

impl GameEngine {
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

    /// Is this player alive and under way? Nothing else moves or leaves a trail.
    pub(super) fn is_moving(&self, entity: Entity) -> bool {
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
    pub(super) fn integrate_motion(&mut self, entity: Entity, dt: f32) {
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
    pub(super) fn resolve_body_collisions(&mut self) {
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
}

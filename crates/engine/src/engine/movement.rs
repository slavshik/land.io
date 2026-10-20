//! Steering input, the step forward inside the field, and bodies pushing
//! each other apart. See docs/adr/0047, 0048 and 0095.

use hecs::Entity;

use crate::components::*;
use crate::field::EDGE_MARGIN;

use super::{GameEngine, ROTATE_SPEED};

/// `angle` turned `amount` (0..1) of the shortest way to `target`.
fn turn_toward(angle: f32, target: f32, amount: f32) -> f32 {
    let mut diff = target - angle;
    while diff > std::f32::consts::PI {
        diff -= std::f32::consts::TAU;
    }
    while diff < -std::f32::consts::PI {
        diff += std::f32::consts::TAU;
    }
    angle + diff * amount
}

/// How near square-on to a wall a heading counts as having no side to lean
/// to: sin(2°), a tie and little more.
const HEAD_ON: f32 = 0.035;

/// How far the target may move, in radians, before a wall's hold on the
/// heading lets go: joystick wobble stays under it.
const HOLD_SLACK: f32 = 0.15;

/// Which way along a wall whose inward normal is `n` a heading leans: true
/// for counter-clockwise round the field. `None` when it meets the wall
/// square-on.
fn lean_along(n: [f32; 2], heading: f32) -> Option<bool> {
    let len = n[0].hypot(n[1]).max(1e-6);
    // Counter-clockwise along the wall is (n.y, -n.x): a counter-clockwise
    // outline has its inside on the left of its edges.
    let lean = (heading.cos() * n[1] - heading.sin() * n[0]) / len;
    (lean.abs() >= HEAD_ON).then_some(lean > 0.0)
}

/// The heading along a wall whose inward normal is `n`, counter-clockwise
/// round the field or not.
fn along_wall(n: [f32; 2], ccw: bool) -> f32 {
    let a = (-n[0]).atan2(n[1]);
    if ccw { a } else { a + std::f32::consts::PI }
}

/// The smaller angle between two headings, 0..=PI.
fn angle_between(a: f32, b: f32) -> f32 {
    let d = (a - b).rem_euclid(std::f32::consts::TAU);
    d.min(std::f32::consts::TAU - d)
}

impl GameEngine {
    /// JS sends the target angle from joystick. Applies to human player (first entity).
    pub fn set_target_angle(&mut self, angle: f32) {
        if let Some(&entity) = self.player_entities.first() {
            self.steer(entity, angle);
        }
    }

    /// Steer the human-steered player `id` (a multiplayer seat).
    pub fn set_target_angle_for(&mut self, id: u8, angle: f32) {
        if let Some(idx) = self.player_index_by_id(id) {
            self.steer(self.player_entities[idx], angle);
        }
    }

    fn steer(&mut self, entity: Entity, angle: f32) {
        // Only apply to human-controlled players, and only finite angles: a
        // NaN heading would poison the position (input arrives off the wire).
        if !angle.is_finite() || self.world.get::<&HumanPlayer>(entity).is_err() {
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

    /// Is this player alive and under way? Nothing else moves or leaves a trail.
    pub(super) fn is_moving(&self, entity: Entity) -> bool {
        let Ok(state) = self.world.get::<&PlayerState>(entity) else {
            return false;
        };
        let Ok(steering) = self.world.get::<&Steering>(entity) else {
            return false;
        };
        state.alive && !state.downed && steering.moving
    }

    /// Turn toward the target heading and step forward, staying inside the
    /// field. `prev_x/prev_y` is where the step started.
    pub(super) fn integrate_motion(&mut self, entity: Entity, dt: f32) {
        // One lookup for the three components a step needs; this runs for
        // every player every tick, and fetching each again per use cost more
        // than the arithmetic. See docs/adr/0079.
        let Ok((transform, steering, state)) =
            self.world.query_one_mut::<(&mut Transform, &mut Steering, &PlayerState)>(entity)
        else {
            return;
        };
        // Every step starts where the player stands, moving or not. A player
        // standing still can still be shoved (`resolve_body_collisions`), and
        // `prev → cur` is what the trail checks read as this tick's movement;
        // a stale `prev` from ticks ago made one short shove sweep across
        // everything between, killing whoever's trail lay there.
        transform.prev_x = transform.x;
        transform.prev_y = transform.y;
        if !(state.alive && !state.downed && steering.moving) {
            return;
        }

        // A wall's turn holds while the target stays where it was; moving it
        // hands the heading back to the target.
        if steering.wall_hold.is_some_and(|(held, _)| angle_between(held, steering.target_angle) > HOLD_SLACK) {
            steering.wall_hold = None;
        }

        // Smooth rotation toward target, or none while a wall's turn holds.
        let previous = transform.angle;
        let target = if steering.wall_hold.is_some() { previous } else { steering.target_angle };
        let t = 1.0 - (-ROTATE_SPEED * dt).exp();
        transform.angle = turn_toward(previous, target, t);

        // Move forward. The edge of the field is a wall: a step into it is
        // projected back onto it, which keeps the part of the step along the
        // wall, so holding into the edge slides along it.
        let (fx, fy) = transform.forward();
        let speed = steering.speed;
        let (want_x, want_y) = (transform.x + fx * speed * dt, transform.y + fy * speed * dt);
        let (x, y) = self.field.clamp(want_x, want_y, EDGE_MARGIN);
        if x != want_x || y != want_y {
            // Running into a wall that closes across the way (a slanted hit,
            // a corner ahead), the heading eases round to run along it, faster
            // for faster players. A fresh contact goes the way the target
            // leans, else the way the heading does; while a turn holds, the
            // same way round the field as it began, so the player rounds
            // corners and never turns back over its trail. Dead square-on to
            // a flat wall there is no way to choose, and it is left alone. A
            // wall that falls away is never touched, so never steers: the
            // hold sends the player off it straight. See docs/adr/0093.
            if let Some(n) = self.field.away_from_edge(x, y, EDGE_MARGIN + 0.01) {
                let way = match steering.wall_hold {
                    Some((_, ccw)) => Some(ccw),
                    None => lean_along(n, steering.target_angle).or_else(|| lean_along(n, previous)),
                };
                if let Some(ccw) = way {
                    transform.angle = turn_toward(previous, along_wall(n, ccw), 1.0 - (-speed * dt).exp());
                    if steering.wall_hold.is_none() {
                        steering.wall_hold = Some((steering.target_angle, ccw));
                    }
                }
            }
        }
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
            if !self.world.get::<&PlayerState>(entity).is_ok_and(|s| s.alive && !s.downed) {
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

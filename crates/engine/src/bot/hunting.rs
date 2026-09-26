//! Short, opportunistic attacks on exposed trails inside our own territory.
//! Never divert an exposed bot from closing its loop to chase another player.

use crate::components::{PlayerState, Transform, PLAYER_RADIUS};
use crate::field::Field;
use crate::geometry;
use crate::trail::Trail;
use hecs::{Entity, World};

const CUBE_SIZE: f32 = 2.0 * PLAYER_RADIUS;
const FORWARD_RANGE: f32 = 5.0 * CUBE_SIZE;
const SIDE_RANGE: f32 = 6.0 * CUBE_SIZE;
const HUNT_SECONDS: f32 = 1.0;
const COOLDOWN_SECONDS: f32 = 1.0;

#[derive(Default, Clone, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub(crate) struct Hunting {
    target: Option<Target>,
    cooldown: f32,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct Target {
    owner: u8,
    trail_start: (f32, f32),
    point: [f32; 2],
    remaining: f32,
}

pub(crate) struct HuntView<'a> {
    pub origin: [f32; 2],
    pub angle: f32,
    pub zone: &'a [[f32; 2]],
    pub field: &'a Field,
}

impl Hunting {
    pub fn active(&self) -> bool {
        self.target.is_some()
    }

    pub fn cancel(&mut self) {
        if self.target.take().is_some() {
            self.cooldown = COOLDOWN_SECONDS;
        }
    }

    pub fn tick(&mut self, dt: f32) {
        self.cooldown = (self.cooldown - dt).max(0.0);
        if let Some(target) = &mut self.target {
            target.remaining -= dt;
        }
    }

    pub fn steer(
        &mut self,
        view: HuntView<'_>,
        world: &World,
        hunter: Entity,
        entities: &[Entity],
    ) -> Option<f32> {
        // Wall avoidance wins. Do not hunt from a stale inside-zone flag after
        // another player has cut away the ground beneath us.
        if self.cooldown > 0.0
            || view
                .field
                .away_from_edge(view.origin[0], view.origin[1], view.field.inradius() * 0.18)
                .is_some()
            || !geometry::point_in_polygon(view.origin[0], view.origin[1], view.zone)
        {
            self.cancel();
            return None;
        }

        if let Some(target) = &self.target {
            let valid_owner = entities.iter().any(|&entity| {
                let Ok(state) = world.get::<&PlayerState>(entity) else {
                    return false;
                };
                state.id == target.owner
                    && state.alive
                    && state.outside_zone
                    && !state.is_dying()
                    && world
                        .get::<&Trail>(entity)
                        .is_ok_and(|trail| trail.points.first() == Some(&target.trail_start))
            });
            if !valid_owner
                || target.remaining <= 0.0
                || distance_sq(view.origin, target.point) < PLAYER_RADIUS.powi(2)
                || !path_inside(view.origin, target.point, view.zone)
            {
                self.cancel();
                return None;
            }
        } else {
            let mut best_distance = f32::MAX;
            let (sin, cos) = view.angle.sin_cos();
            let rays = [
                ([cos, sin], FORWARD_RANGE),
                ([-sin, cos], SIDE_RANGE),
                ([sin, -cos], SIDE_RANGE),
            ];
            for &entity in entities {
                if entity == hunter {
                    continue;
                }
                let Ok(state) = world.get::<&PlayerState>(entity) else {
                    continue;
                };
                if !state.alive || !state.outside_zone || state.is_dying() {
                    continue;
                }
                let (Ok(trail), Ok(head)) =
                    (world.get::<&Trail>(entity), world.get::<&Transform>(entity))
                else {
                    continue;
                };
                let Some(&start) = trail.points.first() else {
                    continue;
                };
                // Includes the live segment, which has not reached the grid's
                // committed-segment index. Borrow trails; never clone them.
                let mut a = start;
                for b in trail
                    .points
                    .iter()
                    .skip(1)
                    .copied()
                    .chain(std::iter::once((head.x, head.y)))
                {
                    for (direction, range) in rays {
                        let Some((distance, point)) =
                            attack_point(view.origin, direction, range, [a.0, a.1], [b.0, b.1])
                        else {
                            continue;
                        };
                        if distance < best_distance && path_inside(view.origin, point, view.zone) {
                            best_distance = distance;
                            self.target = Some(Target {
                                owner: state.id,
                                trail_start: start,
                                point,
                                remaining: HUNT_SECONDS,
                            });
                        }
                    }
                    a = b;
                }
            }
        }
        self.target.as_ref().map(|target| {
            (target.point[1] - view.origin[1]).atan2(target.point[0] - view.origin[0])
        })
    }
}

fn distance_sq(a: [f32; 2], b: [f32; 2]) -> f32 {
    (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)
}

/// Both endpoints alone are insufficient for a concave zone: the route may
/// cross an unowned notch. Reject boundary contact anywhere along the route.
fn path_inside(a: [f32; 2], b: [f32; 2], zone: &[[f32; 2]]) -> bool {
    geometry::point_in_polygon(b[0], b[1], zone)
        && !zone
            .iter()
            .zip(zone.iter().cycle().skip(1))
            .any(|(&p, &q)| geometry::segments_intersect(a, b, p, q))
}

/// Ray against a round-ended trail of cube width. Aim beyond its centreline,
/// not at the visible edge: steering must actually cross the owner's trail.
fn attack_point(
    origin: [f32; 2],
    direction: [f32; 2],
    range: f32,
    a: [f32; 2],
    b: [f32; 2],
) -> Option<(f32, [f32; 2])> {
    // Most opponents are far away. Reject their segment before any square
    // roots or capsule math, without allocating a grid traversal per ray.
    let reach = range + PLAYER_RADIUS;
    if origin[0] < a[0].min(b[0]) - reach
        || origin[0] > a[0].max(b[0]) + reach
        || origin[1] < a[1].min(b[1]) - reach
        || origin[1] > a[1].max(b[1]) + reach
    {
        return None;
    }
    let length = distance_sq(a, b).sqrt();
    if length < 1e-5 {
        return None;
    }
    let tangent = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    let normal = [-tangent[1], tangent[0]];
    let relative = [origin[0] - a[0], origin[1] - a[1]];
    let dot = |p: [f32; 2], q: [f32; 2]| p[0] * q[0] + p[1] * q[1];
    let local = [dot(relative, tangent), dot(relative, normal)];
    let velocity = [dot(direction, tangent), dot(direction, normal)];
    let mut entry = 0.0f32;
    let mut exit = range;
    for (position, speed, low, high) in [
        (local[0], velocity[0], 0.0, length),
        (local[1], velocity[1], -PLAYER_RADIUS, PLAYER_RADIUS),
    ] {
        if speed.abs() < 1e-6 {
            if position < low || position > high {
                exit = -1.0;
            }
        } else {
            let first = (low - position) / speed;
            let last = (high - position) / speed;
            entry = entry.max(first.min(last));
            exit = exit.min(first.max(last));
        }
    }
    let mut hit = if entry <= exit { Some(entry) } else { None };
    for center in [a, b] {
        let to = [center[0] - origin[0], center[1] - origin[1]];
        let along = dot(to, direction);
        let discriminant = PLAYER_RADIUS.powi(2) - (dot(to, to) - along * along);
        if discriminant < 0.0 {
            continue;
        }
        let root = discriminant.sqrt();
        let near = (along - root).max(0.0);
        if along + root >= 0.0 && near <= range && hit.is_none_or(|old| near < old) {
            hit = Some(near);
        }
    }
    let hit = hit?;
    let along = (local[0] + velocity[0] * hit).clamp(0.0, length);
    // Do not cross exactly at an endpoint, where a turn could miss. Choose an
    // interior point and cross by one cube width, also for parallel ray hits.
    let inset = PLAYER_RADIUS.min(length * 0.5);
    let along = along.clamp(inset, length - inset);
    let side = if local[1] >= 0.0 { -1.0 } else { 1.0 };
    Some((
        hit,
        [
            a[0] + tangent[0] * along + normal[0] * side * CUBE_SIZE,
            a[1] + tangent[1] * along + normal[1] * side * CUBE_SIZE,
        ],
    ))
}

#[cfg(test)]
mod tests;

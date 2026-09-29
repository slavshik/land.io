//! Short ray-detected attacks on exposed trails, inside or outside home.

use crate::components::{PlayerState, Transform, PLAYER_RADIUS};
use crate::field::Field;
use crate::territory::trail::Trail;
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
    pub field: &'a Field,
    /// Per entry of `entities`, the box round that player's trail and head
    /// (`[min_x, min_y, max_x, max_y]`), worked out once per tick for every
    /// bot; `None` to look at every trail.
    pub trail_boxes: Option<&'a [[f32; 4]]>,
}

/// The longest ray a hunt casts: a hunter further than this outside a
/// trail's box cannot reach any segment of it.
const MAX_RANGE: f32 = if FORWARD_RANGE > SIDE_RANGE { FORWARD_RANGE } else { SIDE_RANGE };

impl Hunting {
    pub fn active(&self) -> bool {
        self.target.is_some()
    }

    /// The attack point being steered at, if hunting.
    pub fn point(&self) -> Option<[f32; 2]> {
        self.target.as_ref().map(|target| target.point)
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
        // Wall avoidance wins, independently of territory ownership.
        if self.cooldown > 0.0
            || view
                .field
                .away_from_edge(view.origin[0], view.origin[1], view.field.inradius() * 0.18)
                .is_some()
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
                || !path_clear(world, hunter, view.origin, view.angle, target.point)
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
            for (k, &entity) in entities.iter().enumerate() {
                if entity == hunter {
                    continue;
                }
                // Nowhere near this trail: `attack_point` would turn down
                // every segment of it on every ray, since each segment's box
                // lies inside the trail's. Skipped before its components are
                // even looked up; most trails are elsewhere on the field.
                if let Some(bb) = view.trail_boxes.and_then(|boxes| boxes.get(k)) {
                    let [x, y] = view.origin;
                    if x < bb[0] - MAX_RANGE || x > bb[2] + MAX_RANGE || y < bb[1] - MAX_RANGE || y > bb[3] + MAX_RANGE {
                        continue;
                    }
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
                        if distance < best_distance && path_clear(world, hunter, view.origin, view.angle, point)
                        {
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

/// Outside hunters carry their own vulnerable trail. The turning path to the
/// attack point must not cross it, under the self-collision segment rule.
fn path_clear(world: &World, hunter: Entity, from: [f32; 2], angle: f32, to: [f32; 2]) -> bool {
    world
        .get::<&Trail>(hunter)
        .is_ok_and(|trail| super::route_clear(&trail, from, angle, to))
}

/// Cast a finite ray against a trail segment in simulation x/y only. Rendering
/// height and ribbon width do not participate. Continue past the intersection
/// along the ray so the target lies beyond the trail crossing.
fn attack_point(
    origin: [f32; 2],
    direction: [f32; 2],
    range: f32,
    a: [f32; 2],
    b: [f32; 2],
) -> Option<(f32, [f32; 2])> {
    // Cheap rejection for distant segments; no per-ray grid allocations.
    if origin[0] < a[0].min(b[0]) - range
        || origin[0] > a[0].max(b[0]) + range
        || origin[1] < a[1].min(b[1]) - range
        || origin[1] > a[1].max(b[1]) + range
        || distance_sq(a, b) < 1e-10
    {
        return None;
    }
    let segment = [b[0] - a[0], b[1] - a[1]];
    let offset = [a[0] - origin[0], a[1] - origin[1]];
    let cross = |p: [f32; 2], q: [f32; 2]| p[0] * q[1] - p[1] * q[0];
    let denominator = cross(direction, segment);
    let distance = if denominator.abs() < 1e-6 {
        // Parallel rays only hit when they lie on the trail. Select the
        // nearest overlap, independent of the segment's waypoint order.
        if cross(offset, direction).abs() > 1e-6 {
            return None;
        }
        let first = offset[0] * direction[0] + offset[1] * direction[1];
        let last = (b[0] - origin[0]) * direction[0] + (b[1] - origin[1]) * direction[1];
        if first.max(last) < 0.0 {
            return None;
        }
        first.min(last).max(0.0)
    } else {
        let along_trail = cross(offset, direction) / denominator;
        if !(0.0..=1.0).contains(&along_trail) {
            return None;
        }
        cross(offset, segment) / denominator
    };
    // A hit at our feet has already been reached; do not acquire it again.
    if distance <= 1e-5 || distance > range {
        return None;
    }
    Some((
        distance,
        [
            origin[0] + direction[0] * (distance + CUBE_SIZE),
            origin[1] + direction[1] * (distance + CUBE_SIZE),
        ],
    ))
}

#[cfg(test)]
mod tests;

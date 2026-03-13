/// Bot AI: 4-waypoint territorial expansion cycle with A* pathfinding.
///
/// When a bot enters its own zone, it generates 4 keypoints:
///   1. Exit point (random zone boundary vertex)
///   2. Outside point 1 (wander distance away, NOT in own zone)
///   3. Outside point 2 (wander distance from point 1, NOT in own zone)
///   4. Re-enter point (random zone boundary vertex)
///
/// Between each pair of keypoints, an A* path is computed on the grid,
/// avoiding the bot's own trail cells. The bot steers toward each waypoint
/// in sequence.

use std::collections::BinaryHeap;
use std::cmp::Ordering;

use crate::grid::Grid;

/// How close (in world units) the bot must be to a waypoint to consider it reached.
const WAYPOINT_REACH_DIST: f32 = 1.2;
/// How close to a keypoint to consider it reached.
const KEYPOINT_REACH_DIST: f32 = 1.5;
/// Min wander distance (world units) for outside points.
const WANDER_DIST_MIN: f32 = 7.0;
/// Max wander distance (world units) for outside points.
const WANDER_DIST_MAX: f32 = 18.0;
/// Max attempts to find an outside point not in own zone.
const OUTSIDE_POINT_RETRIES: u32 = 20;
/// Max A* iterations to prevent infinite loops on large/blocked grids.
const ASTAR_MAX_ITERATIONS: u32 = 5000;

#[derive(Clone, Copy, PartialEq)]
pub enum BotState {
    /// Inside zone, planning next expansion
    Planning,
    /// Following waypoints along A* path
    FollowingPath,
    /// Fallback: no valid path, steer directly toward target
    DirectSteering,
}

/// Bot AI component — attached to bot entities.
pub struct BotAI {
    pub state: BotState,
    /// Seed for deterministic randomness
    seed: u32,
    /// Respawn cooldown (counts down when dead)
    pub respawn_timer: f32,

    /// The 4 keypoints for the current expansion cycle.
    keypoints: Vec<(f32, f32)>,
    /// Index of the current keypoint we're navigating toward.
    current_keypoint: usize,
    /// A* waypoints (cell centers) to reach the current keypoint.
    waypoints: Vec<(f32, f32)>,
    /// Index of the current waypoint in the path.
    current_waypoint: usize,
    /// Whether the bot needs a new plan (set when entering zone or all keypoints exhausted).
    pub needs_plan: bool,
    /// Whether the bot needs an A* path to the next keypoint.
    pub needs_path: bool,
    /// Fallback angle for wall avoidance / direct steering.
    fallback_angle: f32,
}

impl BotAI {
    pub fn new(seed: u32) -> Self {
        Self {
            state: BotState::Planning,
            seed,
            respawn_timer: -1.0,
            keypoints: Vec::new(),
            current_keypoint: 0,
            waypoints: Vec::new(),
            current_waypoint: 0,
            needs_plan: true,
            needs_path: false,
            fallback_angle: cheap_random(seed, 1) * std::f32::consts::TAU,
        }
    }

    /// Reset navigation state (on respawn or zone re-entry).
    pub fn reset_navigation(&mut self) {
        self.keypoints.clear();
        self.current_keypoint = 0;
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_plan = true;
        self.needs_path = false;
        self.state = BotState::Planning;
    }

    /// Generate 4 keypoints for the next expansion cycle.
    /// Called when the bot is inside its zone and needs a new plan.
    pub fn plan(&mut self, zone_points: &[[f32; 2]], grid: &Grid, player_id: u8) {
        self.keypoints.clear();
        self.current_keypoint = 0;
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_plan = false;

        if zone_points.len() < 3 {
            return;
        }

        // 1. Exit point: random zone boundary vertex
        let exit = self.random_zone_point(zone_points);

        // 2. Outside point 1: wander from exit, NOT in own zone
        let outside1 = self.random_outside_point(exit.0, exit.1, grid, player_id);

        // 3. Outside point 2: wander from point 1, NOT in own zone
        let outside2 = self.random_outside_point(outside1.0, outside1.1, grid, player_id);

        // 4. Re-enter point: random zone boundary vertex
        let enter = self.random_zone_point(zone_points);

        self.keypoints = vec![exit, outside1, outside2, enter];
        self.needs_path = true;
    }

    /// Compute A* path from current position to the current keypoint.
    /// Called when the bot needs a path (after plan or after reaching a keypoint).
    pub fn compute_path(&mut self, x: f32, y: f32, grid: &Grid, player_id: u8) {
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_path = false;

        let Some(&target) = self.keypoints.get(self.current_keypoint) else {
            self.state = BotState::Planning;
            self.needs_plan = true;
            return;
        };

        // Convert world positions to grid cells
        let Some(start_cell) = grid.world_to_cell(x, y) else {
            self.state = BotState::DirectSteering;
            return;
        };
        let Some(goal_cell) = grid.world_to_cell(target.0, target.1) else {
            self.state = BotState::DirectSteering;
            return;
        };

        // A* pathfinding, blocking own trail cells
        let path = astar_path(
            grid.size,
            start_cell,
            goal_cell,
            |col, row| grid.has_player_trail(col, row, player_id),
        );

        if let Some(cells) = path {
            // Convert cell path to world coordinates, skip first cell (current position)
            self.waypoints = cells
                .into_iter()
                .skip(1)
                .map(|(col, row)| grid.cell_to_world(col, row))
                .collect();
            // Always append the exact keypoint as the final waypoint for precision
            if self.waypoints.is_empty() || self.waypoints.last() != Some(&target) {
                self.waypoints.push(target);
            }
            self.state = BotState::FollowingPath;
        } else {
            // A* failed — fall back to direct steering toward keypoint
            self.state = BotState::DirectSteering;
        }
    }

    /// Advance AI each tick. Returns the desired steering angle.
    pub fn update(
        &mut self,
        _dt: f32,
        x: f32,
        y: f32,
        outside_zone: bool,
        zone_cx: f32,
        zone_cy: f32,
        world_half: f32,
    ) -> f32 {
        match self.state {
            BotState::Planning => {
                // Waiting for engine to call plan(). Wander in place.
                self.avoid_walls(x, y, self.fallback_angle, world_half)
            }
            BotState::FollowingPath => {
                // Follow waypoints
                if let Some(&(wx, wy)) = self.waypoints.get(self.current_waypoint) {
                    let dx = wx - x;
                    let dy = wy - y;
                    let dist_sq = dx * dx + dy * dy;

                    if dist_sq < WAYPOINT_REACH_DIST * WAYPOINT_REACH_DIST {
                        self.current_waypoint += 1;

                        // Check if we've exhausted waypoints (reached current keypoint)
                        if self.current_waypoint >= self.waypoints.len() {
                            self.current_keypoint += 1;
                            self.waypoints.clear();
                            self.current_waypoint = 0;

                            if self.current_keypoint >= self.keypoints.len() {
                                // All keypoints done — need a new plan
                                self.needs_plan = true;
                                self.state = BotState::Planning;
                                // Steer toward zone center while waiting
                                return (zone_cy - y).atan2(zone_cx - x);
                            } else {
                                // Need path to next keypoint
                                self.needs_path = true;
                            }
                        }
                    }

                    // Steer toward current waypoint
                    let target_wp = self.waypoints.get(self.current_waypoint)
                        .copied()
                        .unwrap_or((wx, wy));
                    let angle = (target_wp.1 - y).atan2(target_wp.0 - x);
                    self.avoid_walls(x, y, angle, world_half)
                } else {
                    // No waypoints — need path
                    self.needs_path = true;
                    self.avoid_walls(x, y, self.fallback_angle, world_half)
                }
            }
            BotState::DirectSteering => {
                // Steer directly toward current keypoint
                if let Some(&(tx, ty)) = self.keypoints.get(self.current_keypoint) {
                    let dx = tx - x;
                    let dy = ty - y;
                    let dist_sq = dx * dx + dy * dy;

                    if dist_sq < KEYPOINT_REACH_DIST * KEYPOINT_REACH_DIST {
                        self.current_keypoint += 1;
                        if self.current_keypoint >= self.keypoints.len() {
                            self.needs_plan = true;
                            self.state = BotState::Planning;
                            return (zone_cy - y).atan2(zone_cx - x);
                        }
                        // Try A* for next keypoint
                        self.needs_path = true;
                    }

                    let angle = dy.atan2(dx);
                    self.avoid_walls(x, y, angle, world_half)
                } else {
                    // No keypoints — head toward zone
                    if outside_zone {
                        (zone_cy - y).atan2(zone_cx - x)
                    } else {
                        self.needs_plan = true;
                        self.state = BotState::Planning;
                        self.fallback_angle
                    }
                }
            }
        }
    }

    /// Pick a random vertex from the zone boundary polygon.
    fn random_zone_point(&mut self, zone_points: &[[f32; 2]]) -> (f32, f32) {
        if zone_points.is_empty() {
            return (0.0, 0.0);
        }
        self.seed = self.seed.wrapping_add(7);
        let idx = (cheap_random(self.seed, 10) * zone_points.len() as f32) as usize;
        let idx = idx.min(zone_points.len() - 1);
        let p = zone_points[idx];
        (p[0], p[1])
    }

    /// Pick a random point at wander distance from origin, NOT in own zone.
    /// Snaps to grid cell center.
    fn random_outside_point(
        &mut self,
        origin_x: f32,
        origin_y: f32,
        grid: &Grid,
        player_id: u8,
    ) -> (f32, f32) {
        let world_half = grid.world_extent() * 0.5;
        let margin = world_half * 0.1;

        for attempt in 0..OUTSIDE_POINT_RETRIES {
            self.seed = self.seed.wrapping_add(13);
            let r1 = cheap_random(self.seed, 20 + attempt);
            self.seed = self.seed.wrapping_add(3);
            let r2 = cheap_random(self.seed, 30 + attempt);

            let dist = WANDER_DIST_MIN + r1 * (WANDER_DIST_MAX - WANDER_DIST_MIN);
            let angle = r2 * std::f32::consts::TAU;

            let wx = origin_x + angle.cos() * dist;
            let wy = origin_y + angle.sin() * dist;

            // Clamp to world bounds with margin
            let wx = wx.clamp(-world_half + margin, world_half - margin);
            let wy = wy.clamp(-world_half + margin, world_half - margin);

            // Snap to grid cell center
            if let Some((col, row)) = grid.world_to_cell(wx, wy) {
                // Check if this cell is NOT in the bot's zone
                if grid.cell_owner(col, row) != player_id {
                    return grid.cell_to_world(col, row);
                }
            }
        }

        // Fallback: return the point even if inside zone
        let wx = origin_x.clamp(-world_half + margin, world_half - margin);
        let wy = origin_y.clamp(-world_half + margin, world_half - margin);
        (wx, wy)
    }

    /// Steer away from world boundaries.
    fn avoid_walls(&self, x: f32, y: f32, angle: f32, world_half: f32) -> f32 {
        let margin = world_half * 0.15;
        let mut a = angle;

        if x > world_half - margin {
            a = std::f32::consts::PI; // go left
        } else if x < -world_half + margin {
            a = 0.0; // go right
        }
        if y > world_half - margin {
            a = -std::f32::consts::FRAC_PI_2; // go up (negative y)
        } else if y < -world_half + margin {
            a = std::f32::consts::FRAC_PI_2; // go down (positive y)
        }
        a
    }
}

/// Compute zone centroid from polygon points.
pub fn zone_centroid(points: &[[f32; 2]]) -> (f32, f32) {
    if points.is_empty() {
        return (0.0, 0.0);
    }
    let mut cx = 0.0f32;
    let mut cy = 0.0f32;
    for p in points {
        cx += p[0];
        cy += p[1];
    }
    let n = points.len() as f32;
    (cx / n, cy / n)
}

/// Cheap deterministic pseudo-random in [0, 1).
fn cheap_random(seed: u32, salt: u32) -> f32 {
    let mut h = seed.wrapping_mul(2654435761).wrapping_add(salt.wrapping_mul(2246822519));
    h ^= h >> 16;
    h = h.wrapping_mul(0x45d9f3b);
    h ^= h >> 16;
    (h & 0x00FF_FFFF) as f32 / 16777216.0
}

// ---------------------------------------------------------------------------
// A* Pathfinding
// ---------------------------------------------------------------------------

#[derive(Clone, Eq, PartialEq)]
struct AstarNode {
    f: u32,   // f = g + h (estimated total cost)
    g: u32,   // cost from start
    col: u32,
    row: u32,
}

impl Ord for AstarNode {
    fn cmp(&self, other: &Self) -> Ordering {
        // Min-heap: reverse comparison on f, break ties by lower g
        other.f.cmp(&self.f).then_with(|| other.g.cmp(&self.g))
    }
}

impl PartialOrd for AstarNode {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Octile distance heuristic for 8-directional movement.
/// Cardinal cost = 10, diagonal cost = 14.
fn octile_heuristic(a: (u32, u32), b: (u32, u32)) -> u32 {
    let dx = (a.0 as i32 - b.0 as i32).unsigned_abs();
    let dy = (a.1 as i32 - b.1 as i32).unsigned_abs();
    let (min, max) = if dx < dy { (dx, dy) } else { (dy, dx) };
    10 * max + 4 * min // = 10*(max-min) + 14*min
}

/// A* pathfinding on the grid. 8-directional movement.
/// Returns cell path from start to goal (inclusive), or None if no path.
fn astar_path(
    grid_size: u32,
    start: (u32, u32),
    goal: (u32, u32),
    is_blocked: impl Fn(u32, u32) -> bool,
) -> Option<Vec<(u32, u32)>> {
    if start == goal {
        return Some(vec![start]);
    }

    let n = grid_size as usize;
    let total = n * n;
    let key = |col: u32, row: u32| (row as usize) * n + (col as usize);

    let mut g_score = vec![u32::MAX; total];
    let mut came_from: Vec<u32> = vec![u32::MAX; total];
    let mut closed = vec![false; total];

    let start_key = key(start.0, start.1);
    g_score[start_key] = 0;

    let mut open = BinaryHeap::new();
    open.push(AstarNode {
        f: octile_heuristic(start, goal),
        g: 0,
        col: start.0,
        row: start.1,
    });

    // 8-directional neighbors: (dcol, drow, cost)
    const DIRS: [(i32, i32, u32); 8] = [
        (-1, 0, 10), (1, 0, 10), (0, -1, 10), (0, 1, 10),
        (-1, -1, 14), (-1, 1, 14), (1, -1, 14), (1, 1, 14),
    ];

    let mut iterations = 0u32;

    while let Some(current) = open.pop() {
        iterations += 1;
        if iterations > ASTAR_MAX_ITERATIONS {
            return None; // Bail to avoid blocking the game loop
        }

        let ck = key(current.col, current.row);
        if closed[ck] {
            continue;
        }
        closed[ck] = true;

        if current.col == goal.0 && current.row == goal.1 {
            // Reconstruct path
            let mut path = Vec::new();
            let mut cur = key(goal.0, goal.1);
            loop {
                let row = (cur / n) as u32;
                let col = (cur % n) as u32;
                path.push((col, row));
                let parent = came_from[cur];
                if parent == u32::MAX || cur == start_key {
                    break;
                }
                cur = parent as usize;
            }
            path.reverse();
            return Some(path);
        }

        for &(dc, dr, cost) in &DIRS {
            let nc = current.col as i32 + dc;
            let nr = current.row as i32 + dr;
            if nc < 0 || nc >= grid_size as i32 || nr < 0 || nr >= grid_size as i32 {
                continue;
            }
            let (nc, nr) = (nc as u32, nr as u32);
            let nk = key(nc, nr);

            if closed[nk] || is_blocked(nc, nr) {
                continue;
            }

            let new_g = current.g + cost;
            if new_g < g_score[nk] {
                g_score[nk] = new_g;
                came_from[nk] = ck as u32;
                let h = octile_heuristic((nc, nr), goal);
                open.push(AstarNode {
                    f: new_g + h,
                    g: new_g,
                    col: nc,
                    row: nr,
                });
            }
        }
    }

    None // No path found
}

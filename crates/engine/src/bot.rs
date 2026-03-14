/// Bot AI: 4-waypoint territorial expansion cycle with A* pathfinding,
/// hunting (chase other players' trails), and evasion (escape to own zone).
///
/// Expansion cycle (when bot enters own zone):
///   1. Exit point (random zone boundary vertex)
///   2. Outside point 1 (wander distance away, NOT in own zone)
///   3. Outside point 2 (wander distance from point 1, NOT in own zone)
///   4. Re-enter point (random zone boundary vertex)
///   A* path computed between each pair of keypoints, avoiding own trail cells.
///
/// Hunting (while outside zone, following path):
///   Cast 3 rays: forward, left, right.
///   If a ray intersects another player's trail → pathfind to intersection + offset.
///   If a ray intersects own trail → recompute path to avoid it.
///
/// Evasion (when dying):
///   Cast extended left/right rays against own zone boundary.
///   Pathfind to nearest zone boundary intersection.

use std::cmp::Ordering;
use std::collections::BinaryHeap;

use crate::geometry;
use crate::grid::Grid;

// -- Navigation constants --
const WAYPOINT_REACH_DIST: f32 = 1.2;
const KEYPOINT_REACH_DIST: f32 = 1.5;
/// Per-axis wander range (matching legacy wanderDistance 5..15).
const WANDER_DIST_MIN: f32 = 5.0;
const WANDER_DIST_MAX: f32 = 15.0;
const OUTSIDE_POINT_RETRIES: u32 = 20;
const ASTAR_MAX_ITERATIONS: u32 = 5000;

// -- Ray constants (matching legacy) --
const HUNT_RAY_FORWARD: f32 = 10.0;
const HUNT_RAY_SIDES: f32 = 15.0;
const ESCAPE_RAY_LENGTH: f32 = 50.0;

#[derive(Clone, Copy, PartialEq)]
pub enum BotState {
    /// Inside zone, planning next expansion
    Planning,
    /// Following waypoints along A* path
    FollowingPath,
    /// Fallback: no valid path, steer directly toward target
    DirectSteering,
}

/// Snapshot of another player's trail, collected by the engine for ray checks.
pub struct OtherTrail {
    pub player_id: u8,
    pub points: Vec<(f32, f32)>,
    pub cur_x: f32,
    pub cur_y: f32,
}

/// Bot AI component — attached to bot entities.
pub struct BotAI {
    pub state: BotState,
    seed: u32,
    pub respawn_timer: f32,

    // -- Navigation --
    keypoints: Vec<(f32, f32)>,
    current_keypoint: usize,
    waypoints: Vec<(f32, f32)>,
    current_waypoint: usize,
    pub needs_plan: bool,
    pub needs_path: bool,
    fallback_angle: f32,

    // -- Hunting & evasion --
    /// Currently chasing another player's trail intersection.
    hunting: bool,
    /// Currently escaping to own zone boundary (dying state).
    escaping: bool,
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
            hunting: false,
            escaping: false,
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
        self.hunting = false;
        self.escaping = false;
    }

    // -----------------------------------------------------------------------
    // Expansion planning
    // -----------------------------------------------------------------------

    /// Generate 4 keypoints for the next expansion cycle.
    pub fn plan(&mut self, zone_points: &[[f32; 2]], grid: &Grid, player_id: u8) {
        self.keypoints.clear();
        self.current_keypoint = 0;
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_plan = false;
        self.hunting = false;
        self.escaping = false;

        if zone_points.len() < 3 {
            return;
        }

        let exit = self.random_zone_point(zone_points);
        let outside1 = self.random_outside_point(exit.0, exit.1, grid, player_id);
        let outside2 = self.random_outside_point(outside1.0, outside1.1, grid, player_id);
        let enter = self.random_zone_point(zone_points);

        self.keypoints = vec![exit, outside1, outside2, enter];
        self.needs_path = true;
    }

    /// Compute A* path from current position to the current keypoint.
    pub fn compute_path(&mut self, x: f32, y: f32, grid: &Grid, player_id: u8) {
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_path = false;

        let Some(&target) = self.keypoints.get(self.current_keypoint) else {
            self.state = BotState::Planning;
            self.needs_plan = true;
            return;
        };

        let Some(start_cell) = grid.world_to_cell(x, y) else {
            self.state = BotState::DirectSteering;
            return;
        };
        let Some(goal_cell) = grid.world_to_cell(target.0, target.1) else {
            self.state = BotState::DirectSteering;
            return;
        };

        let path = astar_path(grid.size, start_cell, goal_cell, |col, row| {
            grid.has_player_trail(col, row, player_id)
        });

        if let Some(cells) = path {
            self.waypoints = cells
                .into_iter()
                .skip(1)
                .map(|(col, row)| grid.cell_to_world(col, row))
                .collect();
            if self.waypoints.is_empty() || self.waypoints.last() != Some(&target) {
                self.waypoints.push(target);
            }
            self.state = BotState::FollowingPath;
        } else {
            self.state = BotState::DirectSteering;
        }
    }

    // -----------------------------------------------------------------------
    // Ray casting: hunting + own-trail avoidance
    // -----------------------------------------------------------------------

    /// Cast 3 rays to detect other players' trails (hunting) and own trail
    /// (avoidance). Called each tick when bot is outside its zone.
    ///
    /// - If another player's trail is hit → switch to hunting mode.
    /// - If own trail is hit ahead → trigger path recompute to route around.
    pub fn check_rays(
        &mut self,
        x: f32,
        y: f32,
        angle: f32,
        player_id: u8,
        other_trails: &[OtherTrail],
        grid: &Grid,
    ) {
        if self.hunting || self.escaping {
            return; // Already committed to a hunt/escape — skip ray checks
        }

        let rays: [(f32, f32); 3] = [
            (angle, HUNT_RAY_FORWARD),
            (angle + std::f32::consts::FRAC_PI_2, HUNT_RAY_SIDES),
            (angle - std::f32::consts::FRAC_PI_2, HUNT_RAY_SIDES),
        ];

        let mut best_hunt: Option<(f32, f32, f32)> = None; // (target_x, target_y, dist_sq)
        let mut own_trail_ahead = false;

        for &(ray_angle, ray_length) in &rays {
            let ray_dx = ray_angle.cos();
            let ray_dy = ray_angle.sin();
            let ray_end_x = x + ray_dx * ray_length;
            let ray_end_y = y + ray_dy * ray_length;

            let ray_origin = [x, y];
            let ray_end = [ray_end_x, ray_end_y];

            // Use grid spatial index: get cells along ray, check trail segments
            let cells = grid.get_cells_line(x, y, ray_end_x, ray_end_y);

            // Deduplicate (player_id, seg_idx) pairs across cells
            let mut checked: Vec<(u8, usize)> = Vec::new();

            for &(col, row) in &cells {
                for &(trail_pid, seg_idx) in grid.trail_segments_at(col, row) {
                    if checked.contains(&(trail_pid, seg_idx)) {
                        continue;
                    }
                    checked.push((trail_pid, seg_idx));

                    if trail_pid == player_id {
                        // Own trail — check for avoidance
                        // We need own trail points to resolve the segment.
                        // The engine doesn't pass own trail in other_trails,
                        // so we use the grid index as a proxy: if the ray hits
                        // a cell with own trail, that's enough to trigger reroute.
                        own_trail_ahead = true;
                        continue;
                    }

                    // Other player's trail — check exact intersection
                    let Some(other) =
                        other_trails.iter().find(|t| t.player_id == trail_pid)
                    else {
                        continue;
                    };
                    if seg_idx + 1 >= other.points.len() {
                        continue;
                    }

                    let (ax, ay) = other.points[seg_idx];
                    let (bx, by) = other.points[seg_idx + 1];

                    if let Some(pt) =
                        geometry::line_intersection(ray_origin, ray_end, [ax, ay], [bx, by])
                    {
                        let dx = pt[0] - x;
                        let dy = pt[1] - y;
                        let dist_sq = dx * dx + dy * dy;
                        if best_hunt.map_or(true, |(_, _, bd)| dist_sq < bd) {
                            // Nudge target 1 cell forward along ray direction
                            let tx = pt[0] + ray_dx * grid.cell_size;
                            let ty = pt[1] + ray_dy * grid.cell_size;
                            best_hunt = Some((tx, ty, dist_sq));
                        }
                    }
                }
            }

            // Also check live segments of other players (not in grid index)
            for other in other_trails {
                if other.player_id == player_id || other.points.is_empty() {
                    continue;
                }
                let &(lx, ly) = other.points.last().unwrap();
                let ldx = other.cur_x - lx;
                let ldy = other.cur_y - ly;
                if ldx * ldx + ldy * ldy < 1e-8 {
                    continue;
                }
                if let Some(pt) = geometry::line_intersection(
                    ray_origin,
                    ray_end,
                    [lx, ly],
                    [other.cur_x, other.cur_y],
                ) {
                    let dx = pt[0] - x;
                    let dy = pt[1] - y;
                    let dist_sq = dx * dx + dy * dy;
                    if best_hunt.map_or(true, |(_, _, bd)| dist_sq < bd) {
                        let tx = pt[0] + ray_dx * grid.cell_size;
                        let ty = pt[1] + ray_dy * grid.cell_size;
                        best_hunt = Some((tx, ty, dist_sq));
                    }
                }
            }
        }

        // Hunting takes priority over own-trail avoidance
        if let Some((tx, ty, _)) = best_hunt {
            self.start_hunting(tx, ty);
        } else if own_trail_ahead {
            // Own trail detected — recompute path to route around it.
            // A* blocks own trail cells, so the new path will avoid them.
            self.needs_path = true;
        }
    }

    /// Switch to hunting mode: pathfind to the trail intersection target.
    fn start_hunting(&mut self, target_x: f32, target_y: f32) {
        self.hunting = true;
        self.keypoints = vec![(target_x, target_y)];
        self.current_keypoint = 0;
        self.waypoints.clear();
        self.current_waypoint = 0;
        self.needs_path = true;
    }

    // -----------------------------------------------------------------------
    // Evasion: escape to own zone when dying
    // -----------------------------------------------------------------------

    /// When the bot is dying (trail crossed), cast extended left/right rays
    /// against own zone polygon boundary to find the nearest escape point.
    /// Returns true if an escape path was set.
    pub fn try_escape(
        &mut self,
        x: f32,
        y: f32,
        angle: f32,
        zone_points: &[[f32; 2]],
        _grid: &Grid,
        _player_id: u8,
    ) -> bool {
        if self.escaping || zone_points.len() < 3 {
            return false;
        }

        let left_angle = angle + std::f32::consts::FRAC_PI_2;
        let right_angle = angle - std::f32::consts::FRAC_PI_2;

        let left_end = [
            x + left_angle.cos() * ESCAPE_RAY_LENGTH,
            y + left_angle.sin() * ESCAPE_RAY_LENGTH,
        ];
        let right_end = [
            x + right_angle.cos() * ESCAPE_RAY_LENGTH,
            y + right_angle.sin() * ESCAPE_RAY_LENGTH,
        ];

        let left_hit =
            geometry::segment_polygon_intersection([x, y], left_end, zone_points);
        let right_hit =
            geometry::segment_polygon_intersection([x, y], right_end, zone_points);

        let escape_target = match (left_hit, right_hit) {
            (Some((lp, _)), Some((rp, _))) => {
                let ld = (lp[0] - x) * (lp[0] - x) + (lp[1] - y) * (lp[1] - y);
                let rd = (rp[0] - x) * (rp[0] - x) + (rp[1] - y) * (rp[1] - y);
                if ld <= rd {
                    Some(lp)
                } else {
                    Some(rp)
                }
            }
            (Some((lp, _)), None) => Some(lp),
            (None, Some((rp, _))) => Some(rp),
            (None, None) => {
                // No zone boundary found via side rays — try forward ray as last resort
                let fwd_end = [
                    x + angle.cos() * ESCAPE_RAY_LENGTH,
                    y + angle.sin() * ESCAPE_RAY_LENGTH,
                ];
                geometry::segment_polygon_intersection([x, y], fwd_end, zone_points)
                    .map(|(pt, _)| pt)
            }
        };

        if let Some(target) = escape_target {
            self.escaping = true;
            self.hunting = false;
            self.keypoints = vec![(target[0], target[1])];
            self.current_keypoint = 0;
            self.waypoints.clear();
            self.current_waypoint = 0;
            // Compute A* path avoiding own trail
            self.needs_path = true;
            true
        } else {
            // No escape found — zone centroid fallback will kick in via update()
            false
        }
    }

    // -----------------------------------------------------------------------
    // Tick update: returns desired steering angle
    // -----------------------------------------------------------------------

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
                self.avoid_walls(x, y, self.fallback_angle, world_half)
            }
            BotState::FollowingPath => {
                if let Some(&(wx, wy)) = self.waypoints.get(self.current_waypoint) {
                    let dx = wx - x;
                    let dy = wy - y;
                    let dist_sq = dx * dx + dy * dy;

                    if dist_sq < WAYPOINT_REACH_DIST * WAYPOINT_REACH_DIST {
                        self.current_waypoint += 1;

                        if self.current_waypoint >= self.waypoints.len() {
                            self.on_keypoint_reached(zone_cx, zone_cy, x, y);

                            if self.state == BotState::Planning {
                                return (zone_cy - y).atan2(zone_cx - x);
                            }
                        }
                    }

                    let target_wp = self
                        .waypoints
                        .get(self.current_waypoint)
                        .copied()
                        .unwrap_or((wx, wy));
                    let angle = (target_wp.1 - y).atan2(target_wp.0 - x);
                    self.avoid_walls(x, y, angle, world_half)
                } else {
                    self.needs_path = true;
                    self.avoid_walls(x, y, self.fallback_angle, world_half)
                }
            }
            BotState::DirectSteering => {
                if let Some(&(tx, ty)) = self.keypoints.get(self.current_keypoint) {
                    let dx = tx - x;
                    let dy = ty - y;
                    let dist_sq = dx * dx + dy * dy;

                    if dist_sq < KEYPOINT_REACH_DIST * KEYPOINT_REACH_DIST {
                        self.on_keypoint_reached(zone_cx, zone_cy, x, y);

                        if self.state == BotState::Planning {
                            return (zone_cy - y).atan2(zone_cx - x);
                        }
                    }

                    let angle = dy.atan2(dx);
                    self.avoid_walls(x, y, angle, world_half)
                } else if outside_zone {
                    (zone_cy - y).atan2(zone_cx - x)
                } else {
                    self.needs_plan = true;
                    self.state = BotState::Planning;
                    self.fallback_angle
                }
            }
        }
    }

    /// Handle reaching a keypoint: advance to next or finish cycle.
    fn on_keypoint_reached(&mut self, zone_cx: f32, zone_cy: f32, x: f32, y: f32) {
        // If hunting, the single keypoint is the hunt target. Done hunting.
        if self.hunting {
            self.hunting = false;
            // Resume previous expansion: need new plan since we deviated
            self.needs_plan = true;
            self.state = BotState::Planning;
            return;
        }

        // If escaping, we reached the zone boundary. Engine will detect zone entry.
        if self.escaping {
            // Steer toward zone center to ensure re-entry
            self.escaping = false;
            self.fallback_angle = (zone_cy - y).atan2(zone_cx - x);
            self.needs_plan = true;
            self.state = BotState::Planning;
            return;
        }

        // Normal expansion: advance to next keypoint
        self.current_keypoint += 1;
        self.waypoints.clear();
        self.current_waypoint = 0;

        if self.current_keypoint >= self.keypoints.len() {
            self.needs_plan = true;
            self.state = BotState::Planning;
        } else {
            self.needs_path = true;
        }
    }

    // -----------------------------------------------------------------------
    // Helper methods
    // -----------------------------------------------------------------------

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

    /// Pick a random point near origin, NOT in own zone.
    /// Per-axis independent offset ±(WANDER_DIST_MIN..WANDER_DIST_MAX),
    /// matching legacy getRandomWorldDest. Snaps to grid cell center.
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
            // Per-axis sign: ±1
            self.seed = self.seed.wrapping_add(13);
            let sign_x = if cheap_random(self.seed, 20 + attempt) < 0.5 { -1.0 } else { 1.0 };
            self.seed = self.seed.wrapping_add(3);
            let sign_y = if cheap_random(self.seed, 30 + attempt) < 0.5 { -1.0 } else { 1.0 };

            // Per-axis wander distance
            self.seed = self.seed.wrapping_add(7);
            let dx = WANDER_DIST_MIN
                + cheap_random(self.seed, 40 + attempt) * (WANDER_DIST_MAX - WANDER_DIST_MIN);
            self.seed = self.seed.wrapping_add(11);
            let dy = WANDER_DIST_MIN
                + cheap_random(self.seed, 50 + attempt) * (WANDER_DIST_MAX - WANDER_DIST_MIN);

            let wx = (origin_x + dx * sign_x).clamp(-world_half + margin, world_half - margin);
            let wy = (origin_y + dy * sign_y).clamp(-world_half + margin, world_half - margin);

            if let Some((col, row)) = grid.world_to_cell(wx, wy) {
                if grid.cell_owner(col, row) != player_id {
                    return grid.cell_to_world(col, row);
                }
            }
        }

        let wx = origin_x.clamp(-world_half + margin, world_half - margin);
        let wy = origin_y.clamp(-world_half + margin, world_half - margin);
        (wx, wy)
    }

    fn avoid_walls(&self, x: f32, y: f32, angle: f32, world_half: f32) -> f32 {
        let margin = world_half * 0.15;
        let mut a = angle;

        if x > world_half - margin {
            a = std::f32::consts::PI;
        } else if x < -world_half + margin {
            a = 0.0;
        }
        if y > world_half - margin {
            a = -std::f32::consts::FRAC_PI_2;
        } else if y < -world_half + margin {
            a = std::f32::consts::FRAC_PI_2;
        }
        a
    }
}

// ---------------------------------------------------------------------------
// Public utilities
// ---------------------------------------------------------------------------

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
    let mut h = seed
        .wrapping_mul(2654435761)
        .wrapping_add(salt.wrapping_mul(2246822519));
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
    f: u32,
    g: u32,
    col: u32,
    row: u32,
}

impl Ord for AstarNode {
    fn cmp(&self, other: &Self) -> Ordering {
        other.f.cmp(&self.f).then_with(|| other.g.cmp(&self.g))
    }
}

impl PartialOrd for AstarNode {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn octile_heuristic(a: (u32, u32), b: (u32, u32)) -> u32 {
    let dx = (a.0 as i32 - b.0 as i32).unsigned_abs();
    let dy = (a.1 as i32 - b.1 as i32).unsigned_abs();
    let (min, max) = if dx < dy { (dx, dy) } else { (dy, dx) };
    10 * max + 4 * min
}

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

    const DIRS: [(i32, i32, u32); 8] = [
        (-1, 0, 10),
        (1, 0, 10),
        (0, -1, 10),
        (0, 1, 10),
        (-1, -1, 14),
        (-1, 1, 14),
        (1, -1, 14),
        (1, 1, 14),
    ];

    let mut iterations = 0u32;

    while let Some(current) = open.pop() {
        iterations += 1;
        if iterations > ASTAR_MAX_ITERATIONS {
            return None;
        }

        let ck = key(current.col, current.row);
        if closed[ck] {
            continue;
        }
        closed[ck] = true;

        if current.col == goal.0 && current.row == goal.1 {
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

            // Prevent diagonal corner-cutting: both adjacent cardinal
            // cells must be passable to allow a diagonal move.
            if dc != 0 && dr != 0 {
                let card_col = (current.col as i32 + dc) as u32;
                let card_row = (current.row as i32 + dr) as u32;
                if is_blocked(card_col, current.row) || is_blocked(current.col, card_row) {
                    continue;
                }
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

    None
}

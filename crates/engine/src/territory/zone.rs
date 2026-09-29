use crate::geometry;
use crate::territory::grid::Grid;

#[cfg(test)]
mod tests;

pub(crate) const INITIAL_ZONE_RADIUS: f32 = 6.0;
const ZONE_TESSELLATION: usize = 16;

/// A player's territory zone: polygon boundary + grid cells.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct Zone {
    /// Smooth polygon boundary points
    pub points: Vec<[f32; 2]>,
    /// Area computed via shoelace formula
    pub area: f32,
    /// Owner player ID
    pub owner: u8,
    /// Fixed interior point, guaranteed to be inside the zone polygon.
    /// Set at zone creation (spawn center). Used as the reference point when
    /// deciding which side of a polygon cut to keep (legacy `head` concept).
    pub head: [f32; 2],
    /// The ground won by the last capture, as its own polygon, for the renderer
    /// to raise into place before it redraws the zone as one piece. Emptied
    /// once the render buffer has taken it, so it is readable for exactly the
    /// tick the capture happened on.
    ///
    /// Skipped by serde: it is a one-tick render hint, and a snapshot is a
    /// description of the board, not of what just happened on it.
    #[serde(skip)]
    pub last_capture: Vec<[f32; 2]>,
    /// Area the last capture added, in world units². One-tick, like
    /// `last_capture`, and read alongside it by the render buffer.
    #[serde(skip)]
    pub last_capture_gain: f32,
}

impl Zone {
    pub fn new(owner: u8) -> Self {
        Self {
            points: Vec::new(),
            area: 0.0,
            owner,
            head: [0.0, 0.0],
            last_capture: Vec::new(),
            last_capture_gain: 0.0,
        }
    }

    /// Create initial circular zone polygon around spawn point.
    pub fn init_circle(&mut self, cx: f32, cy: f32) {
        let mut path = geometry::circle_path(ZONE_TESSELLATION, INITIAL_ZONE_RADIUS);
        for p in &mut path {
            p[0] += cx;
            p[1] += cy;
        }
        self.points = path;
        self.area = geometry::polygon_area(&self.points);
        // Anchor the interior reference point at the spawn center.
        // This point remains inside the polygon as the zone expands.
        self.head = [cx, cy];
    }

    /// Check if a world point is inside this zone's polygon.
    pub fn contains_point(&self, x: f32, y: f32) -> bool {
        geometry::point_in_polygon(x, y, &self.points)
    }

    /// Union zone polygon with trail. Trail starts/ends on zone boundary.
    /// `head` is the player position used to pick which side to keep.
    pub fn union_with_trail(&mut self, trail: &[(f32, f32)], head: [f32; 2]) {
        if trail.len() < 2 || self.points.len() < 3 {
            return;
        }

        // Convert trail (f32, f32) tuples to [f32; 2]
        let trail_arr: Vec<[f32; 2]> = trail.iter().map(|&(x, y)| [x, y]).collect();

        if let Some(union) = geometry::union_polygon_and_trail_parts(&self.points, &trail_arr, head)
        {
            if union.zone.len() >= 3 {
                let before = self.area;
                self.points = union.zone;
                self.area = geometry::polygon_area(&self.points);
                self.last_capture = union.piece;
                self.last_capture_gain = (self.area - before).max(0.0);
            }
        }
    }

    /// Stamp zone polygon cells onto the grid.
    pub fn update_grid_cells(&self, grid: &mut Grid) {
        if self.points.is_empty() || grid.size == 0 {
            return;
        }

        // Find bounding box of polygon in grid space
        let mut min_x = f32::MAX;
        let mut min_y = f32::MAX;
        let mut max_x = f32::MIN;
        let mut max_y = f32::MIN;
        for p in &self.points {
            min_x = min_x.min(p[0]);
            min_y = min_y.min(p[1]);
            max_x = max_x.max(p[0]);
            max_y = max_y.max(p[1]);
        }

        // Convert world bbox to grid cell range
        let half = grid.world_extent() * 0.5;
        let cs = grid.cell_size;
        // Clamp BOTH ends of each bound into the grid. Clamping only one end
        // lets a polygon lying entirely off one side produce a negative bound,
        // which casts to a near-4-billion u32 and turns the loop below into a
        // hang rather than a no-op.
        let last = grid.size as i32 - 1;
        let col_min = (((min_x + half) / cs).floor() as i32).clamp(0, last) as u32;
        let col_max = (((max_x + half) / cs).ceil() as i32).clamp(0, last) as u32;
        let row_min = (((min_y + half) / cs).floor() as i32).clamp(0, last) as u32;
        let row_max = (((max_y + half) / cs).ceil() as i32).clamp(0, last) as u32;

        // Scanline: for each row, find once which edges cross its centre
        // line, then test each cell against just those. This is exactly
        // `point_in_polygon` — same crossing rule, same arithmetic, so the
        // same cells — without re-walking every edge for every cell. On a
        // zone of a few hundred points that took most of a capture tick
        // (2.4 ms of 3 for a zone a third of the field). See docs/adr/0079.
        if self.points.len() < 3 {
            return;
        }
        let mut crossings: Vec<(f32, f32)> = Vec::with_capacity(16);
        for row in row_min..=row_max {
            let (_, py) = grid.cell_to_world(col_min, row);
            crossings.clear();
            let mut prev = self.points[self.points.len() - 1];
            for &next in &self.points {
                if (next[1] > py) != (prev[1] > py) {
                    let reach = (py - next[1]) * (prev[0] - next[0]) / (prev[1] - next[1]);
                    crossings.push((next[0], reach));
                }
                prev = next;
            }
            if crossings.is_empty() {
                continue;
            }
            for col in col_min..=col_max {
                let (px, _) = grid.cell_to_world(col, row);
                let inside = crossings.iter().fold(false, |inside, &(nx, reach)| inside ^ ((px - nx) < reach));
                if inside {
                    grid.set(col, row, self.owner);
                }
            }
        }
    }

}

// --- Module-level functions that match the old API ---

/// Create an initial circular zone and stamp it onto the grid.
pub fn create_initial_zone(grid: &mut Grid, cx: f32, cy: f32, owner: u8) -> Zone {
    let mut zone = Zone::new(owner);
    zone.init_circle(cx, cy);
    zone.update_grid_cells(grid);
    zone
}

/// Capture territory: union zone polygon with trail, then update grid cells.
/// Trail start/end should be on (or very near) the zone polygon boundary.
pub fn capture_territory(
    grid: &mut Grid,
    zone: &mut Zone,
    trail_points: &[(f32, f32)],
    head: [f32; 2],
) {
    if trail_points.len() < 2 {
        return;
    }

    // 1. Union zone polygon with trail → new expanded polygon
    let old_points = zone.points.clone();
    zone.union_with_trail(trail_points, head);

    // 2. If union failed (polygon didn't grow), keep old polygon
    if zone.points.len() < 3 {
        zone.points = old_points;
        return;
    }

    // 3. Re-stamp grid cells from the new polygon
    //    (update_grid_cells only ADDS cells, doesn't remove old ones — zone can only grow)
    zone.update_grid_cells(grid);
}


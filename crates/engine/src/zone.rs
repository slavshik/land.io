use crate::geometry;
use crate::grid::Grid;

const INITIAL_ZONE_RADIUS: f32 = 6.0;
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
}

impl Zone {
    pub fn new(owner: u8) -> Self {
        Self {
            points: Vec::new(),
            area: 0.0,
            owner,
            head: [0.0, 0.0],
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

        if let Some(new_poly) = geometry::union_polygon_and_trail(&self.points, &trail_arr, head) {
            if new_poly.len() >= 3 {
                // Smooth the polygon with 2 iterations of Chaikin subdivision
                self.points = new_poly;
                self.area = geometry::polygon_area(&self.points);
            }
        }
    }

    /// Stamp zone polygon cells onto the grid.
    pub fn update_grid_cells(&self, grid: &mut Grid) {
        if self.points.is_empty() {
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
        let col_min = (((min_x + half) / cs).floor() as i32).max(0) as u32;
        let col_max = (((max_x + half) / cs).ceil() as i32).min(grid.size as i32 - 1) as u32;
        let row_min = (((min_y + half) / cs).floor() as i32).max(0) as u32;
        let row_max = (((max_y + half) / cs).ceil() as i32).min(grid.size as i32 - 1) as u32;

        for row in row_min..=row_max {
            for col in col_min..=col_max {
                let (wx, wy) = grid.cell_to_world(col, row);
                if geometry::point_in_polygon(wx, wy, &self.points) {
                    grid.set(col, row, self.owner);
                }
            }
        }
    }

    pub fn is_empty(&self) -> bool {
        self.points.len() < 3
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

/// Check if the player at world (x,y) is standing on their own zone.
/// Uses grid cell check (fast O(1)).
pub fn is_in_own_zone(grid: &Grid, x: f32, y: f32, owner: u8) -> bool {
    if let Some((col, row)) = grid.world_to_cell(x, y) {
        grid.get(col, row) == owner
    } else {
        false
    }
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

/// Count how many cells a player owns.
pub fn zone_area(grid: &Grid, owner: u8) -> u32 {
    let mut count = 0u32;
    for row in 0..grid.size {
        for col in 0..grid.size {
            if grid.get(col, row) == owner {
                count += 1;
            }
        }
    }
    count
}

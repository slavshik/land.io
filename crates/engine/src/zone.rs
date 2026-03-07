use crate::grid::Grid;

const INITIAL_ZONE_RADIUS: f32 = 3.0;

/// Stamp an initial circular zone around (cx, cy) for the given player.
pub fn create_initial_zone(grid: &mut Grid, cx: f32, cy: f32, owner: u8) {
    let r = INITIAL_ZONE_RADIUS;
    let size = grid.size;
    for row in 0..size {
        for col in 0..size {
            let (wx, wy) = grid.cell_to_world(col, row);
            let dx = wx - cx;
            let dy = wy - cy;
            if dx * dx + dy * dy <= r * r {
                grid.set(col, row, owner);
            }
        }
    }
}

/// Check if the player at world (x,y) is standing on their own zone.
pub fn is_in_own_zone(grid: &Grid, x: f32, y: f32, owner: u8) -> bool {
    if let Some((col, row)) = grid.world_to_cell(x, y) {
        grid.get(col, row) == owner
    } else {
        false
    }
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

/// Capture territory when trail closes (player re-enters own zone).
///
/// Algorithm:
/// 1. Rasterize trail segments onto a temp grid as barriers
/// 2. Flood fill from all border cells to find "outside" cells
/// 3. Everything NOT reached by flood AND not owned by another player = captured
///
/// `trail_points` includes the current player position as the final point.
pub fn capture_territory(
    grid: &mut Grid,
    trail_points: &[(f32, f32)],
    owner: u8,
) {
    if trail_points.len() < 2 {
        return;
    }

    let size = grid.size as usize;
    // Temp grid: 0=unknown, 1=barrier(trail), 2=outside(flooded), 3=already_owned_by_player
    let mut temp = vec![0u8; size * size];

    // Mark cells already owned by this player
    for row in 0..grid.size {
        for col in 0..grid.size {
            if grid.get(col, row) == owner {
                temp[(row * grid.size + col) as usize] = 3; // own zone
            }
        }
    }

    // Rasterize trail segments as barriers
    for i in 0..trail_points.len() - 1 {
        let (x0, y0) = trail_points[i];
        let (x1, y1) = trail_points[i + 1];
        rasterize_segment(grid, &mut temp, x0, y0, x1, y1);
    }

    // Flood fill from all border cells that are not barriers or owned
    let mut queue = Vec::with_capacity(size * 4);
    for col in 0..grid.size {
        // Top row
        let i = col as usize;
        if temp[i] == 0 {
            temp[i] = 2;
            queue.push((col, 0u32));
        }
        // Bottom row
        let i = ((grid.size - 1) * grid.size + col) as usize;
        if temp[i] == 0 {
            temp[i] = 2;
            queue.push((col, grid.size - 1));
        }
    }
    for row in 0..grid.size {
        // Left col
        let i = (row * grid.size) as usize;
        if temp[i] == 0 {
            temp[i] = 2;
            queue.push((0, row));
        }
        // Right col
        let i = (row * grid.size + grid.size - 1) as usize;
        if temp[i] == 0 {
            temp[i] = 2;
            queue.push((grid.size - 1, row));
        }
    }

    // BFS flood
    let mut head = 0;
    while head < queue.len() {
        let (cx, cy) = queue[head];
        head += 1;
        for (dx, dy) in [(-1i32, 0), (1, 0), (0, -1), (0, 1)] {
            let nx = cx as i32 + dx;
            let ny = cy as i32 + dy;
            if nx < 0 || ny < 0 || nx >= grid.size as i32 || ny >= grid.size as i32 {
                continue;
            }
            let ni = (ny as u32 * grid.size + nx as u32) as usize;
            if temp[ni] == 0 {
                temp[ni] = 2;
                queue.push((nx as u32, ny as u32));
            }
        }
    }

    // Everything that's still 0 (not flooded, not barrier, not already owned) = captured
    // Also trail cells (1) become owned
    for row in 0..grid.size {
        for col in 0..grid.size {
            let i = (row * grid.size + col) as usize;
            if temp[i] == 0 || temp[i] == 1 {
                grid.set(col, row, owner);
            }
        }
    }
}

/// Rasterize a line segment onto the temp grid using DDA.
fn rasterize_segment(grid: &Grid, temp: &mut [u8], x0: f32, y0: f32, x1: f32, y1: f32) {
    // Convert to grid coords
    let half = grid.size as f32 * 0.5;

    let gx0 = x0 + half;
    let gy0 = y0 + half;
    let gx1 = x1 + half;
    let gy1 = y1 + half;

    let dx = gx1 - gx0;
    let dy = gy1 - gy0;
    let steps = dx.abs().max(dy.abs()).ceil() as i32;
    if steps == 0 {
        // Single point
        if let Some((col, row)) = grid.world_to_cell(x0, y0) {
            let i = (row * grid.size + col) as usize;
            if temp[i] == 0 {
                temp[i] = 1;
            }
        }
        return;
    }

    let x_inc = dx / steps as f32;
    let y_inc = dy / steps as f32;

    let mut cx = gx0;
    let mut cy = gy0;
    for _ in 0..=steps {
        let col = cx.floor() as i32;
        let row = cy.floor() as i32;
        if col >= 0 && col < grid.size as i32 && row >= 0 && row < grid.size as i32 {
            let i = (row as u32 * grid.size + col as u32) as usize;
            if temp[i] == 0 {
                temp[i] = 1; // barrier
            }
        }
        cx += x_inc;
        cy += y_inc;
    }
}

/// NxN flat grid. Each cell stores owner_id (0 = free).
pub struct Grid {
    pub size: u32,
    pub cell_size: f32,
    cells: Vec<u8>,
}

impl Grid {
    pub fn new(size: u32, cell_size: f32) -> Self {
        Self {
            size,
            cell_size,
            cells: vec![0; (size * size) as usize],
        }
    }

    #[inline]
    pub fn idx(&self, col: u32, row: u32) -> usize {
        (row * self.size + col) as usize
    }

    #[inline]
    pub fn get(&self, col: u32, row: u32) -> u8 {
        self.cells[self.idx(col, row)]
    }

    #[inline]
    pub fn set(&mut self, col: u32, row: u32, owner: u8) {
        let i = self.idx(col, row);
        self.cells[i] = owner;
    }

    /// World extent = size * cell_size
    pub fn world_extent(&self) -> f32 {
        self.size as f32 * self.cell_size
    }

    pub fn in_bounds(&self, x: f32, y: f32) -> bool {
        let half = self.world_extent() * 0.5;
        x >= -half && x <= half && y >= -half && y <= half
    }

    /// Pick a spawn position (center of a random-ish free cell, but deterministic for now).
    pub fn spawn_position(&self, seed: u32) -> (f32, f32) {
        let half = self.world_extent() * 0.5;
        let angle = (seed as f32) * 2.399; // golden angle
        let radius = half * 0.4;
        let x = angle.cos() * radius;
        let y = angle.sin() * radius;
        (x, y)
    }

    /// World position → grid cell (col, row). Returns None if out of bounds.
    pub fn world_to_cell(&self, x: f32, y: f32) -> Option<(u32, u32)> {
        let half = self.world_extent() * 0.5;
        let col = ((x + half) / self.cell_size).floor() as i32;
        let row = ((y + half) / self.cell_size).floor() as i32;
        if col >= 0 && col < self.size as i32 && row >= 0 && row < self.size as i32 {
            Some((col as u32, row as u32))
        } else {
            None
        }
    }

    /// Grid cell (col, row) → world center position.
    pub fn cell_to_world(&self, col: u32, row: u32) -> (f32, f32) {
        let half = self.world_extent() * 0.5;
        (col as f32 * self.cell_size - half + self.cell_size * 0.5,
         row as f32 * self.cell_size - half + self.cell_size * 0.5)
    }

    /// Pointer to raw cells array (for JS zero-copy reads).
    pub fn cells_ptr(&self) -> *const u8 {
        self.cells.as_ptr()
    }

    /// Total number of cells.
    pub fn cells_len(&self) -> usize {
        self.cells.len()
    }

    /// Get all cells along a line from A to B (exact grid traversal, no gaps).
    /// Ported from legacy PGrid.getCellsLine — walks cell boundaries.
    pub fn get_cells_line(&self, ax: f32, ay: f32, bx: f32, by: f32) -> Vec<(u32, u32)> {
        let mut cells = Vec::new();
        let half = self.world_extent() * 0.5;
        let cs = self.cell_size;

        // Convert to grid-local coords (0-based)
        let lax = ax + half;
        let lay = ay + half;
        let lbx = bx + half;
        let lby = by + half;

        let dx = lbx - lax;
        let dy = lby - lay;

        let mut i = (lax / cs).floor() as i32;
        let mut j = (lay / cs).floor() as i32;
        let i_end = (lbx / cs).floor() as i32;
        let j_end = (lby / cs).floor() as i32;

        let s = self.size as i32;

        // Push starting cell
        if i >= 0 && i < s && j >= 0 && j < s {
            cells.push((i as u32, j as u32));
        }

        if i == i_end && j == j_end {
            return cells;
        }

        let horizontal = dx.abs() > dy.abs();

        if horizontal {
            let sign: i32 = if dx > 0.0 { 1 } else { -1 };
            let shift = if dx > 0.0 { 1 } else { 0 };
            let end = i_end + shift;
            let k = dy / dx * sign as f32;

            let mut ci = i + shift;
            let mut fj = (k * sign as f32 * (ci as f32 * cs - lax) + lay) / cs;

            while ci != end {
                let nj = fj.floor() as i32;
                // If row changed, add corner cell
                if nj != j {
                    if dx > 0.0 {
                        // Add cell at (prev_col, new_row)
                        if i >= 0 && i < s && nj >= 0 && nj < s {
                            cells.push((i as u32, nj as u32));
                        }
                    } else if ci != i {
                        // Add cell at (new_col, prev_row)
                        if ci >= 0 && ci < s && j >= 0 && j < s {
                            cells.push((ci as u32, j as u32));
                        }
                    }
                }

                i = ci;
                j = nj;
                if i >= 0 && i < s && j >= 0 && j < s {
                    cells.push((i as u32, j as u32));
                }

                ci += sign;
                fj += k;
            }
        } else {
            let sign: i32 = if dy > 0.0 { 1 } else { -1 };
            let shift = if dy > 0.0 { 1 } else { 0 };
            let end = j_end + shift;
            let k = dx / dy * sign as f32;

            let mut cj = j + shift;
            let mut fi = (k * sign as f32 * (cj as f32 * cs - lay) + lax) / cs;

            while cj != end {
                let ni = fi.floor() as i32;
                if ni != i {
                    if dy > 0.0 {
                        if ni >= 0 && ni < s && j >= 0 && j < s {
                            cells.push((ni as u32, j as u32));
                        }
                    } else if cj != j {
                        if i >= 0 && i < s && cj >= 0 && cj < s {
                            cells.push((i as u32, cj as u32));
                        }
                    }
                }

                i = ni;
                j = cj;
                if i >= 0 && i < s && j >= 0 && j < s {
                    cells.push((i as u32, j as u32));
                }

                cj += sign;
                fi += k;
            }
        }

        // Push final cell
        if i_end >= 0 && i_end < s && j_end >= 0 && j_end < s {
            let last = (i_end as u32, j_end as u32);
            if cells.last() != Some(&last) {
                cells.push(last);
            }
        }

        cells
    }

    /// Clear all cells owned by a specific player (set to 0).
    pub fn clear_owner(&mut self, owner: u8) {
        for cell in self.cells.iter_mut() {
            if *cell == owner {
                *cell = 0;
            }
        }
    }
}

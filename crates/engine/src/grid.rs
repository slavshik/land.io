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

    /// Clear all cells owned by a specific player (set to 0).
    pub fn clear_owner(&mut self, owner: u8) {
        for cell in self.cells.iter_mut() {
            if *cell == owner {
                *cell = 0;
            }
        }
    }
}

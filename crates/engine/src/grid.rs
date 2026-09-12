use std::collections::HashMap;
use serde::{Serialize, Deserialize};

/// NxN flat grid. Each cell stores owner_id (0 = free).
#[derive(Serialize, Deserialize)]
pub struct Grid {
    pub size: u32,
    pub cell_size: f32,
    pub cells: Vec<u8>,
    /// Trail spatial index: cell_key → list of (player_id, segment_index).
    /// cell_key = row * size + col.
    #[serde(skip)]
    trail_index: Vec<Vec<(u8, usize)>>,
    /// Flat per-cell trail owner view for debug rendering:
    /// 0 = no trail, 1..=254 = single owner id, 255 = contested (multiple owners).
    #[serde(skip)]
    trail_cells: Vec<u8>,
    /// Reverse lookup: player_id → cell_keys containing their trail segments.
    #[serde(skip)]
    player_trail_cells: HashMap<u8, Vec<u32>>,
}

#[cfg(test)]
mod tests;

impl Grid {
    /// Clone grid for snapshotting (only cells, skip derived indices).
    pub fn snapshot_clone(&self) -> Self {
        Self {
            size: self.size,
            cell_size: self.cell_size,
            cells: self.cells.clone(),
            trail_index: Vec::new(),
            trail_cells: Vec::new(),
            player_trail_cells: HashMap::new(),
        }
    }

    pub fn new(size: u32, cell_size: f32) -> Self {
        Self {
            size,
            cell_size,
            cells: vec![0; (size * size) as usize],
            trail_index: vec![Vec::new(); (size * size) as usize],
            trail_cells: vec![0; (size * size) as usize],
            player_trail_cells: HashMap::new(),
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
        let total_cells = (self.size * self.size) as usize;
        if total_cells == 0 {
            return (0.0, 0.0);
        }

        // Initial zone covers ~2 cells radius; require a margin from edges and other zones.
        // Use size/8 (min 6) to keep spawns away from corners on any grid size.
        let clear_radius: i32 = (self.size as i32 / 8).max(6);
        let start_idx = (Self::mix_seed(seed) as usize) % total_cells;

        // Deterministic cell-first scan: no world-space guessing.
        for offset in 0..total_cells {
            let idx = (start_idx + offset) % total_cells;
            let col = (idx as u32) % self.size;
            let row = (idx as u32) / self.size;

            if self.is_spawn_area_free(col, row, clear_radius) {
                return self.cell_to_world(col, row);
            }
        }

        // Fallback: any free non-trail cell, still deterministic.
        for offset in 0..total_cells {
            let idx = (start_idx + offset) % total_cells;
            if self.cells[idx] == 0 && self.trail_cells[idx] == 0 {
                let col = (idx as u32) % self.size;
                let row = (idx as u32) / self.size;
                return self.cell_to_world(col, row);
            }
        }

        (0.0, 0.0)
    }

    /// Returns true if all cells in a square radius are free of zone ownership and trail occupancy.
    /// Also rejects cells too close to the map edge to avoid corner spawns.
    fn is_spawn_area_free(&self, col: u32, row: u32, cell_radius: i32) -> bool {
        let cx = col as i32;
        let cy = row as i32;
        let size = self.size as i32;

        // Reject cells too close to the edge — the entire radius must fit on the grid.
        if cx - cell_radius < 0
            || cx + cell_radius >= size
            || cy - cell_radius < 0
            || cy + cell_radius >= size
        {
            return false;
        }

        for dr in -cell_radius..=cell_radius {
            for dc in -cell_radius..=cell_radius {
                let nc = cx + dc;
                let nr = cy + dr;

                let i = self.idx(nc as u32, nr as u32);
                if self.cells[i] != 0 || self.trail_cells[i] != 0 {
                    return false;
                }
            }
        }

        true
    }

    #[inline]
    fn mix_seed(mut x: u32) -> u32 {
        x ^= x >> 16;
        x = x.wrapping_mul(0x7feb_352d);
        x ^= x >> 15;
        x = x.wrapping_mul(0x846c_a68b);
        x ^ (x >> 16)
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
        (
            col as f32 * self.cell_size - half + self.cell_size * 0.5,
            row as f32 * self.cell_size - half + self.cell_size * 0.5,
        )
    }

    /// Pointer to raw cells array (for JS zero-copy reads).
    pub fn cells_ptr(&self) -> *const u8 {
        self.cells.as_ptr()
    }

    /// Total number of cells.
    pub fn cells_len(&self) -> usize {
        self.cells.len()
    }

    /// Pointer to raw trail debug array (same shape as `cells`).
    pub fn trail_cells_ptr(&self) -> *const u8 {
        self.trail_cells.as_ptr()
    }

    /// Total number of trail debug cells.
    pub fn trail_cells_len(&self) -> usize {
        self.trail_cells.len()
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
                    // For a negative dx the loop begins on the starting cell
                    // rather than the one after it, so the first iteration can
                    // re-emit it. Duplicates are not harmless: each returned
                    // cell costs one entry in the trail index.
                    let c = (i as u32, j as u32);
                    if cells.last() != Some(&c) {
                        cells.push(c);
                    }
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
                    // Same asymmetry as the horizontal branch: a negative dy
                    // starts the loop on the cell we are already standing in.
                    let c = (i as u32, j as u32);
                    if cells.last() != Some(&c) {
                        cells.push(c);
                    }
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

    /// Register a trail segment in the spatial index.
    /// Rasterizes the segment to cells and records (player_id, segment_index) in each.
    pub fn register_trail_segment(
        &mut self,
        player_id: u8,
        segment_index: usize,
        from: (f32, f32),
        to: (f32, f32),
    ) {
        let cells = self.get_cells_line(from.0, from.1, to.0, to.1);
        let player_cells = self.player_trail_cells.entry(player_id).or_default();
        for (col, row) in cells {
            let key = row * self.size + col;
            let ki = key as usize;
            if ki < self.trail_index.len() {
                self.trail_index[ki].push((player_id, segment_index));
                player_cells.push(key);
                self.trail_cells[ki] = trail_owner_debug_value(&self.trail_index[ki]);
            }
        }
    }

    /// Clear all trail segments for a player from the spatial index.
    pub fn clear_player_trail(&mut self, player_id: u8) {
        if let Some(cell_keys) = self.player_trail_cells.remove(&player_id) {
            for key in cell_keys {
                if let Some(entries) = self.trail_index.get_mut(key as usize) {
                    entries.retain(|&(pid, _)| pid != player_id);
                    self.trail_cells[key as usize] = trail_owner_debug_value(entries);
                }
            }
        }
    }

    /// Check if a cell contains trail segments belonging to a specific player.
    pub fn has_player_trail(&self, col: u32, row: u32, player_id: u8) -> bool {
        let key = (row * self.size + col) as usize;
        if key >= self.trail_index.len() {
            return false;
        }
        self.trail_index[key]
            .iter()
            .any(|&(pid, _)| pid == player_id)
    }

    /// Check if a cell is owned by a specific player (zone cell).
    pub fn cell_owner(&self, col: u32, row: u32) -> u8 {
        self.cells[self.idx(col, row)]
    }

    /// Total number of cell keys retained for cleanup across all players.
    /// Diagnostic only — see docs/PERF-WORKER.md.
    pub(crate) fn trail_cleanup_key_count(&self) -> usize {
        self.player_trail_cells.values().map(|v| v.len()).sum()
    }

    /// Get trail segments registered at a specific cell.
    pub fn trail_segments_at(&self, col: u32, row: u32) -> &[(u8, usize)] {
        let key = (row * self.size + col) as usize;
        if key < self.trail_index.len() {
            &self.trail_index[key]
        } else {
            &[]
        }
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

fn trail_owner_debug_value(entries: &[(u8, usize)]) -> u8 {
    if entries.is_empty() {
        return 0;
    }
    let first = entries[0].0;
    if entries.iter().all(|(pid, _)| *pid == first) {
        first
    } else {
        255
    }
}

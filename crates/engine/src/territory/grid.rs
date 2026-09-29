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

    /// Test-only since the field edge became a wall (`field.rs`): nothing in
    /// the game asks the grid whether a point is on the map any more.
    #[cfg(test)]
    pub fn in_bounds(&self, x: f32, y: f32) -> bool {
        let half = self.world_extent() * 0.5;
        x >= -half && x <= half && y >= -half && y <= half
    }

    /// Pick a spawn position anywhere on the grid. See `spawn_position_where`.
    #[cfg(test)]
    pub fn spawn_position(&self, seed: u32) -> (f32, f32) {
        self.spawn_position_where(seed, &[]).unwrap_or((0.0, 0.0))
    }

    /// Pick a spawn position: the centre of a free cell, deterministic per
    /// seed, and only where `fits[idx]` is true (an empty `fits` allows every
    /// cell; the engine uses it to keep the starting zone inside the field).
    ///
    /// First choice is a cell whose whole `clear_radius` square is on the grid
    /// and free of zones and trails, taking the first one in scan order from a
    /// seeded start. When the map is too crowded for that, it takes the most
    /// open free cell instead (largest clearance), again from the seeded
    /// start, so spawns degrade to "as far apart as possible" rather than to
    /// one shared point. `None` only when no allowed cell is free at all.
    ///
    /// One distance transform over the grid, O(cells), instead of testing a
    /// square around every candidate.
    pub fn spawn_position_where(&self, seed: u32, fits: &[bool]) -> Option<(f32, f32)> {
        let total_cells = (self.size * self.size) as usize;
        if total_cells == 0 {
            return None;
        }
        let allowed = |idx: usize| fits.is_empty() || fits.get(idx).copied().unwrap_or(false);

        // Size/8 (min 6) keeps spawns away from corners on any grid size.
        let clear_radius = (self.size / 8).max(6).min(u32::from(u16::MAX - 2)) as u16;
        let open = self.openness();
        let start_idx = (Self::mix_seed(seed) as usize) % total_cells;
        let scan = |want: u16| {
            (0..total_cells)
                .map(|offset| (start_idx + offset) % total_cells)
                .find(|&idx| open[idx] != u16::MAX && open[idx] >= want && allowed(idx))
        };

        let idx = match scan(clear_radius) {
            Some(idx) => idx,
            None => {
                let best = (0..total_cells)
                    .filter(|&idx| open[idx] != u16::MAX && allowed(idx))
                    .map(|idx| open[idx])
                    .max()?;
                scan(best)?
            }
        };
        let col = (idx as u32) % self.size;
        let row = (idx as u32) / self.size;
        Some(self.cell_to_world(col, row))
    }

    /// Per cell, the largest `r` such that the `r`-cell square around it is
    /// on the grid and free of zones and trails; `u16::MAX` marks an occupied
    /// cell. A two-pass Chebyshev distance transform to the nearest occupied
    /// cell, capped by the distance to the grid edge.
    fn openness(&self) -> Vec<u16> {
        let n = self.size as usize;
        let mut d = vec![u16::MAX - 1; n * n];
        for (i, v) in d.iter_mut().enumerate() {
            if self.cells[i] != 0 || self.trail_cells[i] != 0 {
                *v = 0;
            }
        }
        let at = |r: usize, c: usize| r * n + c;
        for r in 0..n {
            for c in 0..n {
                let mut m = d[at(r, c)];
                if c > 0 {
                    m = m.min(d[at(r, c - 1)].saturating_add(1));
                }
                if r > 0 {
                    m = m.min(d[at(r - 1, c)].saturating_add(1));
                    if c > 0 {
                        m = m.min(d[at(r - 1, c - 1)].saturating_add(1));
                    }
                    if c + 1 < n {
                        m = m.min(d[at(r - 1, c + 1)].saturating_add(1));
                    }
                }
                d[at(r, c)] = m;
            }
        }
        for r in (0..n).rev() {
            for c in (0..n).rev() {
                let mut m = d[at(r, c)];
                if c + 1 < n {
                    m = m.min(d[at(r, c + 1)].saturating_add(1));
                }
                if r + 1 < n {
                    m = m.min(d[at(r + 1, c)].saturating_add(1));
                    if c + 1 < n {
                        m = m.min(d[at(r + 1, c + 1)].saturating_add(1));
                    }
                    if c > 0 {
                        m = m.min(d[at(r + 1, c - 1)].saturating_add(1));
                    }
                }
                d[at(r, c)] = m;
            }
        }
        for r in 0..n {
            for c in 0..n {
                let i = at(r, c);
                if d[i] == 0 {
                    d[i] = u16::MAX;
                    continue;
                }
                // Free for `d - 1` cells around, and the square must fit.
                let edge = r.min(c).min(n - 1 - r).min(n - 1 - c) as u16;
                d[i] = (d[i] - 1).min(edge);
            }
        }
        d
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
    #[cfg(test)]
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
                    } else if cj != j && i >= 0 && i < s && cj >= 0 && cj < s {
                        cells.push((i as u32, cj as u32));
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
    #[cfg(test)]
    pub fn has_player_trail(&self, col: u32, row: u32, player_id: u8) -> bool {
        let key = (row * self.size + col) as usize;
        if key >= self.trail_index.len() {
            return false;
        }
        self.trail_index[key]
            .iter()
            .any(|&(pid, _)| pid == player_id)
    }

    /// Total number of cell keys retained for cleanup across all players.
    /// Diagnostic only — see docs/PERF-WORKER.md.
    #[cfg(test)]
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

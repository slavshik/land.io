/// Rich cell for spatial queries.
/// Each cell tracks which zones, players, and trail segments are present.

/// A range of trail point indices passing through a cell.
#[derive(Clone, Debug)]
pub struct TrailRange {
    pub player_id: u8,
    pub start_index: usize,
    pub end_index: Option<usize>,
}

/// Rich cell data for spatial queries in the game loop.
pub struct Cell {
    /// Which player zone IDs cover this cell
    pub zones: Vec<u8>,
    /// Which player IDs are currently in this cell
    pub players: Vec<u8>,
    /// Trail segment ranges passing through this cell
    pub trail_ranges: Vec<TrailRange>,
}

impl Cell {
    pub fn new() -> Self {
        Self {
            zones: Vec::new(),
            players: Vec::new(),
            trail_ranges: Vec::new(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.zones.is_empty() && self.players.is_empty() && self.trail_ranges.is_empty()
    }

    pub fn add_zone(&mut self, owner: u8) {
        if !self.zones.contains(&owner) {
            self.zones.push(owner);
        }
    }

    pub fn remove_zone(&mut self, owner: u8) {
        self.zones.retain(|&z| z != owner);
    }

    pub fn add_player(&mut self, id: u8) {
        if !self.players.contains(&id) {
            self.players.push(id);
        }
    }

    pub fn remove_player(&mut self, id: u8) {
        self.players.retain(|&p| p != id);
    }

    pub fn add_trail_open(&mut self, player_id: u8, start_index: usize) {
        self.trail_ranges.push(TrailRange {
            player_id,
            start_index,
            end_index: None,
        });
    }

    pub fn close_trail(&mut self, player_id: u8, end_index: usize) {
        for range in self.trail_ranges.iter_mut().rev() {
            if range.player_id == player_id && range.end_index.is_none() {
                range.end_index = Some(end_index);
                return;
            }
        }
    }

    pub fn clear_trail(&mut self, player_id: u8) {
        self.trail_ranges.retain(|r| r.player_id != player_id);
    }

    pub fn clear_all(&mut self) {
        self.zones.clear();
        self.players.clear();
        self.trail_ranges.clear();
    }
}

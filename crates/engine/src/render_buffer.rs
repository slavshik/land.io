/// Shared memory buffers that JS reads via typed array views.
/// All data is flat f32 arrays, organized per-player.
pub struct RenderBuffer {
    /// Per-player position data: [x, y, angle, alive, id] (5 floats per player)
    pub players: Vec<f32>,
    /// Per-player trail buffers: trail_buffers[idx] = [x0, y0, x1, y1, ...]
    pub trail_buffers: Vec<Vec<f32>>,
    /// Per-player zone polygon buffers: zone_buffers[idx] = [x0, y0, x1, y1, ...]
    pub zone_buffers: Vec<Vec<f32>>,
    /// Per-player groove trail buffers: sampled trail points that are over
    /// a foreign zone. Format: [x0,y0, x1,y1, ..., NaN,NaN, x10,y10, ...]
    /// NaN pairs separate discontinuous runs.
    pub groove_buffers: Vec<Vec<f32>>,
}

impl RenderBuffer {
    pub fn new() -> Self {
        Self {
            players: Vec::with_capacity(64),
            trail_buffers: Vec::new(),
            zone_buffers: Vec::new(),
            groove_buffers: Vec::new(),
        }
    }

    /// Ensure we have at least `count` trail and zone buffers allocated.
    pub fn ensure_capacity(&mut self, count: usize) {
        while self.trail_buffers.len() < count {
            self.trail_buffers.push(Vec::with_capacity(256));
        }
        while self.zone_buffers.len() < count {
            self.zone_buffers.push(Vec::with_capacity(256));
        }
        while self.groove_buffers.len() < count {
            self.groove_buffers.push(Vec::with_capacity(128));
        }
    }

    /// Get trail buffer for a player by index. Returns empty slice if out of range.
    pub fn trail_data(&self, idx: usize) -> &[f32] {
        self.trail_buffers.get(idx).map_or(&[], |v| v.as_slice())
    }

    /// Get zone polygon buffer for a player by index. Returns empty slice if out of range.
    pub fn zone_data(&self, idx: usize) -> &[f32] {
        self.zone_buffers.get(idx).map_or(&[], |v| v.as_slice())
    }

    /// Get groove buffer for a player by index. Returns empty slice if out of range.
    pub fn groove_data(&self, idx: usize) -> &[f32] {
        self.groove_buffers.get(idx).map_or(&[], |v| v.as_slice())
    }
}

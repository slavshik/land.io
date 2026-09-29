/// Shared memory buffers that JS reads via typed array views.
/// All data is flat f32 arrays, organized per-player.
pub struct RenderBuffer {
    /// Per-player data, `PLAYER_STRIDE` floats each: x, y, angle, alive, id,
    /// dying_progress, hunting, zone_share, capture_share, score, skulls,
    /// coins, cut_at. See `GameEngine::update_render_buffer`.
    pub players: Vec<f32>,
    /// Per-player trail buffers: trail_buffers[idx] = [x0, y0, x1, y1, ...]
    pub trail_buffers: Vec<Vec<f32>>,
    /// Per-player zone polygon buffers: zone_buffers[idx] = [x0, y0, x1, y1, ...]
    pub zone_buffers: Vec<Vec<f32>>,
    /// Per-player buffers holding just the ground won by a capture, as its own
    /// polygon: `[x0, y0, x1, y1, ...]`. Non-empty only on the tick of the
    /// capture — the renderer raises it into place and then draws the merged
    /// zone from `zone_buffers`.
    pub capture_buffers: Vec<Vec<f32>>,
    /// Per-player groove trail buffers: the parts of a trail that lie over a
    /// foreign zone. Four floats per point — `x, y, cap_nx, cap_ny` — where the
    /// cap normal is the zone edge's inward normal at a point that sits on a
    /// zone boundary and (0, 0) at an ordinary interior point. Runs of points
    /// are separated by a quad of NaN:
    /// `[x0,y0,nx0,ny0, x1,y1,0,0, ..., NaN,NaN,NaN,NaN, x0,y0,nx0,ny0, ...]`.
    pub groove_buffers: Vec<Vec<f32>>,
    /// Per-player kill lists: ids of the players this life has killed, oldest
    /// first. A copy of `PlayerState::kills`.
    pub kill_buffers: Vec<Vec<u8>>,
    /// Every collectible on the field, `COLLECTIBLE_STRIDE` floats each,
    /// rewritten only when the set changes. See `Collectibles::write_render`.
    pub collectibles: Vec<f32>,
    /// Pickups on this tick, `COLLECT_EVENT_STRIDE` floats each; empty on
    /// every other tick.
    pub collect_events: Vec<f32>,
}

impl RenderBuffer {
    pub fn new() -> Self {
        Self {
            players: Vec::with_capacity(64),
            trail_buffers: Vec::new(),
            zone_buffers: Vec::new(),
            capture_buffers: Vec::new(),
            groove_buffers: Vec::new(),
            kill_buffers: Vec::new(),
            collectibles: Vec::with_capacity(
                crate::collectible::MAX_COLLECTIBLES * crate::collectible::COLLECTIBLE_STRIDE,
            ),
            collect_events: Vec::with_capacity(8 * crate::collectible::COLLECT_EVENT_STRIDE),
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
        while self.capture_buffers.len() < count {
            self.capture_buffers.push(Vec::with_capacity(64));
        }
        while self.groove_buffers.len() < count {
            self.groove_buffers.push(Vec::with_capacity(128));
        }
        while self.kill_buffers.len() < count {
            self.kill_buffers.push(Vec::with_capacity(crate::components::MAX_KILLS));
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

    /// Get capture-piece buffer for a player by index. Returns empty slice if out of range.
    pub fn capture_data(&self, idx: usize) -> &[f32] {
        self.capture_buffers.get(idx).map_or(&[], |v| v.as_slice())
    }

    /// Get kill list for a player by index. Returns empty slice if out of range.
    pub fn kill_data(&self, idx: usize) -> &[u8] {
        self.kill_buffers.get(idx).map_or(&[], |v| v.as_slice())
    }

    /// Get groove buffer for a player by index. Returns empty slice if out of range.
    pub fn groove_data(&self, idx: usize) -> &[f32] {
        self.groove_buffers.get(idx).map_or(&[], |v| v.as_slice())
    }
}

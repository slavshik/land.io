/// Shared memory buffers that JS reads via typed array views.
/// All data is flat f32 arrays.
pub struct RenderBuffer {
    /// Player data: [x, y, dir, alive] per player
    pub players: Vec<f32>,
    /// Trail points: [x0, y0, x1, y1, ...] — includes current position as last point
    pub trail: Vec<f32>,
    /// Zone polygon points: [x0, y0, x1, y1, ...] — smooth boundary for rendering
    pub zone_polygon: Vec<f32>,
}

impl RenderBuffer {
    pub fn new() -> Self {
        Self {
            players: Vec::with_capacity(16),
            trail: Vec::with_capacity(256),
            zone_polygon: Vec::with_capacity(256),
        }
    }
}

#[cfg(test)]
mod tests;

/// Result of adding a point to the trail.
/// Contains the segment that was created/extended, for cell index registration.
pub struct TrailAddResult {
    /// Index of the segment (points[segment_index]..points[segment_index+1])
    pub segment_index: usize,
    /// Start point for cell registration (may be partial for collinear extension)
    pub from: (f32, f32),
    /// End point for cell registration
    pub to: (f32, f32),
}

/// Trail: ordered list of 2D waypoints.
/// A new waypoint is added when the player changes direction.
/// The current position is always the implicit last point.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct Trail {
    /// (x, y) waypoints — the first point is where the trail started
    pub points: Vec<(f32, f32)>,
    /// Running sum of distances between consecutive waypoints (excludes
    /// the live segment from the last waypoint to the current position).
    /// Maintained incrementally so `length()` is O(1).
    pub cumulative_length: f32,
    /// Render-only anchor point inside the zone, prepended in write_to_buffer
    /// to close the visual gap between trail and zone polygon.
    pub anchor: Option<(f32, f32)>,
}

impl Trail {
    pub fn new() -> Self {
        Self {
            points: Vec::with_capacity(64),
            cumulative_length: 0.0,
            anchor: None,
        }
    }

    pub fn clear(&mut self) {
        self.points.clear();
        self.cumulative_length = 0.0;
        self.anchor = None;
    }

    /// Start a new trail from current position
    pub fn start(&mut self, x: f32, y: f32) {
        self.points.clear();
        self.cumulative_length = 0.0;
        self.points.push((x, y));
        // anchor is set externally before start(); don't clear it here
    }

    /// Set a render-only anchor point inside the zone.
    /// Prepended before trail points in write_to_buffer to close the
    /// visual gap between trail ribbon and zone polygon.
    pub fn set_anchor(&mut self, x: f32, y: f32) {
        self.anchor = Some((x, y));
    }

    /// Add a waypoint. If the new point is collinear with the last two,
    /// update the last point instead of adding a new one (straight-line optimization).
    /// Returns segment info for cell index registration, or None if no segment yet.
    pub fn add_point(&mut self, x: f32, y: f32) -> Option<TrailAddResult> {
        let len = self.points.len();
        if len >= 2 {
            let (px, py) = self.points[len - 2];
            let (qx, qy) = self.points[len - 1];
            // Cross product to check collinearity
            let val = (y - py) * (qx - x) - (x - px) * (qy - y);
            if val.abs() < 1e-4 {
                // Collinear — extend the last segment in-place.
                // Adjust cumulative_length: subtract old segment, add new one.
                let old_end = self.points[len - 1];
                let old_len = dist(px, py, qx, qy);
                let new_len = dist(px, py, x, y);
                self.cumulative_length += new_len - old_len;
                self.points[len - 1] = (x, y);
                return Some(TrailAddResult {
                    segment_index: len - 2,
                    from: old_end,
                    to: (x, y),
                });
            }
        }
        // New direction — commit the segment from the previous last point.
        if let Some(&(lx, ly)) = self.points.last() {
            self.cumulative_length += dist(lx, ly, x, y);
        }
        self.points.push((x, y));

        let new_len = self.points.len();
        if new_len >= 2 {
            Some(TrailAddResult {
                segment_index: new_len - 2,
                from: self.points[new_len - 2],
                to: (x, y),
            })
        } else {
            None
        }
    }

    /// Total length of the trail in world units. O(1).
    pub fn length(&self, cur_x: f32, cur_y: f32) -> f32 {
        if self.points.is_empty() {
            return 0.0;
        }
        let (lx, ly) = self.points[self.points.len() - 1];
        self.cumulative_length + dist(lx, ly, cur_x, cur_y)
    }

    /// Check if the movement segment (prev→cur) intersects any existing trail segment.
    /// Also checks the "head" segment (last_point→cur) against non-adjacent segments.
    /// The engine uses `self_cut_arc`, which also says where; this stays for
    /// the tests that pin the rule.
    #[cfg(test)]
    pub fn check_self_intersection_segment(
        &self,
        prev_x: f32,
        prev_y: f32,
        cur_x: f32,
        cur_y: f32,
    ) -> bool {
        self.self_cut_arc(prev_x, prev_y, cur_x, cur_y).is_some()
    }

    /// Where the movement segment (prev→cur), or the head segment
    /// (last_point→cur), first crosses the trail itself, as an arc length
    /// (`arc_to`); `None` when it does not. The same checks as
    /// `check_self_intersection_segment`.
    pub fn self_cut_arc(&self, prev_x: f32, prev_y: f32, cur_x: f32, cur_y: f32) -> Option<f32> {
        if self.points.len() < 2 {
            return None;
        }

        let last_idx = self.points.len() - 1;

        // Check movement segment (prev→cur) against all trail segments except the last one
        // (the last segment shares an endpoint with the movement)
        if prev_x != cur_x || prev_y != cur_y {
            for i in 0..(last_idx.saturating_sub(1)) {
                let (ax, ay) = self.points[i];
                let (bx, by) = self.points[i + 1];
                if segments_intersect(ax, ay, bx, by, prev_x, prev_y, cur_x, cur_y) {
                    return Some(self.cut_arc(i, prev_x, prev_y, cur_x, cur_y));
                }
            }
        }

        // Also check head segment (last_point→cur) against non-adjacent segments
        if self.points.len() >= 3 {
            let (cx, cy) = self.points[last_idx];
            for i in 0..(last_idx - 1) {
                let (ax, ay) = self.points[i];
                let (bx, by) = self.points[i + 1];
                if segments_intersect(ax, ay, bx, by, cx, cy, cur_x, cur_y) {
                    return Some(self.cut_arc(i, cx, cy, cur_x, cur_y));
                }
            }
        }

        None
    }

    /// Length of the trail as drawn, from its start to waypoint `idx`: the
    /// render anchor's stub first, then each segment. The same line the
    /// renderer draws from `write_to_buffer`, so an arc length means the same
    /// point to both.
    pub fn arc_to(&self, idx: usize) -> f32 {
        let mut arc = match (self.anchor, self.points.first()) {
            (Some((ax, ay)), Some(&(x, y))) => dist(ax, ay, x, y),
            _ => 0.0,
        };
        for w in self.points.windows(2).take(idx) {
            arc += dist(w[0].0, w[0].1, w[1].0, w[1].1);
        }
        arc
    }

    /// Arc length (`arc_to`) at which query segment `(p, q)` crosses the
    /// committed segment `seg_idx`.
    pub fn cut_arc(&self, seg_idx: usize, px: f32, py: f32, qx: f32, qy: f32) -> f32 {
        let Some(&a) = self.points.get(seg_idx) else {
            return self.arc_to(self.points.len().saturating_sub(1));
        };
        let b = self.points.get(seg_idx + 1).copied().unwrap_or(a);
        self.arc_to(seg_idx) + crossing_along(a, b, (px, py), (qx, qy))
    }

    /// Arc length (`arc_to`) at which query segment `(p, q)` crosses the live
    /// segment, from the last waypoint to the owner at `(owner_x, owner_y)`.
    pub fn live_cut_arc(&self, px: f32, py: f32, qx: f32, qy: f32, owner_x: f32, owner_y: f32) -> f32 {
        let last = self.points.len().saturating_sub(1);
        let Some(&a) = self.points.last() else {
            return 0.0;
        };
        self.arc_to(last) + crossing_along(a, (owner_x, owner_y), (px, py), (qx, qy))
    }

    /// Check if a specific committed trail segment intersects with the query segment.
    pub fn check_segment_intersection(
        &self,
        seg_idx: usize,
        px: f32,
        py: f32,
        qx: f32,
        qy: f32,
    ) -> bool {
        if seg_idx + 1 >= self.points.len() {
            return false;
        }
        let (ax, ay) = self.points[seg_idx];
        let (bx, by) = self.points[seg_idx + 1];
        segments_intersect(ax, ay, bx, by, px, py, qx, qy)
    }

    /// Check if the live segment (last waypoint → owner position) intersects with the query segment.
    pub fn check_live_segment_intersection(
        &self,
        px: f32,
        py: f32,
        qx: f32,
        qy: f32,
        owner_x: f32,
        owner_y: f32,
    ) -> bool {
        if self.points.is_empty() {
            return false;
        }
        let (lx, ly) = *self.points.last().unwrap();
        let dx = owner_x - lx;
        let dy = owner_y - ly;
        if dx * dx + dy * dy <= 1e-8 {
            return false;
        }
        segments_intersect(lx, ly, owner_x, owner_y, px, py, qx, qy)
    }

    /// Flatten trail points + current position into a flat f32 buffer for JS.
    /// Format: [x0, y0, x1, y1, ..., cur_x, cur_y]
    pub fn write_to_buffer(&self, cur_x: f32, cur_y: f32, buf: &mut Vec<f32>) {
        buf.clear();
        // Prepend anchor (inside-zone point) to close visual gap
        if let Some((ax, ay)) = self.anchor {
            buf.push(ax);
            buf.push(ay);
        }
        for &(x, y) in &self.points {
            buf.push(x);
            buf.push(y);
        }
        if let Some(&(lx, ly)) = self.points.last() {
            // Avoid duplicate terminal points; they create zero-length segments
            // that make the ribbon geometry unstable in the renderer.
            let dx = cur_x - lx;
            let dy = cur_y - ly;
            if dx * dx + dy * dy > 1e-8 {
                buf.push(cur_x);
                buf.push(cur_y);
            }
        }
    }
}

#[inline]
fn dist(ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    ((bx - ax).powi(2) + (by - ay).powi(2)).sqrt()
}

/// How far along segment `a → b` the segment `p → q` crosses it. Parallel
/// segments that touch (the collinear cases `segments_intersect` accepts)
/// take the point of `a → b` nearest `p`.
fn crossing_along(a: (f32, f32), b: (f32, f32), p: (f32, f32), q: (f32, f32)) -> f32 {
    let (abx, aby) = (b.0 - a.0, b.1 - a.1);
    let len = (abx * abx + aby * aby).sqrt();
    if len < 1e-6 {
        return 0.0;
    }
    let (pqx, pqy) = (q.0 - p.0, q.1 - p.1);
    let denom = abx * pqy - aby * pqx;
    let t = if denom.abs() > 1e-9 {
        ((p.0 - a.0) * pqy - (p.1 - a.1) * pqx) / denom
    } else {
        ((p.0 - a.0) * abx + (p.1 - a.1) * aby) / (len * len)
    };
    t.clamp(0.0, 1.0) * len
}

/// Test if two line segments (a-b) and (c-d) intersect (proper intersection).
// Scalar coordinates on purpose: every caller has the components loose, and
// this runs per trail segment in the collision pass.
#[allow(clippy::too_many_arguments)]
fn segments_intersect(
    ax: f32, ay: f32, bx: f32, by: f32,
    cx: f32, cy: f32, dx: f32, dy: f32,
) -> bool {
    let d1 = cross(cx, cy, dx, dy, ax, ay);
    let d2 = cross(cx, cy, dx, dy, bx, by);
    let d3 = cross(ax, ay, bx, by, cx, cy);
    let d4 = cross(ax, ay, bx, by, dx, dy);

    if ((d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0))
        && ((d3 > 0.0 && d4 < 0.0) || (d3 < 0.0 && d4 > 0.0))
    {
        return true;
    }

    // Collinear cases — check if endpoints lie on the other segment
    if d1 == 0.0 && on_segment(cx, cy, dx, dy, ax, ay) { return true; }
    if d2 == 0.0 && on_segment(cx, cy, dx, dy, bx, by) { return true; }
    if d3 == 0.0 && on_segment(ax, ay, bx, by, cx, cy) { return true; }
    if d4 == 0.0 && on_segment(ax, ay, bx, by, dx, dy) { return true; }

    false
}

#[inline]
fn cross(ox: f32, oy: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    (ax - ox) * (by - oy) - (ay - oy) * (bx - ox)
}

#[inline]
fn on_segment(px: f32, py: f32, qx: f32, qy: f32, rx: f32, ry: f32) -> bool {
    rx >= px.min(qx) && rx <= px.max(qx) && ry >= py.min(qy) && ry <= py.max(qy)
}

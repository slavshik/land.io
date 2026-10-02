//! The playing field: a simple polygon whose edge is a wall.
//!
//! Nothing dies at the edge. A move that would leave the field is projected
//! back onto it, which removes the part of the step that points into the wall
//! and keeps the part along it, so a player holding into the edge slides along
//! it. See docs/adr/0047.
//!
//! A convex field projects onto each edge's half-plane, exact for a convex
//! polygon. A concave one (a country) works from the nearest edge instead:
//! signed distance to it, and projection back off it. Either way a trail loop
//! inside the field cannot enclose ground outside it, since a simple polygon
//! has no holes, so zones need no clipping.

use crate::geometry;

/// How far inside the edge a player's centre stays: its body radius, so the
/// cube touches the wall rather than overhanging it.
pub const EDGE_MARGIN: f32 = crate::components::PLAYER_RADIUS;

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct Field {
    /// Counter-clockwise (positive shoelace) outline.
    pub points: Vec<[f32; 2]>,
    pub area: f32,
    /// Per edge `i` (from `points[i]` to `points[i + 1]`): inward unit normal
    /// `n` and offset `c`, so a point `p` is inside that edge when
    /// `n · p >= c`.
    #[serde(skip)]
    planes: Vec<([f32; 2], f32)>,
    /// Concave fields only: the point deepest inside and its depth, standing
    /// in for the centroid (which a concave shape can leave outside).
    #[serde(skip)]
    concave: Option<([f32; 2], f32)>,
}

impl Field {
    /// A field from a convex outline, or `None` if it has fewer than three
    /// corners or is not convex.
    pub fn convex(points: Vec<[f32; 2]>) -> Option<Self> {
        let n = points.len();
        if n < 3 || points.iter().flatten().any(|v| !v.is_finite()) {
            return None;
        }
        let mut sign = 0.0f32;
        for i in 0..n {
            let (a, b, c) = (points[i], points[(i + 1) % n], points[(i + 2) % n]);
            if (b[0] - a[0]).hypot(b[1] - a[1]) < 1e-6 {
                return None;
            }
            let cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
            if cross.abs() < 1e-6 {
                continue;
            }
            if sign == 0.0 {
                sign = cross.signum();
            } else if cross.signum() != sign {
                return None;
            }
        }
        // Local turn direction alone also accepts self-intersecting stars.
        // Every vertex must lie on the inside of every edge. This runs only
        // when a level is loaded, never in the simulation hot path.
        for i in 0..n {
            let (a, b) = (points[i], points[(i + 1) % n]);
            if points.iter().any(|p| {
                sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < -1e-6
            }) {
                return None;
            }
        }
        (sign != 0.0).then(|| Self::new(points))
    }

    /// A field from any convex outline, in either winding.
    pub fn new(mut points: Vec<[f32; 2]>) -> Self {
        if signed_area(&points) < 0.0 {
            points.reverse();
        }
        let area = geometry::polygon_area(&points);
        let mut field = Self { points, area, planes: Vec::new(), concave: None };
        field.rebuild_planes();
        field
    }

    /// A field from any simple outline: convex fields keep the half-plane
    /// code, concave ones the nearest-edge code. `None` for fewer than three
    /// corners, a zero-length edge, edges that cross, or no area.
    pub fn simple(points: Vec<[f32; 2]>) -> Option<Self> {
        if let Some(field) = Self::convex(points.clone()) {
            return Some(field);
        }
        let n = points.len();
        if n < 3 || points.iter().flatten().any(|v| !v.is_finite()) || signed_area(&points).abs() < 1e-6 {
            return None;
        }
        for i in 0..n {
            let (a, b) = (points[i], points[(i + 1) % n]);
            if (b[0] - a[0]).hypot(b[1] - a[1]) < 1e-6 {
                return None;
            }
            // Edges that share no corner must not touch. Load time only.
            for j in i + 2..n {
                if i == 0 && j == n - 1 {
                    continue;
                }
                if geometry::segments_intersect(a, b, points[j], points[(j + 1) % n]) {
                    return None;
                }
            }
        }
        let mut field = Self::new(points);
        field.concave = Some(field.deepest_point());
        Some(field)
    }

    /// Is this field concave, using the nearest-edge code?
    pub fn is_concave(&self) -> bool {
        self.concave.is_some()
    }

    /// Does the straight path from `a` to `b` stay at least `margin` inside?
    /// In a convex field both ends being inside is enough; a concave one also
    /// checks along the way, about every unit, so a path across a bay fails.
    pub fn path_inside(&self, a: [f32; 2], b: [f32; 2], margin: f32) -> bool {
        if !self.contains(a[0], a[1], margin) || !self.contains(b[0], b[1], margin) {
            return false;
        }
        if self.concave.is_none() {
            return true;
        }
        let steps = ((b[0] - a[0]).hypot(b[1] - a[1]).ceil() as usize).clamp(1, 64);
        (1..steps).all(|k| {
            let t = k as f32 / steps as f32;
            self.contains(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, margin)
        })
    }

    /// The whole square world, `[-half, half]²` — the default.
    pub fn square(half: f32) -> Self {
        Self::new(vec![[-half, -half], [half, -half], [half, half], [-half, half]])
    }

    /// A circle of radius `r`, as a regular `n`-gon inscribed in it.
    pub fn circle(r: f32, n: usize) -> Self {
        let n = n.max(8);
        let points = (0..n)
            .map(|i| {
                let a = i as f32 / n as f32 * std::f32::consts::TAU;
                [r * a.cos(), r * a.sin()]
            })
            .collect();
        Self::new(points)
    }

    /// Restore the derived edge data after deserialising.
    pub fn rebuild_planes(&mut self) {
        let n = self.points.len();
        self.planes.clear();
        for i in 0..n {
            let a = self.points[i];
            let b = self.points[(i + 1) % n];
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let len = (dx * dx + dy * dy).sqrt();
            if len < 1e-6 {
                continue;
            }
            // Left of a CCW edge is inside.
            let nrm = [-dy / len, dx / len];
            self.planes.push((nrm, nrm[0] * a[0] + nrm[1] * a[1]));
        }
    }

    /// Signed distance to the edge: positive inside, negative outside.
    pub fn depth(&self, x: f32, y: f32) -> f32 {
        if self.concave.is_some() {
            let (d, _, _) = self.nearest_edge(x, y);
            return if geometry::point_in_polygon(x, y, &self.points) { d } else { -d };
        }
        self.planes
            .iter()
            .map(|(n, c)| n[0] * x + n[1] * y - c)
            .fold(f32::INFINITY, f32::min)
    }

    /// Is `(x, y)` at least `margin` inside the edge?
    pub fn contains(&self, x: f32, y: f32, margin: f32) -> bool {
        self.depth(x, y) >= margin
    }

    /// The nearest point to `(x, y)` that is at least `margin` inside the
    /// edge; `(x, y)` itself when it already is.
    ///
    /// Projects onto each violated edge in turn. Against one wall that is the
    /// slide; in a corner the second pass lands on the corner itself. Three
    /// passes settle any corner of a convex polygon to well under a millimetre.
    pub fn clamp(&self, mut x: f32, mut y: f32, margin: f32) -> (f32, f32) {
        if self.concave.is_some() {
            return self.clamp_concave(x, y, margin);
        }
        for _ in 0..3 {
            let mut moved = false;
            for (n, c) in &self.planes {
                let d = n[0] * x + n[1] * y - c - margin;
                if d < 0.0 {
                    x -= n[0] * d;
                    y -= n[1] * d;
                    moved = true;
                }
            }
            if !moved {
                break;
            }
        }
        (x, y)
    }

    /// Inward normals of every edge closer than `margin`, summed: which way
    /// is "away from the wall" here, corners included. `None` when no edge is
    /// that close.
    pub fn away_from_edge(&self, x: f32, y: f32, margin: f32) -> Option<[f32; 2]> {
        if self.concave.is_some() {
            return self.away_from_edge_concave(x, y, margin);
        }
        let mut sum = [0.0f32, 0.0f32];
        let mut any = false;
        for (n, c) in &self.planes {
            if n[0] * x + n[1] * y - c < margin {
                sum[0] += n[0];
                sum[1] += n[1];
                any = true;
            }
        }
        any.then_some(sum)
    }

    /// Distance from the centroid to the nearest edge: how far a bot can get
    /// from a wall, for sizing its margin.
    pub fn inradius(&self) -> f32 {
        if let Some((_, depth)) = self.concave {
            return depth;
        }
        let c = self.centroid();
        self.depth(c[0], c[1]).max(0.0)
    }

    /// The vertex average for a convex field; for a concave one, the point
    /// deepest inside it.
    pub fn centroid(&self) -> [f32; 2] {
        if let Some((pole, _)) = self.concave {
            return pole;
        }
        let n = self.points.len().max(1) as f32;
        let (sx, sy) = self
            .points
            .iter()
            .fold((0.0, 0.0), |(sx, sy), p| (sx + p[0], sy + p[1]));
        [sx / n, sy / n]
    }
}

impl Field {
    /// The edge nearest `(x, y)`: its distance, the nearest point on it, and
    /// the edge's index.
    fn nearest_edge(&self, x: f32, y: f32) -> (f32, [f32; 2], usize) {
        let n = self.points.len();
        let mut best = (f32::INFINITY, [x, y], 0);
        for i in 0..n {
            let (a, b) = (self.points[i], self.points[(i + 1) % n]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let len2 = dx * dx + dy * dy;
            let t = if len2 > 0.0 { (((x - a[0]) * dx + (y - a[1]) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
            let q = [a[0] + dx * t, a[1] + dy * t];
            let d = (x - q[0]).hypot(y - q[1]);
            if d < best.0 {
                best = (d, q, i);
            }
        }
        best
    }

    /// Edge `i`'s inward unit normal (left of a counter-clockwise edge).
    fn inward_normal(&self, i: usize) -> [f32; 2] {
        let n = self.points.len();
        let (a, b) = (self.points[i], self.points[(i + 1) % n]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let len = dx.hypot(dy).max(1e-9);
        [-dy / len, dx / len]
    }

    /// Off the nearest edge to `margin` inside it, repeated so that a corner
    /// or a narrow bay settles: each pass moves the point straight away from
    /// whichever edge is now nearest.
    fn clamp_concave(&self, mut x: f32, mut y: f32, margin: f32) -> (f32, f32) {
        for _ in 0..4 {
            let (d, q, i) = self.nearest_edge(x, y);
            let inside = geometry::point_in_polygon(x, y, &self.points);
            if inside && d >= margin {
                break;
            }
            let dir = if d < 1e-6 {
                self.inward_normal(i)
            } else if inside {
                [(x - q[0]) / d, (y - q[1]) / d]
            } else {
                [(q[0] - x) / d, (q[1] - y) / d]
            };
            x = q[0] + dir[0] * margin;
            y = q[1] + dir[1] * margin;
        }
        (x, y)
    }

    /// Away from every edge closer than `margin`, each weighted alike, like
    /// the convex sum of inward normals.
    fn away_from_edge_concave(&self, x: f32, y: f32, margin: f32) -> Option<[f32; 2]> {
        let n = self.points.len();
        let mut sum = [0.0f32, 0.0f32];
        let mut any = false;
        for i in 0..n {
            let (a, b) = (self.points[i], self.points[(i + 1) % n]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let len2 = dx * dx + dy * dy;
            let t = if len2 > 0.0 { (((x - a[0]) * dx + (y - a[1]) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
            let q = [a[0] + dx * t, a[1] + dy * t];
            let d = (x - q[0]).hypot(y - q[1]);
            if d < margin {
                let dir = if d < 1e-6 { self.inward_normal(i) } else { [(x - q[0]) / d, (y - q[1]) / d] };
                sum[0] += dir[0];
                sum[1] += dir[1];
                any = true;
            }
        }
        any.then_some(sum)
    }

    /// The deepest point inside: a coarse grid over the bounds, then finer
    /// grids round the best so far. Load time only.
    fn deepest_point(&self) -> ([f32; 2], f32) {
        let (mut x0, mut y0, mut x1, mut y1) = (f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY);
        for p in &self.points {
            x0 = x0.min(p[0]);
            y0 = y0.min(p[1]);
            x1 = x1.max(p[0]);
            y1 = y1.max(p[1]);
        }
        let mut best = (self.points[0], f32::NEG_INFINITY);
        let (mut cx, mut cy, mut w, mut h) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0, x1 - x0, y1 - y0);
        for _ in 0..4 {
            const STEPS: usize = 32;
            for i in 0..=STEPS {
                for j in 0..=STEPS {
                    let x = cx - w / 2.0 + w * i as f32 / STEPS as f32;
                    let y = cy - h / 2.0 + h * j as f32 / STEPS as f32;
                    if !geometry::point_in_polygon(x, y, &self.points) {
                        continue;
                    }
                    let (d, _, _) = self.nearest_edge(x, y);
                    if d > best.1 {
                        best = ([x, y], d);
                    }
                }
            }
            (cx, cy) = (best.0[0], best.0[1]);
            w /= 4.0;
            h /= 4.0;
        }
        (best.0, best.1.max(0.0))
    }
}

fn signed_area(poly: &[[f32; 2]]) -> f32 {
    let mut det = 0.0f32;
    let mut prev = match poly.last() {
        Some(&p) => p,
        None => return 0.0,
    };
    for &next in poly {
        det += prev[0] * next[1] - prev[1] * next[0];
        prev = next;
    }
    det * 0.5
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_square_has_the_worlds_area_and_either_winding_works() {
        let f = Field::square(10.0);
        assert!((f.area - 400.0).abs() < 1e-3);
        let cw = Field::new(vec![[-10.0, -10.0], [-10.0, 10.0], [10.0, 10.0], [10.0, -10.0]]);
        assert!(cw.contains(0.0, 0.0, 9.9));
        assert!(!cw.contains(10.5, 0.0, 0.0));
    }

    #[test]
    fn clamping_against_one_wall_keeps_the_motion_along_it() {
        let f = Field::square(10.0);
        // Heading up-right into the right wall from just inside it.
        let (x, y) = f.clamp(10.7, 3.0, EDGE_MARGIN);
        assert!((x - 9.5).abs() < 1e-5, "pushed back to the margin, got {x}");
        assert_eq!(y, 3.0, "the along-wall part of the move survives");
    }

    #[test]
    fn a_corner_clamps_onto_the_corner() {
        let f = Field::square(10.0);
        let (x, y) = f.clamp(12.0, 11.0, EDGE_MARGIN);
        assert!((x - 9.5).abs() < 1e-4 && (y - 9.5).abs() < 1e-4, "got ({x}, {y})");
    }

    #[test]
    fn a_concave_or_degenerate_outline_is_refused() {
        let notch = vec![[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [5.0, 3.0], [0.0, 10.0]];
        assert!(Field::convex(notch).is_none());
        assert!(Field::convex(vec![[0.0, 0.0], [1.0, 1.0]]).is_none());
        assert!(Field::convex(vec![[0.0, 0.0], [1.0, 1.0], [2.0, 2.0]]).is_none());
        assert!(Field::convex(vec![[0.0, 0.0], [10.0, 0.0], [0.0, 10.0]]).is_some());
    }

    #[test]
    fn a_point_inside_is_left_alone() {
        let f = Field::circle(20.0, 64);
        assert_eq!(f.clamp(3.0, -4.0, EDGE_MARGIN), (3.0, -4.0));
    }

    #[test]
    fn malformed_level_outlines_are_refused() {
        assert!(Field::convex(vec![[0.0, 0.0], [f32::NAN, 0.0], [0.0, 10.0]]).is_none());
        assert!(Field::convex(vec![[0.0, 0.0], [10.0, 0.0], [10.0, 0.0], [0.0, 10.0]]).is_none());
        let ring = Field::circle(20.0, 10).points;
        let star = (0..10).map(|i| ring[(i * 3) % 10]).collect();
        assert!(Field::convex(star).is_none());
    }

    #[test]
    fn clamping_onto_a_circle_lands_inside_it() {
        let f = Field::circle(20.0, 64);
        for i in 0..32 {
            let a = i as f32 * 0.37;
            let (x, y) = f.clamp(30.0 * a.cos(), 30.0 * a.sin(), EDGE_MARGIN);
            assert!(f.depth(x, y) >= EDGE_MARGIN - 1e-3, "({x}, {y}) is {}", f.depth(x, y));
        }
    }

    #[test]
    fn away_from_a_corner_points_diagonally_inward() {
        let f = Field::square(10.0);
        let v = f.away_from_edge(9.0, 9.0, 2.0).expect("near two walls");
        assert!(v[0] < 0.0 && v[1] < 0.0);
        assert!(f.away_from_edge(0.0, 0.0, 2.0).is_none());
    }

    fn l_shape() -> Field {
        Field::simple(vec![[-20.0, -20.0], [20.0, -20.0], [20.0, -5.0], [-5.0, -5.0], [-5.0, 20.0], [-20.0, 20.0]])
            .expect("an L is simple")
    }

    /// A U open to the north: two arms either side of a bay.
    fn u_shape() -> Field {
        Field::simple(vec![
            [-20.0, -20.0],
            [20.0, -20.0],
            [20.0, 20.0],
            [8.0, 20.0],
            [8.0, -5.0],
            [-8.0, -5.0],
            [-8.0, 20.0],
            [-20.0, 20.0],
        ])
        .expect("a U is simple")
    }

    #[test]
    fn simple_takes_concave_outlines_and_refuses_crossing_ones() {
        assert!(l_shape().is_concave());
        assert!(!Field::simple(Field::square(10.0).points).unwrap().is_concave(), "convex stays convex");
        let bow_tie = vec![[0.0, 0.0], [10.0, 10.0], [10.0, 0.0], [0.0, 10.0]];
        assert!(Field::simple(bow_tie).is_none());
    }

    #[test]
    fn concave_depth_is_the_signed_distance_to_the_nearest_edge() {
        let f = l_shape();
        // In the elbow, 8 from the outer walls; the inner ones end short of it.
        assert!((f.depth(-12.0, -12.0) - 8.0).abs() < 1e-4, "{}", f.depth(-12.0, -12.0));
        assert!(f.depth(10.0, 10.0) < 0.0, "the missing corner is outside");
        // Out in the notch, 3 from both of its walls.
        assert!((f.depth(-2.0, -2.0) + 3.0).abs() < 1e-3, "{}", f.depth(-2.0, -2.0));
    }

    #[test]
    fn concave_clamping_never_leaves_the_field() {
        for f in [l_shape(), u_shape()] {
            for i in 0..2000 {
                let a = i as f32 * 0.61;
                let r = (i % 37) as f32 * 0.8;
                let (x, y) = f.clamp(r * a.cos(), r * a.sin(), EDGE_MARGIN);
                assert!(f.depth(x, y) >= EDGE_MARGIN - 1e-3, "({x}, {y}) is {} deep", f.depth(x, y));
            }
        }
    }

    #[test]
    fn concave_clamping_slides_along_a_wall() {
        let f = u_shape();
        // Pushing west into the bay's east wall (x = 8) from inside the
        // east arm keeps the northward position.
        let (x, y) = f.clamp(7.9, 10.0, EDGE_MARGIN);
        assert!((x - 8.5).abs() < 1e-4 && (y - 10.0).abs() < 1e-4, "got ({x}, {y})");
    }

    #[test]
    fn a_path_across_a_bay_is_not_inside() {
        let f = u_shape();
        assert!(!f.path_inside([-14.0, 10.0], [14.0, 10.0], 1.0), "across the bay");
        assert!(f.path_inside([-14.0, -12.0], [14.0, -12.0], 1.0), "along the base");
    }

    #[test]
    fn a_concave_field_is_centred_on_its_deepest_point() {
        let f = u_shape();
        let c = f.centroid();
        assert!(f.depth(c[0], c[1]) > 5.0, "{c:?}");
        assert!((f.inradius() - f.depth(c[0], c[1])).abs() < 1e-4);
    }
}

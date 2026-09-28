//! The playing field: a convex polygon whose edge is a wall.
//!
//! Nothing dies at the edge. A move that would leave the field is projected
//! back onto it, which removes the part of the step that points into the wall
//! and keeps the part along it, so a player holding into the edge slides along
//! it. See docs/adr/0047.
//!
//! Convex only. Projection onto each edge's half-plane is exact for a convex
//! polygon and wrong for a concave one, and a trail loop inside a convex field
//! can never enclose ground outside it, so zones need no clipping either.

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
        let mut field = Self { points, area, planes: Vec::new() };
        field.rebuild_planes();
        field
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
        let c = self.centroid();
        self.depth(c[0], c[1]).max(0.0)
    }

    pub fn centroid(&self) -> [f32; 2] {
        let n = self.points.len().max(1) as f32;
        let (sx, sy) = self
            .points
            .iter()
            .fold((0.0, 0.0), |(sx, sy), p| (sx + p[0], sy + p[1]));
        [sx / n, sy / n]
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
}

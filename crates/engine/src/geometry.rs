//! Core 2D geometry utilities for polygon operations.

#[cfg(test)]
mod tests;

const EPS: f32 = 1e-6;

/// Padding for the box test that skips polygon edges a query segment cannot
/// reach. `line_intersection` accepts a hit up to `EPS` of a segment's length
/// past either end — under 1e-3 units on any segment the field can hold — so
/// an edge whose box is further than this from the segment's box can never
/// produce one. Skipping it saves the division-heavy test on almost every
/// edge. See docs/adr/0079.
const BOX_MARGIN: f32 = 1e-2;

/// Can segment `a → b` come within `BOX_MARGIN` of the box `bb`
/// (`[min_x, min_y, max_x, max_y]`)?
#[inline]
fn edge_box_near(bb: &[f32; 4], a: [f32; 2], b: [f32; 2]) -> bool {
    a[0].max(b[0]) >= bb[0] - BOX_MARGIN
        && a[0].min(b[0]) <= bb[2] + BOX_MARGIN
        && a[1].max(b[1]) >= bb[1] - BOX_MARGIN
        && a[1].min(b[1]) <= bb[3] + BOX_MARGIN
}

/// Segment-segment intersection returning t along the first segment (AB).
/// Returns None if segments don't intersect (both t and u must be in (EPS, 1-EPS)).
// Scalar coordinates on purpose: this runs per polygon edge in the hit scan,
// and the caller has the components loose already.
#[allow(clippy::too_many_arguments)]
pub fn seg_seg_t(ax: f32, ay: f32, bx: f32, by: f32, cx: f32, cy: f32, dx: f32, dy: f32) -> Option<f32> {
    let abx = bx - ax;
    let aby = by - ay;
    let cdx = dx - cx;
    let cdy = dy - cy;
    let denom = abx * cdy - aby * cdx;
    if denom.abs() < EPS { return None; }
    let t = ((cx - ax) * cdy - (cy - ay) * cdx) / denom;
    let u = ((cx - ax) * aby - (cy - ay) * abx) / denom;
    if t > EPS && t < 1.0 - EPS && u > EPS && u < 1.0 - EPS {
        Some(t)
    } else {
        None
    }
}


/// Hit result: (t along trail segment, edge index in polygon)
pub type PolyHit = (f32, usize);

/// Find all intersections of segment AB with polygon edges.
/// Returns (t, edge_index) sorted by t.
pub fn segment_polygon_hits(ax: f32, ay: f32, bx: f32, by: f32, polygon: &[[f32; 2]]) -> Vec<PolyHit> {
    let n = polygon.len();
    if n < 3 { return Vec::new(); }
    let mut hits = Vec::new();
    let query = [ax.min(bx), ay.min(by), ax.max(bx), ay.max(by)];
    for i in 0..n {
        let j = (i + 1) % n;
        // `seg_seg_t` only accepts a crossing strictly inside both segments,
        // so an edge whose box misses the segment's cannot have one.
        if !edge_box_near(&query, polygon[i], polygon[j]) {
            continue;
        }
        if let Some(t) = seg_seg_t(ax, ay, bx, by, polygon[i][0], polygon[i][1], polygon[j][0], polygon[j][1]) {
            hits.push((t, i));
        }
    }
    hits.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
    hits
}

/// Point-in-polygon test using ray casting algorithm.
pub fn point_in_polygon(px: f32, py: f32, poly: &[[f32; 2]]) -> bool {
    if poly.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut prev = poly[poly.len() - 1];
    for &next in poly {
        if (next[1] > py) != (prev[1] > py)
            && (px - next[0]) < (py - next[1]) * (prev[0] - next[0]) / (prev[1] - next[1])
        {
            inside = !inside;
        }
        prev = next;
    }
    inside
}

/// A polygon's edges binned into horizontal bands, for testing many points
/// against it: a point walks only the edges spanning its band instead of all
/// of them. Same crossing rule and arithmetic as `point_in_polygon`, edge by
/// edge, so the same answers; it only skips edges that cannot cross.
pub struct BandedPolygon<'a> {
    poly: &'a [[f32; 2]],
    y0: f32,
    band: f32,
    /// Per band, the edges (by index of their end point) that touch it.
    bands: Vec<Vec<u32>>,
}

impl<'a> BandedPolygon<'a> {
    pub fn new(poly: &'a [[f32; 2]], band: f32) -> Self {
        let (y0, y1) = poly.iter().fold((f32::MAX, f32::MIN), |(lo, hi), p| (lo.min(p[1]), hi.max(p[1])));
        let mut me = Self { poly, y0, band, bands: Vec::new() };
        if poly.len() < 3 {
            return me;
        }
        me.bands = vec![Vec::new(); me.band_of(y1) + 1];
        let mut prev = poly[poly.len() - 1];
        for (i, &next) in poly.iter().enumerate() {
            let (lo, hi) = (me.band_of(prev[1].min(next[1])), me.band_of(prev[1].max(next[1])));
            for b in &mut me.bands[lo..=hi] {
                b.push(i as u32);
            }
            prev = next;
        }
        me
    }

    fn band_of(&self, y: f32) -> usize {
        ((y - self.y0) / self.band).floor().max(0.0) as usize
    }

    /// `point_in_polygon(px, py, poly)`.
    pub fn contains(&self, px: f32, py: f32) -> bool {
        // Above or below every edge: none can cross, as `point_in_polygon`
        // would find walking them all.
        if py < self.y0 {
            return false;
        }
        let Some(edges) = self.bands.get(self.band_of(py)) else {
            return false;
        };
        let n = self.poly.len();
        let mut inside = false;
        for &i in edges {
            let next = self.poly[i as usize];
            let prev = self.poly[(i as usize + n - 1) % n];
            if (next[1] > py) != (prev[1] > py)
                && (px - next[0]) < (py - next[1]) * (prev[0] - next[0]) / (prev[1] - next[1])
            {
                inside = !inside;
            }
        }
        inside
    }
}

/// Orientation of triplet (q, r, p): 0=collinear, 1=CW, 2=CCW
fn orientation(q: [f32; 2], r: [f32; 2], p: [f32; 2]) -> i32 {
    let val = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
    if val > EPS {
        1
    } else if val < -EPS {
        2
    } else {
        0
    }
}

/// Check if point p lies on segment qr (assuming collinear).
///
/// Callers only reach this once `orientation` has reported collinearity, so it
/// is a pure bounding-box containment test — identical to `on_segment_loose`,
/// which it delegates to. It must compare each axis against that axis's own
/// min/max: an earlier version required x and y to be ordered the same way,
/// which silently failed for every negative-slope segment.
fn on_segment(q: [f32; 2], r: [f32; 2], p: [f32; 2]) -> bool {
    on_segment_loose(q, r, p)
}

/// Test if two segments (p1-q1) and (p2-q2) intersect.
pub fn segments_intersect(p1: [f32; 2], q1: [f32; 2], p2: [f32; 2], q2: [f32; 2]) -> bool {
    let o1 = orientation(p1, q1, p2);
    let o2 = orientation(p1, q1, q2);
    let o3 = orientation(p2, q2, p1);
    let o4 = orientation(p2, q2, q1);

    if o1 != o2 && o3 != o4 {
        return true;
    }
    if o1 == 0 && on_segment(p1, q1, p2) {
        return true;
    }
    if o2 == 0 && on_segment(p1, q1, q2) {
        return true;
    }
    if o3 == 0 && on_segment(p2, q2, p1) {
        return true;
    }
    if o4 == 0 && on_segment(p2, q2, q1) {
        return true;
    }
    false
}

/// Find intersection point of two line segments. Returns None if no intersection.
pub fn line_intersection(
    p1: [f32; 2],
    q1: [f32; 2],
    p2: [f32; 2],
    q2: [f32; 2],
) -> Option<[f32; 2]> {
    let x1 = p1[0];
    let y1 = p1[1];
    let x2 = q1[0];
    let y2 = q1[1];
    let x3 = p2[0];
    let y3 = p2[1];
    let x4 = q2[0];
    let y4 = q2[1];

    let dx1 = x2 - x1;
    let dy1 = y2 - y1;
    let dx2 = x4 - x3;
    let dy2 = y4 - y3;

    let denom = dx1 * dy2 - dy1 * dx2;

    if denom.abs() < EPS {
        // Parallel. Only a *collinear* pair can actually meet: `on_segment` is
        // a bounding-box containment test, and the boxes of two parallel but
        // offset segments overlap happily without the segments ever touching.
        // Establish collinearity from both directions first — checking only one
        // is not enough, because a zero-length segment is trivially collinear
        // with everything.
        if orientation(p1, q1, p2) != 0 || orientation(p2, q2, p1) != 0 {
            return None;
        }
        // Collinear — find an overlapping endpoint if any.
        if on_segment(p2, q2, p1) {
            return Some(p1);
        }
        if on_segment(p2, q2, q1) {
            return Some(q1);
        }
        if on_segment(p1, q1, p2) {
            return Some(p2);
        }
        if on_segment(p1, q1, q2) {
            return Some(q2);
        }
        return None;
    }

    let t = ((x3 - x1) * dy2 - (y3 - y1) * dx2) / denom;
    // Reject intersections outside segment p1-q1
    if !(-EPS..=1.0 + EPS).contains(&t) {
        return None;
    }

    let u = ((x3 - x1) * dy1 - (y3 - y1) * dx1) / denom;
    // Reject intersections outside segment p2-q2
    if !(-EPS..=1.0 + EPS).contains(&u) {
        return None;
    }

    let x = x1 + t * dx1;
    let y = y1 + t * dy1;
    Some([x, y])
}

/// Find the polygon edge index where a point lies on the boundary.
/// Returns the index i such that the point is on edge poly[i]..poly[(i+1)%n].
/// Returns None if point is not on any edge.
pub fn find_point_on_polygon_edge(p: [f32; 2], poly: &[[f32; 2]]) -> Option<usize> {
    if poly.len() < 3 {
        return None;
    }
    for i in 0..poly.len() {
        let next = (i + 1) % poly.len();
        let o = orientation(poly[i], poly[next], p);
        if o == 0 && on_segment_loose(poly[i], poly[next], p) {
            return Some(i);
        }
    }
    None
}

/// Looser on_segment check (works in both winding directions).
fn on_segment_loose(a: [f32; 2], b: [f32; 2], p: [f32; 2]) -> bool {
    let min_x = a[0].min(b[0]) - EPS;
    let max_x = a[0].max(b[0]) + EPS;
    let min_y = a[1].min(b[1]) - EPS;
    let max_y = a[1].max(b[1]) + EPS;
    p[0] >= min_x && p[0] <= max_x && p[1] >= min_y && p[1] <= max_y
}

/// Find the closest polygon edge to a point and project onto it.
/// Returns (edge_index, projected_point).
pub fn closest_edge_projection(p: [f32; 2], poly: &[[f32; 2]]) -> (usize, [f32; 2]) {
    let mut best_idx = 0;
    let mut best_dist = f32::MAX;
    let mut best_proj = poly[0];

    for i in 0..poly.len() {
        let a = poly[i];
        let b = poly[(i + 1) % poly.len()];
        let proj = project_point_on_segment(p, a, b);
        let dx = proj[0] - p[0];
        let dy = proj[1] - p[1];
        let dist = dx * dx + dy * dy;
        if dist < best_dist {
            best_dist = dist;
            best_idx = i;
            best_proj = proj;
        }
    }
    (best_idx, best_proj)
}

fn project_point_on_segment(p: [f32; 2], a: [f32; 2], b: [f32; 2]) -> [f32; 2] {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let len_sq = dx * dx + dy * dy;
    if len_sq < EPS * EPS {
        return a;
    }
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len_sq;
    let t = t.clamp(0.0, 1.0);
    [a[0] + t * dx, a[1] + t * dy]
}

/// Generate a circle polygon with `steps` vertices and given `radius`.
pub fn circle_path(steps: usize, radius: f32) -> Vec<[f32; 2]> {
    let mut points = Vec::with_capacity(steps);
    let step = std::f32::consts::TAU / steps as f32;
    for i in 0..steps {
        let angle = i as f32 * step;
        points.push([radius * angle.cos(), radius * angle.sin()]);
    }
    points
}


/// Shoelace formula for polygon area.
pub fn polygon_area(poly: &[[f32; 2]]) -> f32 {
    if poly.len() < 3 {
        return 0.0;
    }
    let mut det = 0.0_f32;
    let mut prev = poly[poly.len() - 1];
    for &next in poly {
        det += prev[0] * next[1] - prev[1] * next[0];
        prev = next;
    }
    det.abs() * 0.5
}

/// Check if two collinear vectors are aligned (same direction).
fn is_aligned(p1: [f32; 2], q1: [f32; 2], p2: [f32; 2], q2: [f32; 2]) -> bool {
    let dx1 = q1[0] - p1[0];
    let dy1 = q1[1] - p1[1];
    let dx2 = q2[0] - p2[0];
    let dy2 = q2[1] - p2[1];

    if dx1.abs() < EPS && dx2.abs() < EPS {
        return (dy1 > 0.0) == (dy2 > 0.0);
    }
    (dx1 > 0.0) == (dx2 > 0.0) && (dy1 > 0.0) == (dy2 > 0.0)
}

/// Build a new polygon from polygon boundary segment + trail.
/// Like legacy getPoly: walks polygon from `start+1` to `end` and appends to trail.
fn get_poly(
    start: usize,
    end: usize,
    trail: &[[f32; 2]],
    polygon: &[[f32; 2]],
    iter: usize,
) -> Vec<[f32; 2]> {
    let n = polygon.len();
    let mut result: Vec<[f32; 2]> = trail.to_vec();

    if start > end || (start == end && iter == 0) {
        // Wrap around: start+1..n then 0..end+1
        result.extend_from_slice(&polygon[start + 1..n]);
        result.extend_from_slice(&polygon[..=end]);
    } else {
        // Direct: start+1..end+1
        result.extend_from_slice(&polygon[start + 1..=end]);
    }
    result
}

/// A capture, split into what the zone becomes and what was actually won.
pub struct TrailUnion {
    /// The zone after the capture: the old polygon with the new ground in it.
    pub zone: Vec<[f32; 2]>,
    /// Only the ground the trail took, as its own closed polygon: the trail
    /// plus the stretch of old boundary it cut across. Unioning this with the
    /// old polygon gives `zone` back.
    pub piece: Vec<[f32; 2]>,
}

/// Union a zone polygon with a trail that starts and ends on the polygon boundary.
/// `head` is the player position — used to pick which side of the polygon to keep.
///
/// Ported from legacy Geometry.unionPolygonAndTrail.
///
/// The engine calls `union_polygon_and_trail_parts`, which also returns the
/// captured piece; this zone-only form is what the geometry tests are written
/// against.
#[cfg(test)]
pub fn union_polygon_and_trail(
    polygon: &[[f32; 2]],
    trail: &[[f32; 2]],
    head: [f32; 2],
) -> Option<Vec<[f32; 2]>> {
    union_polygon_and_trail_parts(polygon, trail, head).map(|u| u.zone)
}

/// As `union_polygon_and_trail`, but also hands back the ground just won.
///
/// The two come out of the same computation. Leaving and re-entering cuts the
/// old boundary into two arcs, and the trail closes each of them into its own
/// loop: one loop is the zone as it now stands, the other is exactly the new
/// ground, because the arc they share cancels when the two are unioned. The
/// existing code already built both loops to find out which one holds the
/// player — this just keeps the loser instead of dropping it.
pub fn union_polygon_and_trail_parts(
    polygon: &[[f32; 2]],
    trail: &[[f32; 2]],
    head: [f32; 2],
) -> Option<TrailUnion> {
    if polygon.len() < 3 || trail.len() < 2 {
        return None;
    }

    let trail_start = trail[0];
    let trail_end = trail[trail.len() - 1];

    // Find where trail exits and enters the polygon
    let mut out_index = find_point_on_polygon_edge(trail_start, polygon)
        .or_else(|| Some(closest_edge_projection(trail_start, polygon).0))?;
    let mut in_index = find_point_on_polygon_edge(trail_end, polygon)
        .or_else(|| Some(closest_edge_projection(trail_end, polygon).0))?;

    let mut trail_fwd: Vec<[f32; 2]> = trail.to_vec();

    // If same edge, check alignment to decide direction
    if in_index == out_index {
        let p1 = polygon[in_index];
        let p2 = polygon[(out_index + 1) % polygon.len()];
        if !is_aligned(p1, p2, trail_start, trail_end) {
            // Reverse trail and swap indices
            trail_fwd.reverse();
            std::mem::swap(&mut in_index, &mut out_index);
        }
    }

    // Both orientations, in the order the head used to be tested in.
    let first = get_poly(in_index, out_index, &trail_fwd, polygon, 0);
    trail_fwd.reverse();
    std::mem::swap(&mut in_index, &mut out_index);
    let second = get_poly(in_index, out_index, &trail_fwd, polygon, 1);

    // The player is standing in its own territory, so the loop holding it is
    // the zone and the other one is the bite taken out of the outside.
    let (zone, piece) = if point_in_polygon(head[0], head[1], &first) {
        (first, second)
    } else if point_in_polygon(head[0], head[1], &second) {
        (second, first)
    } else {
        return None; // Failed — caller keeps old polygon
    };

    Some(TrailUnion {
        zone: dedup_polygon(zone),
        piece: dedup_polygon(piece),
    })
}

/// Find the first intersection of a directed line segment p→q with a polygon boundary.
/// Returns (intersection_point, edge_index) closest to p, or None if no intersection.
pub fn segment_polygon_intersection(
    p: [f32; 2],
    q: [f32; 2],
    polygon: &[[f32; 2]],
) -> Option<([f32; 2], usize)> {
    let n = polygon.len();
    if n < 3 {
        return None;
    }

    let mut best: Option<([f32; 2], usize, f32)> = None;
    let query = [p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])];

    for i in 0..n {
        let a = polygon[i];
        let b = polygon[(i + 1) % n];
        if !edge_box_near(&query, a, b) {
            continue;
        }
        if let Some(pt) = line_intersection(p, q, a, b) {
            let dx = pt[0] - p[0];
            let dy = pt[1] - p[1];
            let dist_sq = dx * dx + dy * dy;
            match &best {
                Some((_, _, best_dist)) if *best_dist <= dist_sq => {}
                _ => {
                    best = Some((pt, i, dist_sq));
                }
            }
        }
    }

    best.map(|(pt, idx, _)| (pt, idx))
}

/// Remove near-duplicate consecutive points from polygon.
fn dedup_polygon(poly: Vec<[f32; 2]>) -> Vec<[f32; 2]> {
    if poly.len() < 2 {
        return poly;
    }
    let mut result = Vec::with_capacity(poly.len());
    let mut prev = poly[poly.len() - 1];
    for &next in &poly {
        let dx = next[0] - prev[0];
        let dy = next[1] - prev[1];
        if dx * dx + dy * dy > 0.01 {
            result.push(next);
            prev = next;
        }
    }
    result
}

/// Cut another player's trail from this zone polygon.
/// Returns the remaining polygon that still contains `head`.
///
/// Ported from legacy Geometry.cutTrailFromPolygon.
pub fn cut_trail_from_polygon(
    polygon: &[[f32; 2]],
    trail: &[[f32; 2]],
    cut_polygon: &[[f32; 2]],
    head: [f32; 2],
) -> Option<Vec<[f32; 2]>> {
    if polygon.len() < 3 || trail.len() < 2 {
        return None;
    }

    // Find all intersection points of trail with polygon.
    let mut ptis = find_all_pti(trail, polygon);

    // Legacy parity: if trail start/end is inside victim polygon, synthesize
    // an intersection at the closest boundary edge.
    fn add_if_needed(index: usize, trail: &[[f32; 2]], polygon: &[[f32; 2]], ptis: &mut Vec<Pti>) {
        let point = trail[index];
        let check_idx = if index > 1 { index - 1 } else { index };
        if ptis.iter().any(|pti| pti.trail_index == check_idx) {
            return;
        }
        if point_in_polygon(point[0], point[1], polygon) {
            let (poly_index, projected) = closest_edge_projection(point, polygon);
            let pti = Pti {
                poly_index,
                trail_index: check_idx,
                intersection: projected,
            };
            if index == 0 {
                ptis.insert(0, pti);
            } else {
                ptis.push(pti);
            }
        }
    }

    add_if_needed(0, trail, polygon, &mut ptis);
    add_if_needed(trail.len() - 1, trail, polygon, &mut ptis);

    // Keep intersections ordered along trail direction so pairing is stable.
    ptis.sort_by(|a, b| {
        a.trail_index.cmp(&b.trail_index).then_with(|| {
            let asrc = trail[a.trail_index];
            let bsrc = trail[b.trail_index];
            let ad = (a.intersection[0] - asrc[0]).powi(2) + (a.intersection[1] - asrc[1]).powi(2);
            let bd = (b.intersection[0] - bsrc[0]).powi(2) + (b.intersection[1] - bsrc[1]).powi(2);
            ad.partial_cmp(&bd).unwrap_or(std::cmp::Ordering::Equal)
        })
    });
    let mut deduped_ptis: Vec<Pti> = Vec::with_capacity(ptis.len());
    for pti in ptis {
        let is_duplicate = deduped_ptis.last().is_some_and(|prev| {
            prev.trail_index == pti.trail_index
                && (prev.intersection[0] - pti.intersection[0]).powi(2)
                    + (prev.intersection[1] - pti.intersection[1]).powi(2)
                    <= 0.01
        });
        if !is_duplicate {
            deduped_ptis.push(pti);
        }
    }
    let ptis = deduped_ptis;

    if ptis.len() < 2 {
        return Some(polygon.to_vec());
    }

    let mut result = polygon.to_vec();

    // Process intersection pairs
    let mut i = 0;
    while i + 1 < ptis.len() {
        let in_pti = &ptis[i];
        let out_pti = &ptis[i + 1];

        // Build trail segment between these two intersections
        // A Pti at trail_index `t` lies on segment trail[t]..trail[t+1], so the
        // vertices strictly between the two intersections are
        // in.trail_index+1 ..= out.trail_index — inclusive of the last one,
        // which is the final vertex before the trail exits the polygon.
        let mut trail_iter = vec![in_pti.intersection];
        let start_t = in_pti.trail_index + 1;
        let end_t = out_pti.trail_index;
        for t in start_t..=end_t {
            if t < trail.len() {
                trail_iter.push(trail[t]);
            }
        }
        trail_iter.push(out_pti.intersection);

        let mut in_idx = find_point_on_polygon_edge(in_pti.intersection, &result);
        let mut out_idx = find_point_on_polygon_edge(out_pti.intersection, &result);

        // On first cut pass we can fallback to original edge indices. On
        // subsequent passes this fallback can be wrong after polygon changes,
        // so skip invalid pairs like the legacy code does.
        if i == 0 {
            in_idx = in_idx.or(Some(in_pti.poly_index));
            out_idx = out_idx.or(Some(out_pti.poly_index));
        }

        let (mut in_idx, mut out_idx) = match (in_idx, out_idx) {
            (Some(a), Some(b)) => (a, b),
            _ => {
                i += 2;
                continue;
            }
        };

        if in_idx == out_idx {
            let p1 = result[in_idx % result.len()];
            let p2 = result[(in_idx + 1) % result.len()];
            let t_start = trail[0];
            let t_end = trail[trail.len() - 1];
            if !is_aligned(p1, p2, t_start, t_end) {
                trail_iter.reverse();
                std::mem::swap(&mut in_idx, &mut out_idx);
            }
        }

        // Try both sides, keep the one with head inside
        let poly_a = get_poly(out_idx, in_idx, &trail_iter, &result, 0);
        if point_in_polygon(head[0], head[1], &poly_a) {
            result = dedup_polygon(poly_a);
        } else {
            let mut rev_trail = trail_iter.clone();
            rev_trail.reverse();
            let poly_b = get_poly(in_idx, out_idx, &rev_trail, &result, 1);
            if point_in_polygon(head[0], head[1], &poly_b) {
                result = dedup_polygon(poly_b);
            }
        }

        i += 2;
    }

    // If head is now inside the cut polygon, zone is destroyed
    if point_in_polygon(head[0], head[1], cut_polygon) {
        return Some(vec![]);
    }

    Some(result)
}

struct Pti {
    poly_index: usize,
    trail_index: usize,
    intersection: [f32; 2],
}

/// Find all intersection points between a trail (polyline) and a polygon.
fn find_all_pti(trail: &[[f32; 2]], polygon: &[[f32; 2]]) -> Vec<Pti> {
    let mut ptis = Vec::new();
    if trail.len() < 2 || polygon.len() < 3 {
        return ptis;
    }

    for t in 0..trail.len() - 1 {
        let t_start = trail[t];
        let t_end = trail[t + 1];

        for p in 0..polygon.len() {
            let p_start = polygon[p];
            let p_end = polygon[(p + 1) % polygon.len()];

            if segments_intersect(t_start, t_end, p_start, p_end) {
                if let Some(intersection) = line_intersection(t_start, t_end, p_start, p_end) {
                    ptis.push(Pti {
                        poly_index: p,
                        trail_index: t,
                        intersection,
                    });
                }
            }
        }
    }
    ptis
}

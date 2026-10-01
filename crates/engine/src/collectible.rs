//! Collectibles: pickups lying on the field that a living player takes by
//! touching them, for points. A death drops a skull where the player fell; a
//! kill also spills coins over the grid cells the victim's zone held.
//!
//! They are static. A collectible stays exactly where it appeared until
//! someone takes it or its time runs out; nothing pushes it and it pushes
//! nothing. A player takes one by touching it, or takes every one inside the
//! ground it encloses when it closes a trail. See docs/adr/0073 and 0074.

use serde::{Deserialize, Serialize};

use crate::components::PLAYER_RADIUS;
use crate::field::Field;
use crate::geometry::BandedPolygon;

/// What a collectible is. Everything per kind lives in the methods below, so
/// a new kind is one more variant and one more arm in each.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum Kind {
    /// Dropped where a player died.
    Skull = 0,
    /// Spilled over the ground of a player someone killed.
    Coin = 1,
}

/// Kinds there are; `Kind as usize` indexes per-kind tallies.
pub const KIND_COUNT: usize = 2;

impl Kind {
    /// Pickup radius: a player takes it when their bodies overlap.
    pub fn radius(self) -> f32 {
        match self {
            Kind::Skull => 0.6,
            Kind::Coin => 0.6,
        }
    }

    /// Points for collecting one.
    pub fn value(self) -> u32 {
        match self {
            Kind::Skull => 10,
            Kind::Coin => 1,
        }
    }

    /// Seconds it lies on the field before it is gone.
    pub fn lifetime(self) -> f32 {
        match self {
            Kind::Skull => 30.0,
            Kind::Coin => 30.0,
        }
    }
}

/// Seconds after appearing before anyone can take it by touch: long enough
/// for the renderer's drop to land. Enclosing it takes it at once.
pub const PICKUP_DELAY: f32 = 0.8;
/// Most collectibles on the field at once. A killed giant can leave a few
/// hundred coins; past this, new coins are not placed.
pub const MAX_COLLECTIBLES: usize = 4096;
/// Floats per collectible in the render buffer: `id, kind, x, y, ttl`.
pub const COLLECTIBLE_STRIDE: usize = 5;
/// Floats per collect event in the render buffer:
/// `player_id, kind, x, y, value, collectible_id`.
pub const COLLECT_EVENT_STRIDE: usize = 6;
/// The farthest a player's centre can be from a collectible it touches: the
/// body radius plus the largest `Kind::radius`.
const MAX_REACH: f32 = PLAYER_RADIUS + 0.6;
/// Ids wrap before f32 stops holding every integer exactly.
const ID_WRAP: u32 = 1 << 24;
/// Height of the bands a zone's edges are binned into for `collect_enclosed`.
const ENCLOSE_BAND: f32 = 2.0;
/// Share of a killed player's cells that get a coin. One per cell buried the
/// field in coins after a big kill, and so, once the coins grew, did 30%.
pub const COIN_SHARE: f32 = 0.15;
/// How far a coin may land from its cell's centre, as a share of the cell:
/// spilled, not laid out on the grid.
const COIN_SCATTER: f32 = 0.8;
/// Edge of a pickup-index bucket, world units. A typical game keeps ~1,200
/// coins on the field and changes the set on about one tick in five, each
/// change a rebuild: coarser than a grid cell keeps that rebuild cheap,
/// while a bucket still holds only a few dozen coins.
const BUCKET: f32 = 4.0;

/// One thing lying on the field.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Collectible {
    pub id: u32,
    pub kind: Kind,
    pub x: f32,
    pub y: f32,
    /// When it appeared and when it goes, on `Collectibles::time`.
    pub born: f64,
    pub expires: f64,
}

/// A living player's body, as the collectibles see it this tick.
#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub id: u8,
    pub x: f32,
    pub y: f32,
}

/// A pickup on this tick.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Collect {
    /// The collectible's id, as in the render buffer.
    pub id: u32,
    pub player: u8,
    pub kind: Kind,
    pub x: f32,
    pub y: f32,
    pub value: u32,
}

/// Every collectible on the field, and what was picked up this tick.
pub struct Collectibles {
    pub items: Vec<Collectible>,
    next_id: u32,
    /// Seconds simulated so far. f64, so lifetimes stay exact in a tab left
    /// open for days.
    pub time: f64,
    /// The soonest `expires` among the items; nothing to sweep before it.
    next_expiry: f64,
    /// Pickups made this tick, by touch or by enclosure; `begin_tick`
    /// clears them.
    pub collected: Vec<Collect>,
    /// Items came or went since the render buffer was last written.
    pub changed: bool,
    index: Buckets,
    /// Reused by `tick`: indices of the items taken this tick.
    taken: Vec<usize>,
}

impl Collectibles {
    /// Collectibles on a world of `grid_size`² cells of `cell_size`.
    pub fn new(grid_size: u32, cell_size: f32) -> Self {
        Self {
            items: Vec::new(),
            next_id: 0,
            time: 0.0,
            next_expiry: f64::INFINITY,
            collected: Vec::with_capacity(8),
            changed: false,
            index: Buckets::new(grid_size as f32 * cell_size),
            taken: Vec::new(),
        }
    }

    pub fn clear(&mut self) {
        self.items.clear();
        self.collected.clear();
        self.next_expiry = f64::INFINITY;
        self.changed = true;
        self.index.stale = true;
    }

    /// Put a collectible at `(x, y)`. False, placing nothing, when the field
    /// already holds `MAX_COLLECTIBLES`.
    pub fn spawn(&mut self, kind: Kind, x: f32, y: f32) -> bool {
        if self.items.len() >= MAX_COLLECTIBLES {
            return false;
        }
        let id = self.next_id;
        self.next_id = (self.next_id + 1) % ID_WRAP;
        let expires = self.time + f64::from(kind.lifetime());
        self.items.push(Collectible { id, kind, x, y, born: self.time, expires });
        self.next_expiry = self.next_expiry.min(expires);
        self.changed = true;
        self.index.stale = true;
        true
    }

    /// The skull a player who died at `(x, y)` leaves. A death always shows:
    /// on a full field it replaces whatever would have gone soonest.
    pub fn drop_skull(&mut self, x: f32, y: f32) {
        if self.items.len() >= MAX_COLLECTIBLES {
            let soonest = self
                .items
                .iter()
                .enumerate()
                .min_by(|a, b| a.1.expires.total_cmp(&b.1.expires))
                .map(|(i, _)| i);
            if let Some(i) = soonest {
                self.items.swap_remove(i);
            }
        }
        self.spawn(Kind::Skull, x, y);
    }

    /// Spill coins over the ground a killed player held: about `COIN_SHARE`
    /// of `cells` get one, picked at random, each at a random spot within
    /// its cell and inside `field`. `cells` yields each held cell's index and
    /// centre. Seeded from the id counter, so a replay spills the same way.
    pub fn spill_coins(&mut self, cells: impl Iterator<Item = (u32, f32, f32)>, cell_size: f32, field: &Field) {
        let seed = self.next_id.wrapping_mul(0x9e37_79b9);
        let reach = cell_size * COIN_SCATTER;
        for (i, cx, cy) in cells {
            let h = seed ^ i.wrapping_mul(0x85eb_ca6b);
            if unit(h) >= COIN_SHARE {
                continue;
            }
            let x = cx + (unit(h ^ 0x68e3_1da4) - 0.5) * reach;
            let y = cy + (unit(h ^ 0xb529_7a4d) - 0.5) * reach;
            let (x, y) = field.clamp(x, y, Kind::Coin.radius());
            if !self.spawn(Kind::Coin, x, y) {
                break;
            }
        }
    }

    /// Forget last tick's pickups. The engine calls this first thing in a
    /// tick, before a capture can enclose anything.
    pub fn begin_tick(&mut self) {
        self.collected.clear();
    }

    /// Give `player` every item inside `inside` but not inside `outside`,
    /// ready or not: the ground a capture just enclosed, between its new zone
    /// and its old one. Pickups land in `collected`.
    pub fn collect_enclosed(&mut self, player: u8, inside: &[[f32; 2]], outside: &[[f32; 2]]) {
        if self.items.is_empty() || inside.len() < 3 {
            return;
        }
        let mut bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for p in inside {
            bb = [bb[0].min(p[0]), bb[1].min(p[1]), bb[2].max(p[0]), bb[3].max(p[1])];
        }
        // A big zone can hold thousands of coins: its edges are banded once
        // so each coin walks only the few that span its height. See
        // docs/adr/0079.
        let inside_bands = BandedPolygon::new(inside, ENCLOSE_BAND);
        let outside_bands = BandedPolygon::new(outside, ENCLOSE_BAND);
        let before = self.collected.len();
        let collected = &mut self.collected;
        self.items.retain(|c| {
            let enclosed = c.x >= bb[0]
                && c.x <= bb[2]
                && c.y >= bb[1]
                && c.y <= bb[3]
                && inside_bands.contains(c.x, c.y)
                && !(outside.len() >= 3 && outside_bands.contains(c.x, c.y));
            if enclosed {
                collected.push(Collect { id: c.id, player, kind: c.kind, x: c.x, y: c.y, value: c.kind.value() });
            }
            !enclosed
        });
        if self.collected.len() != before {
            self.changed = true;
            self.index.stale = true;
        }
    }

    /// Advance the clock by `dt`, let expired items go, then give each body
    /// every ready item it touches. Pickups add to `collected`; when two
    /// players touch one on the same tick, the first in `bodies` gets it.
    pub fn tick(&mut self, dt: f32, bodies: &[Body]) {
        self.time += f64::from(dt);
        if self.time >= self.next_expiry {
            self.expire();
        }
        if self.items.is_empty() || bodies.is_empty() {
            return;
        }
        if self.index.stale {
            self.index.rebuild(&self.items);
        }

        let ready = self.time - f64::from(PICKUP_DELAY);
        let mut taken = std::mem::take(&mut self.taken);
        taken.clear();
        for body in bodies {
            let (c0, c1, r0, r1) = self.index.buckets_near(body.x, body.y);
            for row in r0..=r1 {
                for col in c0..=c1 {
                    for &i in self.index.items_in(col, row) {
                        let i = i as usize;
                        let c = &self.items[i];
                        if c.born > ready || taken.contains(&i) {
                            continue;
                        }
                        let reach = PLAYER_RADIUS + c.kind.radius();
                        let (dx, dy) = (c.x - body.x, c.y - body.y);
                        if dx * dx + dy * dy >= reach * reach {
                            continue;
                        }
                        taken.push(i);
                        self.collected.push(Collect {
                            id: c.id,
                            player: body.id,
                            kind: c.kind,
                            x: c.x,
                            y: c.y,
                            value: c.kind.value(),
                        });
                    }
                }
            }
        }
        if !taken.is_empty() {
            // Highest index first, so no swap_remove moves an item that is
            // itself still waiting to go.
            taken.sort_unstable_by(|a, b| b.cmp(a));
            for &i in &taken {
                self.items.swap_remove(i);
            }
            self.changed = true;
            self.index.stale = true;
        }
        self.taken = taken;
    }

    /// Drop every item whose time is up, and find the next to go.
    fn expire(&mut self) {
        let now = self.time;
        let before = self.items.len();
        self.items.retain(|c| c.expires > now);
        if self.items.len() != before {
            self.changed = true;
            self.index.stale = true;
        }
        self.next_expiry = self.items.iter().map(|c| c.expires).fold(f64::INFINITY, f64::min);
    }

    /// Flat render data: `COLLECTIBLE_STRIDE` floats each, `ttl` in seconds
    /// from now.
    pub fn write_render(&self, out: &mut Vec<f32>) {
        out.clear();
        for c in &self.items {
            out.extend_from_slice(&[
                c.id as f32,
                c.kind as u8 as f32,
                c.x,
                c.y,
                (c.expires - self.time) as f32,
            ]);
        }
    }

    /// Flat pickup events: `COLLECT_EVENT_STRIDE` floats each.
    pub fn write_events(&self, out: &mut Vec<f32>) {
        out.clear();
        for e in &self.collected {
            out.extend_from_slice(&[
                f32::from(e.player),
                e.kind as u8 as f32,
                e.x,
                e.y,
                e.value as f32,
                e.id as f32,
            ]);
        }
    }
}

/// A number in `[0, 1)` from `seed`, the same every time: the engine stays
/// deterministic. A murmur3 finaliser.
fn unit(seed: u32) -> f32 {
    let mut h = seed.wrapping_add(0x9e37_79b9);
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    (h >> 8) as f32 / (1u32 << 24) as f32
}

/// Items bucketed into `BUCKET`-sized squares with a counting sort, rebuilt
/// only after the set changes. A pickup then looks at the few buckets round a
/// player instead of every item: a killed giant can leave hundreds of coins.
struct Buckets {
    /// Buckets along each side.
    size: u32,
    bucket: f32,
    half: f32,
    /// Buckets either side of a player's bucket that it can reach into.
    span: u32,
    /// `order[start[b]..start[b + 1]]` are the items in bucket `b`.
    start: Vec<u32>,
    order: Vec<u32>,
    /// Reused by `rebuild`: the next free slot in each bucket's run.
    cursor: Vec<u32>,
    stale: bool,
}

impl Buckets {
    fn new(world: f32) -> Self {
        let size = (world / BUCKET).ceil().max(1.0) as u32;
        let buckets = (size * size) as usize;
        Self {
            size,
            bucket: BUCKET,
            half: world * 0.5,
            span: (MAX_REACH / BUCKET).ceil().max(1.0) as u32,
            start: vec![0; buckets + 1],
            order: Vec::new(),
            cursor: Vec::with_capacity(buckets),
            stale: true,
        }
    }

    /// The bucket holding `(x, y)`, clamped to the world, as `(col, row)`.
    fn bucket_of(&self, x: f32, y: f32) -> (u32, u32) {
        let last = self.size.saturating_sub(1) as f32;
        let col = ((x + self.half) / self.bucket).floor().clamp(0.0, last);
        let row = ((y + self.half) / self.bucket).floor().clamp(0.0, last);
        (col as u32, row as u32)
    }

    fn slot(&self, x: f32, y: f32) -> usize {
        let (col, row) = self.bucket_of(x, y);
        (row * self.size + col) as usize
    }

    fn rebuild(&mut self, items: &[Collectible]) {
        self.start.fill(0);
        for c in items {
            let s = self.slot(c.x, c.y);
            self.start[s + 1] += 1;
        }
        for i in 1..self.start.len() {
            self.start[i] += self.start[i - 1];
        }
        let buckets = self.start.len() - 1;
        self.cursor.clear();
        self.cursor.extend_from_slice(&self.start[..buckets]);
        self.order.clear();
        self.order.resize(items.len(), 0);
        for (i, c) in items.iter().enumerate() {
            let s = self.slot(c.x, c.y);
            self.order[self.cursor[s] as usize] = i as u32;
            self.cursor[s] += 1;
        }
        self.stale = false;
    }

    /// The block of buckets a player at `(x, y)` can reach into:
    /// `(first_col, last_col, first_row, last_row)`, inclusive.
    fn buckets_near(&self, x: f32, y: f32) -> (u32, u32, u32, u32) {
        let (col, row) = self.bucket_of(x, y);
        let last = self.size.saturating_sub(1);
        (
            col.saturating_sub(self.span),
            (col + self.span).min(last),
            row.saturating_sub(self.span),
            (row + self.span).min(last),
        )
    }

    fn items_in(&self, col: u32, row: u32) -> &[u32] {
        let s = (row * self.size + col) as usize;
        &self.order[self.start[s] as usize..self.start[s + 1] as usize]
    }
}

#[cfg(test)]
mod tests;

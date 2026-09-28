//! Collectibles: things lying on the field that a living player picks up by
//! touching them, for points. The first is the skull a death drops.
//!
//! Each one is a light physical body. It flies in hops, slides to a stop,
//! rebounds off the field's wall and off other collectibles, and gets knocked
//! about by players. It never pushes a player back and never kills anyone.
//!
//! The world stays 2D. Height is a hop timer (`air`, `hop`): a hop is a
//! ballistic arc of known length, so the height at any moment follows from
//! the time left in it. The renderer draws that arc. See docs/adr/0071.

use serde::{Deserialize, Serialize};

use crate::components::PLAYER_RADIUS;
use crate::field::Field;

/// What a collectible is. Everything per kind lives in the methods below, so
/// a new kind is one more variant and one more arm in each.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum Kind {
    /// Dropped where a player died.
    Skull = 0,
}

impl Kind {
    /// Body radius, world units.
    pub fn radius(self) -> f32 {
        match self {
            Kind::Skull => 0.45,
        }
    }

    /// Points for collecting one.
    pub fn value(self) -> u32 {
        match self {
            Kind::Skull => 10,
        }
    }

    /// Seconds it lies on the field before it is gone.
    pub fn lifetime(self) -> f32 {
        match self {
            Kind::Skull => 30.0,
        }
    }
}

/// Downward acceleration of a hop, units/s². Shared with the renderer's arc
/// only through `Collectible::height`, which the engine exports.
pub const GRAVITY: f32 = 20.0;
/// Seconds after appearing before anyone can collect it. Until then a player
/// who touches it knocks it away instead.
pub const PICKUP_DELAY: f32 = 0.6;
/// A collectible higher than this is over a player's reach: no pickup, no
/// knock. The player's cube is 1 tall.
pub const REACH_HEIGHT: f32 = 0.6;
/// Most collectibles on the field at once. A new one past this replaces the
/// oldest.
pub const MAX_COLLECTIBLES: usize = 64;
/// Floats per collectible in the render buffer:
/// `id, kind, x, y, angle, height, hop_phase, ttl`.
pub const COLLECTIBLE_STRIDE: usize = 8;
/// Floats per collect event in the render buffer:
/// `player_id, kind, x, y, value, collectible_id`.
pub const COLLECT_EVENT_STRIDE: usize = 6;

/// Each bounce's flight time as a fraction of the last one's; the height
/// scales by its square.
const BOUNCE_AIR: f32 = 0.45;
/// Horizontal speed and spin a landing keeps.
const BOUNCE_KEEP: f32 = 0.7;
/// A bounce shorter than this, seconds, is a landing: it stays down.
const MIN_HOP: f32 = 0.08;
/// Sliding friction on the ground, 1/s.
const FRICTION: f32 = 3.0;
/// Spin decay on the ground, 1/s.
const SPIN_DAMP: f32 = 4.0;
/// Slower than this, units/s, it is at rest.
const REST_SPEED: f32 = 0.05;
/// Normal speed kept off the wall and off another collectible.
const RESTITUTION: f32 = 0.5;
/// Normal speed a player's hit gives it, past the player's own: a kicked
/// ball leaves faster than the foot.
const KNOCK: f32 = 0.6;
/// Ids wrap before f32 stops holding every integer exactly.
const ID_WRAP: u32 = 1 << 24;

/// One thing lying on (or bouncing over) the field.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Collectible {
    pub id: u32,
    pub kind: Kind,
    pub x: f32,
    pub y: f32,
    pub vx: f32,
    pub vy: f32,
    /// Yaw, radians; `spin` turns it.
    pub angle: f32,
    pub spin: f32,
    /// Seconds left in the current hop; 0 on the ground.
    pub air: f32,
    /// Whole flight time of the current hop, seconds; 0 on the ground.
    pub hop: f32,
    /// Seconds since it appeared.
    pub age: f32,
    /// Seconds before it is gone.
    pub ttl: f32,
}

impl Collectible {
    /// Height above the ground now. A hop of length `T` launched at
    /// `g·T/2` is at `g·t·(T − t)/2` after `t` seconds; `T − t` is `air`.
    pub fn height(&self) -> f32 {
        if self.air <= 0.0 {
            return 0.0;
        }
        0.5 * GRAVITY * (self.hop - self.air) * self.air
    }

    /// How far through the current hop, 0..1; 0 on the ground.
    pub fn hop_phase(&self) -> f32 {
        if self.air <= 0.0 || self.hop <= 0.0 {
            return 0.0;
        }
        (1.0 - self.air / self.hop).clamp(0.0, 1.0)
    }

    /// Low enough for a player to touch.
    fn within_reach(&self) -> bool {
        self.height() < REACH_HEIGHT
    }
}

/// A living player's body, as the collectibles see it this tick.
#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub id: u8,
    pub x: f32,
    pub y: f32,
    /// This tick's velocity, units/s.
    pub vx: f32,
    pub vy: f32,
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
#[derive(Serialize, Deserialize, Clone)]
pub struct Collectibles {
    pub items: Vec<Collectible>,
    next_id: u32,
    /// Pickups made by the last `tick`; cleared at the start of the next.
    #[serde(skip)]
    pub collected: Vec<Collect>,
}

impl Default for Collectibles {
    fn default() -> Self {
        Self::new()
    }
}

impl Collectibles {
    pub fn new() -> Self {
        Self {
            items: Vec::with_capacity(MAX_COLLECTIBLES),
            next_id: 0,
            collected: Vec::with_capacity(8),
        }
    }

    pub fn clear(&mut self) {
        self.items.clear();
        self.collected.clear();
    }

    /// Put a collectible at `at`, moving at `velocity`, on a hop of `hop`
    /// seconds (0 to start on the ground). Replaces the oldest one if the
    /// field is full.
    pub fn spawn(&mut self, kind: Kind, at: [f32; 2], velocity: [f32; 2], hop: f32, angle: f32) {
        if self.items.len() >= MAX_COLLECTIBLES {
            let oldest = self
                .items
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.age.total_cmp(&b.1.age))
                .map(|(i, _)| i);
            if let Some(i) = oldest {
                self.items.swap_remove(i);
            }
        }
        let id = self.next_id;
        self.next_id = (self.next_id + 1) % ID_WRAP;
        let r = unit(id);
        self.items.push(Collectible {
            id,
            kind,
            x: at[0],
            y: at[1],
            vx: velocity[0],
            vy: velocity[1],
            angle,
            spin: (r * 2.0 - 1.0) * 9.0,
            air: hop.max(0.0),
            hop: hop.max(0.0),
            age: 0.0,
            ttl: kind.lifetime(),
        });
    }

    /// A skull thrown out of a player who died at `(x, y)` heading `angle`
    /// at `speed`: it pops up and carries some of that speed forward, turned
    /// a little to one side so no two land the same.
    pub fn drop_skull(&mut self, x: f32, y: f32, angle: f32, speed: f32) {
        let r = unit(self.next_id.wrapping_mul(2).wrapping_add(1));
        let heading = angle + (r * 2.0 - 1.0) * 0.6;
        let v = speed * 0.3 + 1.0;
        self.spawn(Kind::Skull, [x, y], [heading.cos() * v, heading.sin() * v], 0.55, angle);
    }

    /// Advance every collectible by `dt`, then let `bodies` knock them about
    /// or collect them. Pickups land in `collected`.
    pub fn tick(&mut self, dt: f32, field: &Field, bodies: &[Body]) {
        self.collected.clear();
        self.items.retain(|c| c.ttl > dt);
        for c in &mut self.items {
            step(c, dt);
            hold_inside(c, field);
        }
        self.separate(field);
        self.touch(bodies, field);
    }

    /// Push overlapping collectibles apart, equal mass, trading the speed
    /// along the line between them.
    fn separate(&mut self, field: &Field) {
        let n = self.items.len();
        for i in 0..n {
            for j in (i + 1)..n {
                let (a, b) = pair_mut(&mut self.items, i, j);
                if !a.within_reach() || !b.within_reach() {
                    continue;
                }
                let reach = a.kind.radius() + b.kind.radius();
                let (dx, dy) = (b.x - a.x, b.y - a.y);
                let d2 = dx * dx + dy * dy;
                if d2 >= reach * reach {
                    continue;
                }
                let d = d2.sqrt();
                let (nx, ny) = if d > 1e-6 { (dx / d, dy / d) } else { (1.0, 0.0) };
                let push = (reach - d) * 0.5;
                a.x -= nx * push;
                a.y -= ny * push;
                b.x += nx * push;
                b.y += ny * push;
                let closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
                if closing < 0.0 {
                    let j = -(1.0 + RESTITUTION) * closing * 0.5;
                    a.vx -= nx * j;
                    a.vy -= ny * j;
                    b.vx += nx * j;
                    b.vy += ny * j;
                }
                hold_inside(a, field);
                hold_inside(b, field);
            }
        }
    }

    /// Players touching a collectible: collect it if it is ready, otherwise
    /// knock it away. First player in order wins a tie.
    fn touch(&mut self, bodies: &[Body], field: &Field) {
        for body in bodies {
            let mut i = 0;
            while i < self.items.len() {
                let c = &mut self.items[i];
                let reach = PLAYER_RADIUS + c.kind.radius();
                let (dx, dy) = (c.x - body.x, c.y - body.y);
                let d2 = dx * dx + dy * dy;
                if d2 >= reach * reach || !c.within_reach() {
                    i += 1;
                    continue;
                }
                if c.age >= PICKUP_DELAY {
                    self.collected.push(Collect {
                        id: c.id,
                        player: body.id,
                        kind: c.kind,
                        x: c.x,
                        y: c.y,
                        value: c.kind.value(),
                    });
                    self.items.swap_remove(i);
                    continue;
                }
                knock(c, body, dx, dy, d2.sqrt(), reach);
                hold_inside(c, field);
                i += 1;
            }
        }
    }

    /// Flat render data: `COLLECTIBLE_STRIDE` floats each.
    pub fn write_render(&self, out: &mut Vec<f32>) {
        out.clear();
        for c in &self.items {
            out.extend_from_slice(&[
                c.id as f32,
                c.kind as u8 as f32,
                c.x,
                c.y,
                c.angle,
                c.height(),
                c.hop_phase(),
                c.ttl,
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

/// One step of flight or slide.
fn step(c: &mut Collectible, dt: f32) {
    c.age += dt;
    c.ttl -= dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.angle += c.spin * dt;
    if c.air > 0.0 {
        c.air -= dt;
        if c.air <= 0.0 {
            // Landed: bounce lower, or stay down.
            c.vx *= BOUNCE_KEEP;
            c.vy *= BOUNCE_KEEP;
            c.spin *= BOUNCE_KEEP;
            let next = c.hop * BOUNCE_AIR;
            if next >= MIN_HOP {
                c.hop = next;
                c.air = (next + c.air).max(0.0);
            } else {
                c.hop = 0.0;
                c.air = 0.0;
            }
        }
        return;
    }
    let damp = (-FRICTION * dt).exp();
    c.vx *= damp;
    c.vy *= damp;
    if c.vx * c.vx + c.vy * c.vy < REST_SPEED * REST_SPEED {
        c.vx = 0.0;
        c.vy = 0.0;
    }
    c.spin *= (-SPIN_DAMP * dt).exp();
}

/// Keep the whole body inside the field, rebounding off the wall.
fn hold_inside(c: &mut Collectible, field: &Field) {
    let r = c.kind.radius();
    if field.contains(c.x, c.y, r) {
        return;
    }
    let (x, y) = field.clamp(c.x, c.y, r);
    let (nx, ny) = (x - c.x, y - c.y);
    let len = (nx * nx + ny * ny).sqrt();
    c.x = x;
    c.y = y;
    if len < 1e-6 {
        return;
    }
    let (nx, ny) = (nx / len, ny / len);
    let vn = c.vx * nx + c.vy * ny;
    if vn < 0.0 {
        c.vx -= (1.0 + RESTITUTION) * vn * nx;
        c.vy -= (1.0 + RESTITUTION) * vn * ny;
    }
}

/// A player's body hit `c`: move it out to touching and send it off at the
/// player's speed along the hit, plus `KNOCK` of the closing speed. The
/// sideways part of the player's motion sets it spinning.
fn knock(c: &mut Collectible, body: &Body, dx: f32, dy: f32, d: f32, reach: f32) {
    let (nx, ny) = if d > 1e-6 { (dx / d, dy / d) } else { (1.0, 0.0) };
    c.x = body.x + nx * reach;
    c.y = body.y + ny * reach;
    let closing = (c.vx - body.vx) * nx + (c.vy - body.vy) * ny;
    if closing < 0.0 {
        let j = -(1.0 + KNOCK) * closing;
        c.vx += nx * j;
        c.vy += ny * j;
        c.spin += (nx * body.vy - ny * body.vx) * 2.0;
    }
}

/// Two distinct elements of a slice, both mutable. `i < j`.
fn pair_mut<T>(items: &mut [T], i: usize, j: usize) -> (&mut T, &mut T) {
    let (head, tail) = items.split_at_mut(j);
    (&mut head[i], &mut tail[0])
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

#[cfg(test)]
mod tests {
    use super::*;

    const DT: f32 = 1.0 / 60.0;

    fn field() -> Field {
        Field::square(50.0)
    }

    fn run(c: &mut Collectibles, seconds: f32, bodies: &[Body]) {
        let f = field();
        let mut t = 0.0;
        while t < seconds {
            c.tick(DT, &f, bodies);
            t += DT;
        }
    }

    fn body(id: u8, x: f32, y: f32, vx: f32, vy: f32) -> Body {
        Body { id, x, y, vx, vy }
    }

    #[test]
    fn a_dropped_skull_hops_lands_and_comes_to_rest_nearby() {
        let mut c = Collectibles::new();
        c.drop_skull(0.0, 0.0, 0.0, 8.0);
        run(&mut c, 0.25, &[]);
        assert!(c.items[0].height() > REACH_HEIGHT, "at the top of its first hop");
        run(&mut c, 3.0, &[]);
        let s = &c.items[0];
        assert_eq!(s.height(), 0.0);
        assert_eq!((s.vx, s.vy), (0.0, 0.0), "at rest");
        let d = s.x.hypot(s.y);
        assert!(d > 1.0 && d < 5.0, "carried forward a little, not far: {d}");
        assert!(s.x > 0.0, "thrown the way the player was heading");
    }

    #[test]
    fn a_resting_skull_is_collected_once_by_whoever_touches_it() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [3.0, 0.0], [0.0, 0.0], 0.0, 0.0);
        run(&mut c, 1.0, &[]);
        c.tick(DT, &field(), &[body(4, 2.5, 0.0, 8.0, 0.0), body(7, 3.2, 0.0, 0.0, 0.0)]);
        assert_eq!(c.collected.len(), 1);
        assert_eq!(c.collected[0].player, 4, "first in order wins a tie");
        assert_eq!(c.collected[0].value, Kind::Skull.value());
        assert!(c.items.is_empty());
        c.tick(DT, &field(), &[]);
        assert!(c.collected.is_empty(), "an event lasts one tick");
    }

    #[test]
    fn a_fresh_skull_is_knocked_away_not_collected() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [0.7, 0.0], [0.0, 0.0], 0.0, 0.0);
        c.tick(DT, &field(), &[body(1, 0.0, 0.0, 8.0, 0.0)]);
        assert!(c.collected.is_empty());
        let s = &c.items[0];
        assert!(s.x >= PLAYER_RADIUS + Kind::Skull.radius() - 1e-4, "pushed out to touching");
        assert!(s.vx > 8.0, "kicked faster than the player: {}", s.vx);
    }

    #[test]
    fn a_skull_high_in_its_hop_is_out_of_reach() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [0.0, 0.0], [0.0, 0.0], 0.6, 0.0);
        c.items[0].age = PICKUP_DELAY;
        run(&mut c, 0.25, &[]);
        let (x, y) = (c.items[0].x, c.items[0].y);
        c.tick(DT, &field(), &[body(1, x, y, 0.0, 0.0)]);
        assert!(c.collected.is_empty());
        assert_eq!(c.items[0].vx, 0.0, "passes over without a knock");
    }

    #[test]
    fn skulls_rebound_off_the_wall_and_stay_inside() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [48.0, 0.0], [20.0, 0.0], 0.0, 0.0);
        run(&mut c, 0.5, &[]);
        let s = &c.items[0];
        assert!(s.x <= 50.0 - Kind::Skull.radius() + 1e-4);
        assert!(s.vx <= 0.0, "bounced back: {}", s.vx);
    }

    #[test]
    fn skulls_do_not_overlap_each_other() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [0.0, 0.0], [0.0, 0.0], 0.0, 0.0);
        c.spawn(Kind::Skull, [0.1, 0.0], [0.0, 0.0], 0.0, 0.0);
        run(&mut c, 0.5, &[]);
        let gap = (c.items[1].x - c.items[0].x).hypot(c.items[1].y - c.items[0].y);
        assert!(gap >= 2.0 * Kind::Skull.radius() - 1e-3, "gap {gap}");
    }

    #[test]
    fn skulls_expire_and_the_oldest_makes_room() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [0.0, 0.0], [0.0, 0.0], 0.0, 0.0);
        run(&mut c, Kind::Skull.lifetime() + 0.1, &[]);
        assert!(c.items.is_empty(), "gone after its lifetime");

        for i in 0..MAX_COLLECTIBLES {
            c.spawn(Kind::Skull, [i as f32, 10.0], [0.0, 0.0], 0.0, 0.0);
            c.items.last_mut().unwrap().age = (MAX_COLLECTIBLES - i) as f32;
        }
        c.spawn(Kind::Skull, [-5.0, -5.0], [0.0, 0.0], 0.0, 0.0);
        assert_eq!(c.items.len(), MAX_COLLECTIBLES);
        assert!(c.items.iter().all(|s| s.x != 0.0 || s.y != 10.0), "the oldest went");
    }

    #[test]
    fn render_and_event_buffers_hold_one_stride_each() {
        let mut c = Collectibles::new();
        c.spawn(Kind::Skull, [1.0, 2.0], [0.0, 0.0], 0.0, 0.5);
        c.spawn(Kind::Skull, [9.0, 9.0], [0.0, 0.0], 0.0, 0.0);
        run(&mut c, 1.0, &[]);
        c.tick(DT, &field(), &[body(3, 1.0, 2.0, 0.0, 0.0)]);
        let mut out = Vec::new();
        c.write_render(&mut out);
        assert_eq!(out.len(), COLLECTIBLE_STRIDE);
        assert_eq!(&out[2..4], &[9.0, 9.0]);
        c.write_events(&mut out);
        assert_eq!(out, vec![3.0, 0.0, 1.0, 2.0, Kind::Skull.value() as f32, 0.0]);
    }
}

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

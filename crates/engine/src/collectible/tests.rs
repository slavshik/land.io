use super::*;

const DT: f32 = 1.0 / 60.0;

fn field() -> Collectibles {
    Collectibles::new(100, 2.0)
}

/// One engine tick's worth: last tick's pickups forgotten, then the tick.
fn step(c: &mut Collectibles, bodies: &[Body]) {
    c.begin_tick();
    c.tick(DT, bodies);
}

fn run(c: &mut Collectibles, seconds: f32, bodies: &[Body]) {
    let mut t = 0.0;
    while t < seconds {
        step(c, bodies);
        t += DT;
    }
}

/// A square of side `2 * r` round `(cx, cy)`, counter-clockwise.
fn square(cx: f32, cy: f32, r: f32) -> Vec<[f32; 2]> {
    vec![[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]]
}

fn body(id: u8, x: f32, y: f32) -> Body {
    Body { id, x, y }
}

#[test]
fn a_dropped_skull_stays_exactly_where_it_fell() {
    let mut c = field();
    c.drop_skull(3.25, -7.5);
    run(&mut c, 5.0, &[body(1, 20.0, 20.0)]);
    assert_eq!(c.items.len(), 1);
    assert_eq!((c.items[0].kind, c.items[0].x, c.items[0].y), (Kind::Skull, 3.25, -7.5));
}

#[test]
fn a_touch_collects_it_once_and_the_first_player_wins_a_tie() {
    let mut c = field();
    c.spawn(Kind::Skull, 3.0, 0.0);
    run(&mut c, 1.0, &[]);
    step(&mut c, &[body(4, 2.5, 0.0), body(7, 3.2, 0.0)]);
    assert_eq!(c.collected.len(), 1);
    assert_eq!((c.collected[0].player, c.collected[0].value), (4, Kind::Skull.value()));
    assert!(c.items.is_empty());
    step(&mut c, &[]);
    assert!(c.collected.is_empty(), "an event lasts one tick");
}

#[test]
fn nothing_is_taken_during_the_pop_in() {
    let mut c = field();
    c.spawn(Kind::Coin, 0.0, 0.0);
    step(&mut c, &[body(1, 0.0, 0.0)]);
    assert!(c.collected.is_empty());
    run(&mut c, PICKUP_DELAY, &[body(1, 0.0, 0.0)]);
    assert!(c.items.is_empty(), "taken once the delay is over");
}

#[test]
fn only_what_a_player_touches_is_taken() {
    let mut c = field();
    for i in 0..10 {
        c.spawn(Kind::Coin, i as f32 * 2.0 + 1.0, 1.0);
    }
    run(&mut c, 1.0, &[]);
    // A body at x = 5 reaches coins within 0.95: only the one at x = 5.
    step(&mut c, &[body(2, 5.0, 1.0)]);
    assert_eq!(c.collected.len(), 1);
    assert_eq!(c.collected[0].x, 5.0);
    assert_eq!(c.items.len(), 9);
}

#[test]
fn one_player_sweeps_up_several_coins_on_one_tick() {
    let mut c = field();
    for (x, y) in [(0.0, 0.0), (0.6, 0.0), (0.0, -0.6), (3.0, 3.0)] {
        c.spawn(Kind::Coin, x, y);
    }
    run(&mut c, 1.0, &[]);
    step(&mut c, &[body(1, 0.2, -0.2)]);
    assert_eq!(c.collected.len(), 3);
    assert_eq!(c.items.len(), 1);
    assert_eq!((c.items[0].x, c.items[0].y), (3.0, 3.0));
}

#[test]
fn a_pickup_at_a_cell_corner_reaches_across_cells() {
    let mut c = field();
    // Grid cells are 2 wide with an edge at 0: these four sit in four cells.
    for (x, y) in [(-0.3, -0.3), (0.3, -0.3), (-0.3, 0.3), (0.3, 0.3)] {
        c.spawn(Kind::Coin, x, y);
    }
    run(&mut c, 1.0, &[]);
    step(&mut c, &[body(1, 0.0, 0.0)]);
    assert_eq!(c.collected.len(), 4);
}

#[test]
fn they_expire_after_their_lifetime() {
    let mut c = field();
    c.spawn(Kind::Coin, 0.0, 0.0);
    run(&mut c, Kind::Coin.lifetime() - 0.5, &[]);
    assert_eq!(c.items.len(), 1);
    c.changed = false;
    run(&mut c, 1.0, &[]);
    assert!(c.items.is_empty());
    assert!(c.changed, "an expiry changes what the renderer shows");
}

#[test]
fn a_full_field_places_no_more_coins_but_always_shows_a_skull() {
    let mut c = field();
    for i in 0..MAX_COLLECTIBLES {
        assert!(c.spawn(Kind::Coin, (i % 64) as f32, (i / 64) as f32));
    }
    assert!(!c.spawn(Kind::Coin, 0.0, 0.0));
    c.drop_skull(-10.0, -10.0);
    assert_eq!(c.items.len(), MAX_COLLECTIBLES);
    assert!(c.items.iter().any(|s| s.kind == Kind::Skull));
}

#[test]
fn render_and_event_buffers_hold_one_stride_each() {
    let mut c = field();
    c.spawn(Kind::Skull, 1.0, 2.0);
    c.spawn(Kind::Coin, 9.0, 9.0);
    run(&mut c, 1.0, &[]);
    step(&mut c, &[body(3, 1.0, 2.0)]);
    let mut out = Vec::new();
    c.write_render(&mut out);
    assert_eq!(out.len(), COLLECTIBLE_STRIDE);
    assert_eq!(&out[..4], &[1.0, Kind::Coin as u8 as f32, 9.0, 9.0]);
    assert!(out[4] > Kind::Coin.lifetime() - 1.2 && out[4] < Kind::Coin.lifetime());
    c.write_events(&mut out);
    assert_eq!(out, vec![3.0, 0.0, 1.0, 2.0, Kind::Skull.value() as f32, 0.0]);
}

#[test]
fn enclosing_ground_takes_everything_in_it_at_once_ready_or_not() {
    let mut c = field();
    for (x, y) in [(1.0, 1.0), (6.0, 6.0), (-3.0, 7.0), (20.0, 20.0)] {
        c.spawn(Kind::Coin, x, y);
    }
    c.drop_skull(8.0, 2.0);
    // Old zone: the square round the origin. New zone: a bigger square.
    c.begin_tick();
    c.collect_enclosed(5, &square(0.0, 0.0, 10.0), &square(0.0, 0.0, 3.0));
    let mut got: Vec<(f32, f32)> = c.collected.iter().map(|e| (e.x, e.y)).collect();
    got.sort_by(|a, b| a.partial_cmp(b).unwrap());
    assert_eq!(got, vec![(-3.0, 7.0), (6.0, 6.0), (8.0, 2.0)], "not the one at home, not the one outside");
    assert!(c.collected.iter().all(|e| e.player == 5));
    assert_eq!(c.items.len(), 2);
    assert!(c.changed);

    c.tick(DT, &[]);
    assert_eq!(c.collected.len(), 3, "a tick adds to what a capture took; begin_tick clears");
}

#[test]
fn a_spill_covers_about_a_third_of_the_cells_scattered_within_them() {
    let mut c = field();
    let f = Field::square(100.0);
    // A 40 × 25 block of 2-unit cells: 1,000 cells.
    let cells: Vec<(u32, f32, f32)> = (0..1000u32)
        .map(|i| (i, (i % 40) as f32 * 2.0 - 39.0, (i / 40) as f32 * 2.0 - 24.0))
        .collect();
    c.spill_coins(cells.iter().copied(), 2.0, &f);
    let n = c.items.len() as f32;
    assert!((n / 1000.0 - COIN_SHARE).abs() < 0.05, "{n} coins for 1,000 cells");

    let mut off_centre = 0;
    for coin in &c.items {
        let near = cells.iter().any(|&(_, x, y)| (coin.x - x).abs() <= 0.8 + 1e-4 && (coin.y - y).abs() <= 0.8 + 1e-4);
        assert!(near, "a coin outside every cell at {}, {}", coin.x, coin.y);
        if cells.iter().all(|&(_, x, y)| coin.x != x || coin.y != y) {
            off_centre += 1;
        }
    }
    assert!(off_centre as f32 > n * 0.9, "spilled, not laid on the cell centres");

    let mut again = field();
    again.spill_coins(cells.iter().copied(), 2.0, &f);
    let same = again.items.iter().zip(&c.items).all(|(a, b)| (a.x, a.y) == (b.x, b.y));
    assert!(same && again.items.len() == c.items.len(), "the same spill every time");
}

#[test]
fn a_spill_stays_inside_the_field() {
    let mut c = field();
    let f = Field::square(10.0);
    let edge: Vec<(u32, f32, f32)> = (0..200u32).map(|i| (i, 9.5, -9.5 + (i % 20) as f32)).collect();
    c.spill_coins(edge.into_iter(), 2.0, &f);
    assert!(!c.items.is_empty());
    let r = Kind::Coin.radius();
    assert!(c.items.iter().all(|coin| f.contains(coin.x, coin.y, r - 1e-4)));
}

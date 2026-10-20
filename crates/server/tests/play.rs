//! The server end to end: real WebSocket clients against `router` on a
//! local port, decoding frames the way the web client does.

use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use paper_io_server::auth::Auth;
use paper_io_server::lobby::Lobby;
use paper_io_server::room::RoomConfig;
use paper_io_server::server::{router, App};
use paper_io_server::store::MemoryStore;
use paper_io_server::wire::{self, State, FIELD_ALIVE};
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn start(cfg: RoomConfig) -> String {
    let app = Arc::new(App {
        lobby: Lobby::new(cfg, Arc::new(MemoryStore::default())),
        auth: Auth::Guests,
        region: "test".into(),
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, router(app)).await.unwrap() });
    format!("ws://{addr}/play")
}

struct Client {
    ws: Ws,
    state: State,
    texts: Vec<Value>,
}

impl Client {
    async fn connect(url: &str, hello: Value) -> Client {
        let (mut ws, _) = tokio_tungstenite::connect_async(url).await.unwrap();
        ws.send(Message::Text(hello.to_string().into())).await.unwrap();
        Client { ws, state: State::default(), texts: Vec::new() }
    }

    async fn send(&mut self, v: Value) {
        self.ws.send(Message::Text(v.to_string().into())).await.unwrap();
    }

    /// Read for `secs`, applying frames and keeping text messages.
    async fn pump(&mut self, secs: f32) {
        let until = tokio::time::Instant::now() + Duration::from_secs_f32(secs);
        while let Ok(Some(Ok(m))) = tokio::time::timeout_at(until, self.ws.next()).await {
            match m {
                Message::Binary(b) => wire::decode(&mut self.state, &b).unwrap(),
                Message::Text(t) => self.texts.push(serde_json::from_str(&t).unwrap()),
                _ => {}
            }
        }
    }

    fn text(&self, kind: &str) -> Option<&Value> {
        self.texts.iter().rev().find(|v| v["t"] == kind)
    }

    fn me(&self) -> u8 {
        self.text("welcome").map_or(0, |w| w["you"].as_u64().unwrap_or(0) as u8)
    }

    fn player(&self, id: u8) -> Option<&wire::PlayerFrame> {
        self.state.players.iter().find(|p| p.id == id)
    }
}

fn hello(name: &str) -> Value {
    json!({ "t": "hello", "v": 1, "name": name, "color": 0x3366ff })
}

#[tokio::test]
async fn two_players_share_a_room_and_see_each_other_move() {
    let url = start(RoomConfig::default()).await;
    let mut a = Client::connect(&url, hello("ann")).await;
    a.pump(0.3).await;
    let mut b = Client::connect(&url, hello("bob")).await;
    b.pump(0.3).await;
    a.pump(0.1).await;

    let (ia, ib) = (a.me(), b.me());
    assert!(ia > 0 && ib > 0 && ia != ib);
    assert_eq!(a.text("welcome").unwrap()["room"], b.text("welcome").unwrap()["room"], "one room for both");
    // Ten in all; a bot making way for a human stays until its next death.
    let n = b.state.players.len();
    assert!((10..=12).contains(&n), "bots fill the arena to ten, {n}");

    let roster = b.text("roster").unwrap()["players"].as_array().unwrap().clone();
    let ann = roster.iter().find(|p| p["id"] == ia).unwrap();
    assert_eq!((ann["name"].as_str(), ann["bot"].as_bool()), (Some("ann"), Some(false)));

    let x0 = b.player(ia).unwrap().fields[0];
    a.send(json!({ "t": "in", "a": 0.0 })).await;
    a.pump(1.0).await;
    b.pump(0.2).await;
    let x1 = b.player(ia).unwrap().fields[0];
    assert!(x1 > x0 + 3.0, "bob sees ann moving right: {x0} -> {x1}");
    assert!(b.player(ia).unwrap().trail.len() >= 4 || b.player(ia).unwrap().fields[FIELD_ALIVE] < 0.5);

    a.send(json!({ "t": "ping", "c": 42.5 })).await;
    a.pump(0.2).await;
    assert_eq!(a.text("pong").unwrap()["c"], 42.5);
}

#[tokio::test]
async fn a_dropped_player_takes_its_seat_back() {
    let url = start(RoomConfig::default()).await;
    let mut a = Client::connect(&url, hello("ann")).await;
    a.pump(0.3).await;
    let welcome = a.text("welcome").unwrap().clone();
    let seat = a.me();
    drop(a);
    tokio::time::sleep(Duration::from_millis(200)).await;

    // A wrong secret is refused; the right one gets the same seat back.
    let mut bad = welcome["resume"].clone();
    bad["secret"] = json!(1);
    let mut c = Client::connect(&url, json!({ "t": "hello", "v": 1, "resume": bad })).await;
    c.pump(0.3).await;
    assert_eq!(c.text("error").unwrap()["code"], "no-seat");

    let mut r = Client::connect(&url, json!({ "t": "hello", "v": 1, "resume": welcome["resume"] })).await;
    r.pump(0.3).await;
    assert_eq!(r.me(), seat, "the same seat");
    assert!(r.state.players.iter().any(|p| p.id == seat), "and a keyframe to draw it from");
}

#[tokio::test]
async fn bad_hellos_are_refused() {
    let url = start(RoomConfig::default()).await;
    let mut old = Client::connect(&url, json!({ "t": "hello", "v": 999 })).await;
    old.pump(0.3).await;
    assert_eq!(old.text("error").unwrap()["code"], "version");
    let mut junk = Client::connect(&url, json!({ "t": "in", "a": 1 })).await;
    junk.pump(0.3).await;
    assert_eq!(junk.text("error").unwrap()["code"], "hello");
}

#[tokio::test]
async fn a_full_room_sends_the_next_player_to_another() {
    let cfg = RoomConfig { capacity: 2, ..RoomConfig::default() };
    let url = start(cfg).await;
    let mut rooms = Vec::new();
    let mut clients = Vec::new();
    for i in 0..3 {
        let mut c = Client::connect(&url, hello(&format!("p{i}"))).await;
        c.pump(0.2).await;
        rooms.push(c.text("welcome").unwrap()["room"].clone());
        clients.push(c);
    }
    assert_eq!(rooms[0], rooms[1]);
    assert_ne!(rooms[1], rooms[2]);
}

#[tokio::test]
async fn a_death_is_reported_and_graded_then_respawn_works() {
    let url = start(RoomConfig::default()).await;
    let mut a = Client::connect(&url, hello("ann")).await;
    a.pump(0.3).await;
    let me = a.me();
    // Leave home towards the middle, then a tight loop back across the
    // outgoing trail beyond the starting circle (radius 6): a self-crossing.
    let p = a.player(me).unwrap().fields;
    let out = (-p[1]).atan2(-p[0]);
    let quarter = std::f32::consts::FRAC_PI_2;
    for (turn, secs) in [(0.0, 1.6), (quarter, 0.6), (2.0 * quarter, 0.6), (3.0 * quarter, 1.2)] {
        a.send(json!({ "t": "in", "a": out + turn })).await;
        a.pump(secs).await;
    }
    a.pump(0.6).await;
    assert!(a.text("died").is_some(), "crossing its own trail ends the life");
    a.pump(0.5).await;
    let result = a.text("result").expect("a result follows a death");
    assert!(result["xpGained"].as_u64().unwrap() >= 10);
    assert_eq!(result["grades"]["league"].as_str().map(|s| !s.is_empty()), Some(true));

    a.pump(1.0).await;
    a.send(json!({ "t": "respawn" })).await;
    a.pump(0.4).await;
    assert!(a.player(me).unwrap().fields[FIELD_ALIVE] > 0.5, "respawned");
}

/// A burst of joiners fills rooms in turn instead of spilling into new ones:
/// a room counts its humans only on its next tick, so the lobby reserves seats.
#[tokio::test]
async fn a_burst_of_joiners_fills_rooms_in_turn() {
    let cfg = RoomConfig { capacity: 2, ..RoomConfig::default() };
    let url = start(cfg).await;
    let mut clients = Vec::new();
    for i in 0..6 {
        clients.push(Client::connect(&url, hello(&format!("p{i}"))).await);
    }
    let mut rooms = std::collections::BTreeSet::new();
    for c in &mut clients {
        c.pump(0.3).await;
        rooms.insert(c.text("welcome").unwrap()["room"].as_u64().unwrap());
    }
    assert_eq!(rooms.len(), 3, "six players, rooms of two: {rooms:?}");
}

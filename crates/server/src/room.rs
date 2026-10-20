//! One arena: a `GameEngine` stepped at a fixed rate on its own task, its
//! human seats, and the bots that fill the rest (when on). Everything that
//! touches the engine happens here, in tick order; connections only send
//! commands.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use paper_io_engine::GameEngine;
use tokio::sync::{mpsc, oneshot};

use crate::auth::{rand_u64, Player};
use crate::meta::Life;
use crate::protocol::{Resume, RosterEntry, ServerMsg, PROTOCOL};
use crate::store::{Record, Store};
use crate::wire::{self, State, FIELD_ALIVE};

/// Tunables for every room. `Default` is what production runs.
#[derive(Clone, Debug)]
pub struct RoomConfig {
    /// Players in the arena, humans and bots together.
    pub capacity: usize,
    /// Fill empty seats with bots. Off for now: humans only (ADR 132).
    pub bots: bool,
    pub tick_rate: u32,
    pub grid_size: u32,
    pub cell_size: f32,
    pub field_segments: u32,
    /// How long a dropped connection keeps its seat.
    pub hold: Duration,
    /// Shortest wait between a death and a respawn.
    pub respawn_delay: Duration,
    /// A room with no humans for this long closes.
    pub idle_close: Duration,
    /// Most steering messages a seat may send per second; extra are dropped.
    pub max_inputs_per_sec: u32,
}

impl Default for RoomConfig {
    fn default() -> Self {
        RoomConfig {
            capacity: 10,
            bots: false,
            tick_rate: 20,
            grid_size: paper_io_engine::DEFAULT_GRID_SIZE,
            cell_size: paper_io_engine::DEFAULT_CELL_SIZE,
            field_segments: 64,
            hold: Duration::from_secs(10),
            respawn_delay: Duration::from_secs(1),
            idle_close: Duration::from_secs(60),
            max_inputs_per_sec: 60,
        }
    }
}

/// What a connection's writer sends down the socket.
#[derive(Clone, Debug)]
pub enum Out {
    Binary(Bytes),
    Text(String),
}

/// Queued messages per connection: three seconds of frames. A client that
/// falls further behind than that loses its connection (and keeps its seat
/// for `hold`), rather than the room buffering without end.
pub const OUT_QUEUE: usize = 64;

#[derive(Clone)]
pub struct Joiner {
    pub player: Player,
    pub name: String,
    pub color: u32,
    pub record: Record,
}

#[derive(Debug, PartialEq)]
pub enum JoinError {
    Full,
    /// A resume for a seat that is gone, or with the wrong secret.
    NoSeat,
}

pub enum Cmd {
    Join { who: Joiner, out: mpsc::Sender<Out>, reply: oneshot::Sender<Result<u8, JoinError>> },
    Resume { resume: Resume, uid: String, out: mpsc::Sender<Out>, reply: oneshot::Sender<Result<u8, JoinError>> },
    Input { seat: u8, angle: f32 },
    Respawn { seat: u8 },
    /// The connection is gone; hold the seat for `hold`.
    Dropped { seat: u8 },
    /// A life's result came back from the store.
    Graded { seat: u8, record: Record },
}

/// What the lobby can see of a room without asking it.
pub struct RoomInfo {
    pub id: u32,
    pub humans: AtomicUsize,
    /// Sum of the seated humans' ratings, for matchmaking by average.
    pub mmr_sum: AtomicI64,
    pub closed: AtomicBool,
    /// What a tick costs, simulation and encoding, in microseconds: a moving
    /// average, for `/metrics`.
    pub tick_us: AtomicU64,
    /// Joins the lobby has sent that the room has not answered yet. A room
    /// counts its humans only on its next tick, so without this a burst of
    /// joiners all see the same free seats.
    pub reserved: AtomicUsize,
}

impl RoomInfo {
    pub fn new(id: u32) -> Self {
        RoomInfo {
            id,
            humans: AtomicUsize::new(0),
            mmr_sum: AtomicI64::new(0),
            closed: AtomicBool::new(false),
            tick_us: AtomicU64::new(0),
            reserved: AtomicUsize::new(0),
        }
    }

    /// Humans seated or on their way.
    pub fn taken(&self) -> usize {
        self.humans.load(Ordering::Relaxed) + self.reserved.load(Ordering::Relaxed)
    }

    pub fn avg_mmr(&self) -> Option<i32> {
        let n = self.humans.load(Ordering::Relaxed) as i64;
        (n > 0).then(|| (self.mmr_sum.load(Ordering::Relaxed) / n) as i32)
    }
}

#[derive(Clone)]
pub struct RoomHandle {
    pub tx: mpsc::Sender<Cmd>,
    pub info: Arc<RoomInfo>,
}

struct Seat {
    player: Player,
    name: String,
    color: u32,
    record: Record,
    secret: u64,
    out: Option<mpsc::Sender<Out>>,
    dropped_at: Option<Instant>,
    keyframe: bool,
    alive: bool,
    died_at: Option<Instant>,
    life: Life,
    born: Instant,
    inputs: u32,
    inputs_window: Instant,
}

/// Bot names: shared by every client, so everyone sees the same ones.
const BOT_NAMES: [&str; 24] = [
    "ziggy", "mango", "pixel", "nova", "biscuit", "rocket", "pepper", "comet", "noodle", "blaze", "otter", "kiwi",
    "turbo", "maple", "echo", "sprout", "fizz", "dash", "pebble", "zest", "orbit", "taco", "bolt", "juno",
];

pub struct Room {
    cfg: RoomConfig,
    info: Arc<RoomInfo>,
    store: Arc<dyn Store>,
    tx: mpsc::Sender<Cmd>,
    engine: GameEngine,
    seats: HashMap<u8, Seat>,
    /// Bots that leave at their next death, to make room for a human.
    retiring: Vec<u8>,
    prev: State,
    now: State,
    tick: u32,
    frame: Vec<u8>,
    roster_changed: bool,
    empty_since: Option<Instant>,
}

impl Room {
    /// Start a room on its own task.
    pub fn spawn(id: u32, cfg: RoomConfig, store: Arc<dyn Store>) -> RoomHandle {
        let (tx, rx) = mpsc::channel(1024);
        let info = Arc::new(RoomInfo::new(id));
        let room = Room::new(cfg, info.clone(), store, tx.clone());
        tokio::spawn(room.run(rx));
        RoomHandle { tx, info }
    }

    fn new(cfg: RoomConfig, info: Arc<RoomInfo>, store: Arc<dyn Store>, tx: mpsc::Sender<Cmd>) -> Self {
        let mut engine = GameEngine::new(cfg.grid_size, cfg.cell_size);
        engine.set_field_circle(cfg.field_segments);
        // The engine always starts with a human in the first slot; a room
        // seats its own, so that one goes, and bots (if on) fill the arena.
        engine.remove_player(1);
        for _ in 0..if cfg.bots { cfg.capacity } else { 0 } {
            engine.add_bot();
        }
        Room {
            cfg,
            info,
            store,
            tx,
            engine,
            seats: HashMap::new(),
            retiring: Vec::new(),
            prev: State::default(),
            now: State::default(),
            tick: 0,
            frame: Vec::new(),
            roster_changed: true,
            empty_since: Some(Instant::now()),
        }
    }

    async fn run(mut self, mut rx: mpsc::Receiver<Cmd>) {
        let dt = 1.0 / self.cfg.tick_rate as f32;
        let mut interval = tokio::time::interval(Duration::from_secs_f32(dt));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            interval.tick().await;
            while let Ok(cmd) = rx.try_recv() {
                self.handle(cmd);
            }
            if self.step(dt) {
                break;
            }
        }
        self.info.closed.store(true, Ordering::Relaxed);
        // Commands still queued are answered by the dropped receiver: a
        // joiner's reply channel closes and the lobby tries another room.
    }

    fn handle(&mut self, cmd: Cmd) {
        match cmd {
            Cmd::Join { who, out, reply } => {
                let _ = reply.send(self.join(who, out));
            }
            Cmd::Resume { resume, uid, out, reply } => {
                let _ = reply.send(self.resume(resume, &uid, out));
            }
            Cmd::Input { seat, angle } => {
                let Some(s) = self.seats.get_mut(&seat) else { return };
                if s.inputs_window.elapsed() >= Duration::from_secs(1) {
                    s.inputs_window = Instant::now();
                    s.inputs = 0;
                }
                s.inputs += 1;
                if s.inputs <= self.cfg.max_inputs_per_sec {
                    self.engine.set_target_angle_for(seat, angle);
                }
            }
            Cmd::Respawn { seat } => {
                let ready = self
                    .seats
                    .get(&seat)
                    .is_some_and(|s| !s.alive && s.died_at.is_none_or(|t| t.elapsed() >= self.cfg.respawn_delay));
                if ready && self.engine.respawn_player(seat) {
                    if let Some(s) = self.seats.get_mut(&seat) {
                        s.alive = true;
                        s.died_at = None;
                        s.life = Life::default();
                        s.born = Instant::now();
                    }
                }
            }
            Cmd::Dropped { seat } => {
                if let Some(s) = self.seats.get_mut(&seat) {
                    s.out = None;
                    s.dropped_at = Some(Instant::now());
                }
            }
            Cmd::Graded { seat, record } => {
                if let Some(s) = self.seats.get_mut(&seat) {
                    self.info.mmr_sum.fetch_add((record.mmr - s.record.mmr) as i64, Ordering::Relaxed);
                    s.record = record;
                }
            }
        }
    }

    fn humans(&self) -> usize {
        self.seats.len()
    }

    fn join(&mut self, who: Joiner, out: mpsc::Sender<Out>) -> Result<u8, JoinError> {
        if self.humans() >= self.cfg.capacity {
            return Err(JoinError::Full);
        }
        // Make room: a dead bot goes now; otherwise the next bot to die.
        let bots: Vec<u8> = self.bot_ids().into_iter().filter(|id| !self.retiring.contains(id)).collect();
        let players = self.engine.player_count() as usize - self.retiring.len();
        if players >= self.cfg.capacity {
            match bots.iter().find(|&&id| !self.engine.player_alive(id)) {
                Some(&dead) => self.engine.remove_player(dead),
                None => {
                    if let Some(&bot) = bots.last() {
                        self.retiring.push(bot);
                    }
                }
            }
        }
        let seat = self.engine.add_human();
        if seat == 0 {
            return Err(JoinError::Full);
        }
        let now = Instant::now();
        let s = Seat {
            player: who.player,
            name: clean_name(&who.name),
            color: who.color & 0xff_ffff,
            record: who.record,
            secret: rand_u64(),
            out: Some(out),
            dropped_at: None,
            keyframe: true,
            alive: true,
            died_at: None,
            life: Life::default(),
            born: now,
            inputs: 0,
            inputs_window: now,
        };
        self.info.humans.fetch_add(1, Ordering::Relaxed);
        self.info.mmr_sum.fetch_add(s.record.mmr as i64, Ordering::Relaxed);
        self.seats.insert(seat, s);
        self.empty_since = None;
        self.roster_changed = true;
        self.welcome(seat);
        Ok(seat)
    }

    fn resume(&mut self, resume: Resume, uid: &str, out: mpsc::Sender<Out>) -> Result<u8, JoinError> {
        let Some(s) = self.seats.get_mut(&resume.seat) else {
            return Err(JoinError::NoSeat);
        };
        // The secret proves the seat. A signed-in player must also be the
        // same account; a guest's id is new on every connection, so for a
        // guest the secret is all there is.
        if s.secret != resume.secret || (!s.player.guest && s.player.uid != uid) {
            return Err(JoinError::NoSeat);
        }
        s.out = Some(out);
        s.dropped_at = None;
        s.keyframe = true;
        self.roster_changed = true;
        self.welcome(resume.seat);
        Ok(resume.seat)
    }

    fn welcome(&mut self, seat: u8) {
        let Some(s) = self.seats.get(&seat) else { return };
        let msg = ServerMsg::Welcome {
            v: PROTOCOL,
            you: seat,
            room: self.info.id,
            grid_size: self.engine.grid.size,
            cell_size: self.engine.grid.cell_size,
            field: self.engine.field.points.iter().flat_map(|p| [p[0], p[1]]).collect(),
            tick_rate: self.cfg.tick_rate,
            resume: Resume { room: self.info.id, seat, secret: s.secret },
            grades: s.record.grades(),
        };
        send_text(s, &msg);
    }

    fn bot_ids(&self) -> Vec<u8> {
        self.engine.player_ids().into_iter().filter(|id| !self.seats.contains_key(id)).collect()
    }

    fn leave(&mut self, seat: u8) {
        let Some(s) = self.seats.remove(&seat) else { return };
        self.info.humans.fetch_sub(1, Ordering::Relaxed);
        self.info.mmr_sum.fetch_sub(s.record.mmr as i64, Ordering::Relaxed);
        self.engine.remove_player(seat);
        if self.cfg.bots && (self.engine.player_count() as usize) < self.cfg.capacity {
            self.engine.add_bot();
        }
        self.roster_changed = true;
        if self.seats.is_empty() {
            self.empty_since = Some(Instant::now());
        }
    }

    /// One tick. True when the room should close.
    fn step(&mut self, dt: f32) -> bool {
        let started = Instant::now();
        self.engine.tick(dt);
        self.tick = self.tick.wrapping_add(1);

        let held: Vec<u8> = self
            .seats
            .iter()
            .filter(|(_, s)| s.dropped_at.is_some_and(|t| t.elapsed() >= self.cfg.hold))
            .map(|(&id, _)| id)
            .collect();
        for seat in held {
            self.leave(seat);
        }

        let retired: Vec<u8> = self.retiring.iter().copied().filter(|&id| !self.engine.player_alive(id)).collect();
        for bot in retired {
            self.engine.remove_player(bot);
            self.retiring.retain(|&b| b != bot);
            self.roster_changed = true;
        }

        self.now.read(&mut self.engine, self.tick);
        self.track_lives();

        if self.roster_changed {
            self.roster_changed = false;
            let roster = self.roster();
            for s in self.seats.values() {
                send_text(s, &roster);
            }
        }

        wire::encode(&self.prev, &self.now, wire::DELTA, &mut self.frame);
        let delta = Bytes::copy_from_slice(&self.frame);
        let mut keyframe: Option<Bytes> = None;
        let mut slow = Vec::new();
        for (&id, s) in self.seats.iter_mut() {
            let Some(out) = &s.out else { continue };
            let bytes = if s.keyframe {
                s.keyframe = false;
                keyframe
                    .get_or_insert_with(|| {
                        let mut buf = Vec::new();
                        wire::encode(&State::default(), &self.now, wire::KEYFRAME, &mut buf);
                        Bytes::from(buf)
                    })
                    .clone()
            } else {
                delta.clone()
            };
            if out.try_send(Out::Binary(bytes)).is_err() {
                slow.push(id);
            }
        }
        for id in slow {
            self.handle(Cmd::Dropped { seat: id });
        }
        std::mem::swap(&mut self.prev, &mut self.now);
        self.now.clone_from(&self.prev);

        let us = started.elapsed().as_micros() as u64;
        let avg = self.info.tick_us.load(Ordering::Relaxed);
        self.info.tick_us.store(if avg == 0 { us } else { (avg * 15 + us) / 16 }, Ordering::Relaxed);

        self.empty_since.is_some_and(|t| t.elapsed() >= self.cfg.idle_close)
    }

    /// Follow each seat's life: its best share and kills while alive, and
    /// on the tick it ends, the news and its result.
    fn track_lives(&mut self) {
        for p in &self.now.players {
            let Some(s) = self.seats.get_mut(&p.id) else { continue };
            let alive = p.fields[FIELD_ALIVE] > 0.5;
            if alive {
                s.life.peak_share = s.life.peak_share.max(p.fields[wire::FIELD_ZONE_SHARE]);
                s.life.kills = s.life.kills.max(p.kills.len() as u32);
            }
            if s.alive && !alive {
                s.alive = false;
                s.died_at = Some(Instant::now());
                s.life.seconds = s.born.elapsed().as_secs_f32();
                send_text(s, &ServerMsg::Died { by: self.engine.killed_by(p.id) });
                grade(self.store.clone(), self.tx.clone(), p.id, s);
            }
        }
    }

    fn roster(&self) -> ServerMsg {
        let players = self
            .now
            .players
            .iter()
            .map(|p| match self.seats.get(&p.id) {
                Some(s) => RosterEntry { id: p.id, name: s.name.clone(), color: s.color, bot: false },
                None => RosterEntry {
                    id: p.id,
                    name: BOT_NAMES[p.id as usize % BOT_NAMES.len()].to_string(),
                    color: 0,
                    bot: true,
                },
            })
            .collect();
        ServerMsg::Roster { players }
    }
}

/// Work out and save a life's result off the room's task, then tell the
/// player and the room.
fn grade(store: Arc<dyn Store>, room: mpsc::Sender<Cmd>, seat: u8, s: &Seat) {
    let (record, gained) = s.record.after(s.life);
    let uid = s.player.uid.clone();
    let name = s.name.clone();
    let guest = s.player.guest;
    let out = s.out.clone();
    tokio::spawn(async move {
        // A guest has no account to keep grades on.
        if !guest {
            store.save(&uid, &name, record).await;
        }
        let _ = room.send(Cmd::Graded { seat, record }).await;
        if let Some(out) = out {
            let msg = ServerMsg::Result { xp_gained: gained, grades: record.grades() };
            if let Ok(text) = serde_json::to_string(&msg) {
                let _ = out.try_send(Out::Text(text));
            }
        }
    });
}

fn send_text(s: &Seat, msg: &ServerMsg) {
    let Some(out) = &s.out else { return };
    if let Ok(text) = serde_json::to_string(msg) {
        let _ = out.try_send(Out::Text(text));
    }
}

/// A shown name: printable, trimmed, at most 16 characters; "player" if
/// nothing is left.
fn clean_name(name: &str) -> String {
    let s: String = name.chars().filter(|c| !c.is_control()).take(16).collect();
    let s = s.trim();
    if s.is_empty() { "player".to_string() } else { s.to_string() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::MemoryStore;

    fn room(cfg: RoomConfig) -> (Room, mpsc::Receiver<Cmd>) {
        let (tx, rx) = mpsc::channel(64);
        let info = Arc::new(RoomInfo::new(1));
        (Room::new(cfg, info, Arc::new(MemoryStore::default()), tx), rx)
    }

    fn joiner(uid: &str) -> Joiner {
        Joiner {
            player: Player { uid: uid.into(), guest: true },
            name: "  ann\u{7}ie  ".into(),
            color: 0x12ff_00ff,
            record: Record::default(),
        }
    }

    #[tokio::test]
    async fn bots_make_room_for_humans_and_come_back_when_they_go() {
        let (mut room, _rx) = room(RoomConfig { bots: true, ..RoomConfig::default() });
        room.step(0.05);
        assert_eq!(room.engine.player_count(), 10);
        let (out, mut client) = mpsc::channel(OUT_QUEUE);
        let seat = room.join(joiner("a"), out).unwrap();
        // Welcome first, with the seat, then the roster and a keyframe.
        let Some(Out::Text(w)) = client.recv().await else { panic!("no welcome") };
        assert!(w.contains("\"t\":\"welcome\"") && w.contains(&format!("\"you\":{seat}")));
        for _ in 0..200 {
            room.step(0.05);
        }
        let mut saw_keyframe = false;
        while let Ok(m) = client.try_recv() {
            if let Out::Binary(b) = m {
                saw_keyframe |= b[0] == wire::KEYFRAME;
            }
        }
        assert!(saw_keyframe);
        assert!(room.engine.player_count() as usize <= 11, "at most one bot over while one retires");
        room.leave(seat);
        room.step(0.05);
        assert_eq!(room.engine.player_count(), 10);
        assert!(room.seats.is_empty());
    }

    #[test]
    fn names_are_cleaned() {
        assert_eq!(clean_name("  ann\u{7}ie  "), "annie");
        assert_eq!(clean_name("\n\t"), "player");
        assert_eq!(clean_name("abcdefghijklmnopqrstuvwxyz").len(), 16);
    }
}

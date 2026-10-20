//! Matchmaking: which room a player goes to. Rooms are always playable
//! (bots fill them), so nobody waits in a queue: a player goes into the
//! busiest room near their rating, or a new one.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use tokio::sync::{mpsc, oneshot};

use crate::protocol::Resume;
use crate::room::{Cmd, JoinError, Joiner, Out, Room, RoomConfig, RoomHandle};
use crate::store::Store;

/// A room whose average rating is further than this from the player's is
/// not a match; one with nobody human in it always is.
pub const MMR_BAND: i32 = 400;

pub struct Lobby {
    cfg: RoomConfig,
    store: Arc<dyn Store>,
    rooms: Mutex<Vec<RoomHandle>>,
    next_id: AtomicU32,
    /// Held while a room is picked and a seat in it reserved.
    picking: Mutex<()>,
}

impl Lobby {
    pub fn new(cfg: RoomConfig, store: Arc<dyn Store>) -> Self {
        Lobby { cfg, store, rooms: Mutex::new(Vec::new()), next_id: AtomicU32::new(1), picking: Mutex::new(()) }
    }

    pub fn store(&self) -> Arc<dyn Store> {
        self.store.clone()
    }

    /// Open rooms and the humans in them.
    pub fn stats(&self) -> (usize, usize) {
        let rooms = self.live_rooms();
        let humans = rooms.iter().map(|r| r.info.humans.load(Ordering::Relaxed)).sum();
        (rooms.len(), humans)
    }

    /// The costliest room's average tick, microseconds.
    pub fn max_tick_us(&self) -> u64 {
        self.live_rooms().iter().map(|r| r.info.tick_us.load(Ordering::Relaxed)).max().unwrap_or(0)
    }

    fn live_rooms(&self) -> Vec<RoomHandle> {
        let Ok(mut rooms) = self.rooms.lock() else { return Vec::new() };
        rooms.retain(|r| !r.info.closed.load(Ordering::Relaxed));
        rooms.clone()
    }

    /// The best open room for a player rated `mmr`, if any.
    fn pick(&self, mmr: i32, skip: &[u32]) -> Option<RoomHandle> {
        self.live_rooms()
            .into_iter()
            .filter(|r| !skip.contains(&r.info.id))
            .filter(|r| r.info.taken() < self.cfg.capacity)
            .filter(|r| r.info.avg_mmr().is_none_or(|avg| (avg - mmr).abs() <= MMR_BAND))
            .max_by_key(|r| {
                let humans = r.info.taken();
                let distance = r.info.avg_mmr().map_or(0, |avg| (avg - mmr).abs());
                (humans, -distance)
            })
    }

    fn open(&self) -> RoomHandle {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let room = Room::spawn(id, self.cfg.clone(), self.store.clone());
        if let Ok(mut rooms) = self.rooms.lock() {
            rooms.push(room.clone());
        }
        room
    }

    /// Seat a player. A room may fill or close between the pick and the
    /// join; then the next one is tried, and finally a new one.
    pub async fn join(&self, who: Joiner, out: mpsc::Sender<Out>) -> Result<(RoomHandle, u8), JoinError> {
        let mmr = who.record.mmr;
        let mut tried = Vec::new();
        for _ in 0..4 {
            let room = {
                // Pick and reserve together, so two joiners never both take
                // a room's last seat.
                let _picking = self.picking.lock();
                let room = self.pick(mmr, &tried).unwrap_or_else(|| self.open());
                room.info.reserved.fetch_add(1, Ordering::Relaxed);
                room
            };
            tried.push(room.info.id);
            let (reply, answer) = oneshot::channel();
            let sent = room.tx.send(Cmd::Join { who: who.clone(), out: out.clone(), reply }).await;
            let answer = if sent.is_ok() { answer.await.ok() } else { None };
            room.info.reserved.fetch_sub(1, Ordering::Relaxed);
            match answer {
                Some(Ok(seat)) => return Ok((room, seat)),
                // Full after all, or closed meanwhile: the next room.
                Some(Err(JoinError::Full)) | None => continue,
                Some(Err(e)) => return Err(e),
            }
        }
        Err(JoinError::Full)
    }

    /// Take back a seat held after a dropped connection.
    pub async fn resume(&self, resume: Resume, uid: String, out: mpsc::Sender<Out>) -> Result<(RoomHandle, u8), JoinError> {
        let room = self.live_rooms().into_iter().find(|r| r.info.id == resume.room).ok_or(JoinError::NoSeat)?;
        let (reply, answer) = oneshot::channel();
        room.tx.send(Cmd::Resume { resume, uid, out, reply }).await.map_err(|_| JoinError::NoSeat)?;
        let seat = answer.await.map_err(|_| JoinError::NoSeat)??;
        Ok((room, seat))
    }
}

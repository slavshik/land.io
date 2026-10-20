//! Where grades are kept. The server is their only writer: a life's result
//! is worked out here (`meta.rs`) and saved, then sent to the player.

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Mutex;

use crate::meta::{self, Life};
use crate::protocol::Grades;

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// A player's stored grades: XP, rating and the season the rating is for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Record {
    pub xp: u64,
    pub mmr: i32,
    pub season: u32,
}

impl Default for Record {
    fn default() -> Self {
        Record { xp: 0, mmr: meta::START_MMR, season: 0 }
    }
}

impl Record {
    /// This record as of `season`: a rating from an older season is pulled
    /// halfway back to the start once, on first sight in the new one.
    pub fn in_season(self, season: u32) -> Record {
        if self.season == season {
            return self;
        }
        let mmr = if self.season == 0 { self.mmr } else { meta::season_reset(self.mmr) };
        Record { mmr, season, ..self }
    }

    /// The record after `life`, and the XP it earned.
    pub fn after(self, life: Life) -> (Record, u32) {
        let gained = meta::life_xp(life);
        (Record { xp: self.xp + gained as u64, mmr: meta::rate(self.mmr, life), season: self.season }, gained)
    }

    pub fn grades(self) -> Grades {
        meta::grades(self.xp, self.mmr, self.season)
    }
}

pub trait Store: Send + Sync {
    fn load<'a>(&'a self, uid: &'a str) -> BoxFuture<'a, Record>;
    /// Keep `record`; `name` goes with it into the season's standings.
    fn save<'a>(&'a self, uid: &'a str, name: &'a str, record: Record) -> BoxFuture<'a, ()>;
}

/// Grades in memory only: guests, local play and tests. Lost on restart.
#[derive(Default)]
pub struct MemoryStore {
    records: Mutex<HashMap<String, Record>>,
}

impl Store for MemoryStore {
    fn load<'a>(&'a self, uid: &'a str) -> BoxFuture<'a, Record> {
        let r = self.records.lock().ok().and_then(|m| m.get(uid).copied()).unwrap_or_default();
        Box::pin(async move { r })
    }

    fn save<'a>(&'a self, uid: &'a str, _name: &'a str, record: Record) -> BoxFuture<'a, ()> {
        if let Ok(mut m) = self.records.lock() {
            m.insert(uid.to_string(), record);
        }
        Box::pin(async {})
    }
}

/// The store the environment asks for: Firestore with a service account (or
/// its emulator), else memory.
pub fn from_env() -> std::sync::Arc<dyn Store> {
    match crate::firestore::FirestoreStore::from_env() {
        Some(f) => {
            tracing::info!("grades kept in Firestore");
            std::sync::Arc::new(f)
        }
        None => {
            tracing::info!("grades kept in memory only");
            std::sync::Arc::new(MemoryStore::default())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_season_halves_the_rating_once() {
        let r = Record { xp: 500, mmr: 1400, season: 3 };
        let next = r.in_season(4);
        assert_eq!(next, Record { xp: 500, mmr: 1200, season: 4 });
        assert_eq!(next.in_season(4), next);
        // A fresh record is not reset, only stamped.
        assert_eq!(Record::default().in_season(4).mmr, meta::START_MMR);
    }
}

//! Control messages: JSON text frames both ways. Game state goes the other
//! way as binary frames (`wire.rs`). The web client's copy of these shapes is
//! `web/src/core/net/protocol.ts`.

use serde::{Deserialize, Serialize};

/// Bumped when either side's messages change incompatibly.
pub const PROTOCOL: u32 = 1;

#[derive(Debug, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum ClientMsg {
    /// First message on a connection.
    Hello {
        v: u32,
        /// A Firebase ID token; may be absent when the server lets guests in.
        #[serde(default)]
        token: Option<String>,
        #[serde(default)]
        name: String,
        /// The player's look colour, `0xRRGGBB`.
        #[serde(default)]
        color: u32,
        /// Take back a seat held after a dropped connection.
        #[serde(default)]
        resume: Option<Resume>,
    },
    /// Steer: the target heading in radians.
    In { a: f32 },
    /// Come back after a death.
    Respawn,
    Ping { c: f64 },
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Resume {
    pub room: u32,
    pub seat: u8,
    pub secret: u64,
}

#[derive(Debug, Serialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum ServerMsg {
    #[serde(rename_all = "camelCase")]
    Welcome {
        v: u32,
        you: u8,
        room: u32,
        grid_size: u32,
        cell_size: f32,
        /// The field outline, flat `x, y` pairs.
        field: Vec<f32>,
        tick_rate: u32,
        /// What to send in `Hello::resume` to take this seat back.
        resume: Resume,
        /// The player's grades as the server has them.
        grades: Grades,
    },
    Roster { players: Vec<RosterEntry> },
    /// The player's life ended; `by` is the killer's id, 0 for its own doing.
    Died { by: u8 },
    /// What that life earned, once the server has worked it out.
    #[serde(rename_all = "camelCase")]
    Result {
        xp_gained: u32,
        grades: Grades,
    },
    Pong { c: f64 },
    Error { code: String },
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct RosterEntry {
    pub id: u8,
    pub name: String,
    pub color: u32,
    pub bot: bool,
}

/// Account level and league, as shown to the player (`meta.rs`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Grades {
    pub xp: u64,
    pub level: u32,
    pub mmr: i32,
    pub league: String,
    pub season: u32,
}

//! The Land.io game server: rooms running the shared Rust engine (ADR 5),
//! reached over a WebSocket. See docs/adr/0128.

pub mod auth;
pub mod firestore;
pub mod lobby;
pub mod meta;
pub mod protocol;
pub mod room;
pub mod server;
pub mod store;
pub mod wire;

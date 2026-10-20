//! Engine behaviour tests, one module per rule. Each module starts with
//! `use super::*;`, which brings in the engine and the prelude below.

// A prelude shared by the modules below: each uses part of it, none all.
#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
use crate::bot::BotAI;
#[allow(unused_imports)]
use crate::field::EDGE_MARGIN;
#[allow(unused_imports)]
use crate::territory::zone::Zone;
#[allow(unused_imports)]
use hecs::Entity;

mod autoplay;
mod body;
mod collectible;
mod concave;
mod dead_human;
mod field;
mod kill;
mod level;
mod level_fields;
mod resync;
mod revive;
mod seats;
mod share;
mod spawn;
mod tick_dt;

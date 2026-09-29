//! Territory: the ground players hold and the trails they lay to take more.
//! `zone` is a player's polygon, `trail` the line it lays outside it, and
//! `grid` the per-cell index of owners and trail segments both are looked up
//! by.

pub mod grid;
pub mod trail;
pub mod zone;

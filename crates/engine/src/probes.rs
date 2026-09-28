//! Diagnostic harnesses, compiled for tests only. Most are `#[ignore]`d and
//! print measurements instead of asserting them; run one with
//! `cargo test -p paper-io-engine --release <name> -- --ignored --nocapture`.

mod bot_quality;
mod groove;
mod perf;
mod trail_overlap;
pub(crate) mod zone_overlap;
mod zone_size;

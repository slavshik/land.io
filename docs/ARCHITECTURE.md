# Architecture

See CLAUDE.md for the overview. This file has implementation details.

## Data Flow Per Frame
```
Input → JS captures direction change
  → engine.set_direction(player_id, direction)
  → engine.tick(dt)
    └─ Rust: move players → update trails → check collisions → union/cut zones → bot AI → write RenderBuffer
  → JS reads RenderBuffer (zero-copy Float32Array views)
  → Canvas2D render
  → Process events (kills → particles, sounds)
```

## Rust→JS API
```rust
fn new_game(grid_size: u32, max_players: u8) -> GameEngine
fn tick(engine, dt_ms: f32) -> u32  // returns event count
fn set_direction(engine, player_id: u8, dir: u8)
fn add_player(engine, is_bot: bool) -> u8
fn remove_player(engine, player_id: u8)
// Pointer accessors for zero-copy reads
fn grid_owners_ptr(engine) -> *const u8
fn positions_ptr(engine) -> *const f32
fn trail_points_ptr(engine, player_id) -> *const f32
fn scores_ptr(engine) -> *const f32
fn events_ptr(engine) -> *const u32
```

## Grid Memory Layout
- Flat `u8` array, size `N*N`
- Index: `row * N + col`
- Value: `0` = unclaimed, `1..MAX_PLAYERS` = owner_id

## RenderBuffer
Pre-allocated flat arrays in WASM linear memory. JS creates typed array views once, reads every frame.

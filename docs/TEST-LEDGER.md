# Rust Engine Test Guide & Ledger

Reference and conventions for unit and integration testing in `crates/engine/`.

## Testing Conventions
1. **Float Comparisons:** Always compare with epsilon helper (`assert_approx_eq!` or `abs() < 1e-4`), never direct equality `==`.
2. **Behavioral Naming:** Name tests after the concrete invariant or rule tested (e.g. `union_keeps_winding_when_trail_reenters`), not function names.
3. **Degenerate Edge Cases:** Cover empty polygons, collinear runs, zero-length segments, duplicate vertices, NaN guards, and points exactly on polygon boundaries.
4. **No Unwraps in Simulation:** Tests may unwrap; simulation engine code must handle `Option`/`Result` explicitly.

## Execution
```sh
# Run all engine tests
make test-rust

# Run a single test
cargo test -p paper-io-engine <test_name>
```

## Module Coverage Summary
All foundational simulation modules are covered by the engine test suite (314+ passing tests):

| Module | Tested Capabilities & Invariants |
|---|---|
| `geometry.rs` | Shoelace polygon area, collinear segments (`on_segment_loose`), PTI intersection ordering (`find_all_pti`), polygon trail cuts, shoelace winding, edge projections. |
| `territory/zone.rs` | Polygon-trail union, grid cell stamping, containment testing (`contains_point`), zone cutting on foreign trail crossings, area calculation. |
| `territory/trail.rs` | Collinear waypoint merge optimization, head-tail self-intersection, segment intersection detection, buffer serialization. |
| `territory/grid.rs` | DDA ray/line rasterization (`get_cells_line`), open cell spawn placement, spatial trail indexing, cell coordinate conversions. |
| `engine/movement.rs` | Solid disc pushing (equal mass), sliding wall contact on convex field boundary. |
| `engine/trail_hits.rs` | Thick trail collision checks, kill attribution, grace period mechanics. |
| `engine/collectibles.rs` | Skull drops on death, coin spill on kill (15% grid footprint), touch & polygon enclosure pickups. |
| `bot.rs` | Waypoint loop navigation, 2D raycast trail hunting, home retreat race condition checks. |

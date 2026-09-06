# Decision Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-03-05 | Rust WASM core + JS renderer | Heavy math in Rust (grid, collision, territory, AI), JS only renders. Zero-copy via shared memory. |
| 2026-03-05 | Canvas2D over WebGL | 2D game, battery-efficient, simpler, smaller bundle |
| 2026-03-05 | Vite + wasm-pack | Modern toolchain, fast dev, native WASM support |
| 2026-03-05 | Shared Rust core for client + server | Same logic everywhere, no desync, server can run native Rust |
| 2026-03-05 | Three.js over Canvas2D | Switching to 3D rendering to match legacy BabylonJS look. Three.js is lightweight, well-supported, and enables isometric camera + 3D meshes for player/trail/zones. |
| 2026-03-07 | Zone = polygon + grid cells | Zone has TWO representations: smooth polygon boundary (for rendering) and grid cell ownership (for fast O(1) spatial queries). Polygon from trail points gives smooth boundaries like original game. Grid cells kept for is_in_own_zone checks. |
| 2026-03-07 | unionPolygonAndTrail ported from legacy | Core territory capture algorithm ported from legacy Geometry.ts. Trail exit/entry points on polygon boundary determine which side to keep (player head must be inside). |
| 2026-03-07 | Rich Cell struct (cell.rs) added | Prepares for cell-centric game loop with zones/players/trailRanges per cell. Not wired into game loop yet — needed for multiplayer collision detection. |
| 2026-03-07 | Zone polygon exported to JS via render_buffer | Zone polygon points sent as flat f32 array. JS creates THREE.ShapeGeometry for smooth filled polygon mesh instead of grid-aligned instanced quads. |
| 2026-03-07 | Polygon-based capture replaces flood fill | Replaced O(grid²) border flood fill with polygon union approach matching legacy architecture. Trail exit/entry points computed as exact segment-polygon intersections. capture_territory now: (1) union zone polygon with trail, (2) clear+restamp grid cells from polygon bbox via point-in-polygon. Cell-size independent. |
| 2026-03-09 | ECS architecture: hecs (Rust) + bitecs (JS) | Migrated from flat Vec<Player>/Vec<Zone> to hecs::World with component-based entities. Rust components: Transform, Steering, PlayerState, Trail, Zone + markers (HumanPlayer, BotPlayer). JS components: Position, Rotation, PlayerData, TrailState, ZoneState, CameraTarget. Mirrors legacy GameCharacter component pattern (Movement, Trail, Zone components). Enables entity lifecycle, query-based iteration, and easy extension (powerups, effects). WASM bridge unchanged (flat buffers, zero-copy). |
| 2026-03-11 | Zone cuts use legacy parity + grid transfer | Ported legacy cut behavior details (inside-endpoint handling, stable trail-order pairing) and switched zone-change detection to geometric comparison, not vertex-count-only. On cut, victim grid ownership is rebuilt and transferred overlap is explicitly stamped to capturer, then dirty flags force zone mesh rebuilds on web side. |
| 2026-09-07 | Centralize assistant guidance in AGENTS.md and verification in Make targets | Prevent contradictory assistant instructions; make local setup and CI checks repeatable with locked dependencies. Document the current worker/Three.js runtime and uncovered Rust test surface. |

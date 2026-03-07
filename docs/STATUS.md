# Project Status

## Current Phase: 1 — Zones (Polygon Boundaries)

### Done
- [x] Project scaffolded (Rust workspace + Vite frontend)
- [x] CLAUDE.md created
- [x] Architecture planned (DEV.md)
- [x] Grid system (grid.rs)
- [x] Player movement (free angle, smooth rotation)
- [x] Trail tracking (waypoints, collinear optimization, self-intersection)
- [x] Territory capture — Phase 1 (flood fill)
- [x] Three.js renderer (player cube, trail ribbon, zone)
- [x] Joystick input
- [x] Follow camera
- [x] **Zones Phase 2 — Polygon boundaries**
  - [x] geometry.rs: point_in_polygon, polygon_area, circle_path, union_polygon_and_trail, cut_trail_from_polygon
  - [x] zone.rs: Zone struct with polygon boundary + grid cell sync
  - [x] cell.rs: Rich Cell struct (zones/players/trail_ranges)
  - [x] Initial zone = tessellated circle (16 segments)
  - [x] Territory capture uses polygon union (trail points become zone boundary)
  - [x] Zone polygon exported to JS via render_buffer
  - [x] JS renders filled polygon (THREE.ShapeGeometry) — smooth boundaries

### Up Next
- [ ] Cell-centric game loop (process only active cells)
- [ ] Cut other player zones on capture (cutTrailFromPolygon)
- [ ] Multiple players / bots
- [ ] Collision detection (head-on, trail crossing)
- [ ] Bot AI (expand/return/hunt)

### Blockers
None

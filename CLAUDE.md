# CLAUDE.md — Paper.io Project Guide

## What is this?
Paper.io-style territorial conquest game. Rust WASM core handles all game logic, JS/TS handles rendering only.

## Architecture
- **Rust (WASM):** ALL game logic — grid, trails, zones, collisions, AI, physics
- **TypeScript:** Canvas2D renderer, input, UI, audio, platform SDKs
- **Zero-copy bridge:** Rust writes to flat arrays in WASM linear memory, JS reads via typed array views

See `docs/ARCHITECTURE.md` for detailed diagrams and data flow.

## Project Structure
```
paper-io/
├── Cargo.toml                 # Rust workspace root
├── crates/engine/             # Game engine (Rust → WASM)
│   ├── src/
│   │   ├── lib.rs             # wasm-bindgen exports
│   │   ├── engine.rs          # GameEngine, tick loop
│   │   ├── grid.rs            # NxN grid, cell queries
│   │   ├── trail.rs           # Per-player trail tracking
│   │   ├── zone.rs            # Territory polygons, union/cut
│   │   ├── collision.rs       # All collision detection
│   │   ├── geometry.rs        # Math: intersections, point-in-polygon, area
│   │   ├── bot.rs             # AI state machines
│   │   ├── player.rs          # Player state
│   │   └── render_buffer.rs   # Shared memory for JS renderer
│   └── Cargo.toml
├── web/                       # Frontend
│   ├── src/
│   │   ├── main.ts            # Entry, game loop (rAF)
│   │   ├── renderer.ts        # Canvas2D — reads WASM buffer, draws
│   │   ├── input.ts           # Keyboard + touch → direction
│   │   ├── camera.ts          # Follow cam, viewport
│   │   └── ui/                # Menu, HUD, game over (DOM)
│   ├── index.html
│   └── vite.config.ts
├── server/                    # Multiplayer server (Phase 2)
├── docs/
│   ├── ARCHITECTURE.md        # Detailed system design
│   ├── adr/                   # Architecture Decision Records ← READ THIS
│   └── STATUS.md              # Current progress, next tasks
└── CLAUDE.md                  # You are here
```

## Build Commands
```bash
# Build WASM (from repo root)
cd crates/engine && wasm-pack build --target web --out-dir pkg && cd ../..

# Dev server (from web/)
cd web && npx vite

# Build for production
cd web && npx vite build

# Rust lint gate: clippy, warnings are errors, native + wasm32
make lint-rust

# Once per clone: enable the pre-commit hook that runs the gate on Rust changes
make hooks
```

## Conventions

### Rust
- Zero warnings. `make lint-rust` (clippy, `-D warnings`) must pass; CI and the pre-commit hook enforce it. Fix warnings, don't `#[allow]` them — an allow needs a reason next to it. Toolchain is pinned in `rust-toolchain.toml`; bump it deliberately (see docs/adr/0044)
- No `unwrap()` in game loop — use `Option`/`Result` properly
- All public API via `wasm-bindgen` in `lib.rs` only (single entry point)
- Internal modules use plain Rust (no wasm-bindgen annotations)
- Flat arrays for JS communication (no serde, no JSON) — performance matters
- Keep allocations out of hot path (tick loop). Pre-allocate buffers.
- `f32` for coordinates (not f64) — WASM is 32-bit optimized

### TypeScript
- No game logic in JS. If it computes, it belongs in Rust.
- Renderer reads WASM memory via `new Float32Array(memory.buffer, ptr, len)`
- Input sends direction enum to WASM: `engine.set_direction(id, dir)`
- UI is plain DOM or Preact — no heavy frameworks

### General
- Mobile-first. Test on phone early.
- Target: 60fps on budget Android, <500KB WASM + <200KB JS
- Every decision gets an ADR in `docs/adr/` — see "Decision Records" below

## Key Algorithms (Reference)

### Territory Capture
When a player's trail reconnects with their zone:
1. Detect closure (trail endpoint enters own zone cells)
2. Union polygon: merge trail loop into zone boundary polygon
3. Flood-fill: update grid cell ownership
4. Cut: subtract captured area from other players' zones

### Collision Priority
Per tick, in order:
1. Movement, then bodies: players are solid discs of equal mass that push each
   other apart (docs/adr/0048), and the field edge is a wall they slide along
   (`field.rs`, docs/adr/0047). Nothing dies from either.
2. Trail collisions (crosser kills trail owner) — a shove counts as movement
3. Self-intersection (player dies)
4. Closure check (territory capture)

### Grid Cell System
- Grid is `NxN` flat `u8` array (owner_id per cell)
- Cells track: which zones overlap, which trails pass through
- Line rasterization (DDA) to find cells along a trail segment
- Enables O(1) spatial queries instead of checking all trails

## Reference: Old Codebase
The previous implementation is at `../paper-io-legacy/` (BabylonJS 3D + TypeScript + inversify).
Key files to reference when porting logic:
- `source/src/game/model/PGrid.ts` — grid + cell queries
- `source/src/game/model/PCell.ts` — cell collision checks
- `source/src/game/model/PZone.ts` — territory polygon ops
- `source/src/game/model/PTrail.ts` — trail waypoints
- `source/src/utils/Geometry.ts` — all math functions
- `source/src/game/character/components/movement/ai/` — bot AI

## Decision Records
Architectural choices are ADRs in `docs/adr/`, Nygard format (Date, Status, Context, Decision, Consequences), managed with adr-tools; `docs/adr/README.md` is the index. **Record a new ADR** whenever you make a significant decision:

```bash
adr new "Title"                                  # a new decision
adr new -s 0015-hold "Title"                     # replaces an earlier one
adr new -l "0016-hold:Amends:Amended by" "Title" # refines an earlier one
adr generate toc > docs/adr/README.md            # refresh the index
```

Pass targets as a filename prefix, never a bare number: adr-tools resolves `-s 15` by grepping file names, and `15` matches `0014-wasm-pack-pinned-to-0-15-0-in-ci.md` first. Records are never edited after the fact except through these status links.

## Communication
This project has a knowledge bridge:
- **This file (CLAUDE.md):** Your primary context. Keep it updated.
- **docs/adr/:** One ADR per decision. Write one when you make choices.
- **docs/STATUS.md:** Update when completing tasks or hitting blockers.
- An external agent (Bunny) reads these files and syncs to Notion for the human.

## Old Codebase Reference

The original Paper.io implementation lives at:
- **GitHub:** https://github.com/slavshik/flime-paper-io
- **Local clone:** `../paper-io-legacy/` (relative to repo root, in the workspace)

**When to reference it:**
- Before implementing any game logic module, check the corresponding old file for battle-tested algorithms
- The geometry/math utils are especially valuable — they handle edge cases discovered in production
- Bot AI patterns (expand/return/hunt) are proven and should be ported, not reinvented

**Key files to study:**
| New module | Old reference | What to look for |
|-----------|---------------|-----------------|
| `grid.rs` | `src/game/model/PGrid.ts` | Cell line rasterization, spawn logic |
| `collision.rs` | `src/game/model/PCell.ts` | Head-on, trail, closure detection |
| `zone.rs` | `src/game/model/PZone.ts` | Polygon union/cut, cell tracking |
| `trail.rs` | `src/game/model/PTrail.ts` | Waypoint optimization, cell ranges |
| `geometry.rs` | `src/utils/Geometry.ts` | ALL math — intersections, point-in-polygon, area |
| `bot.rs` | `src/game/character/components/movement/ai/` | State machines, pathfinding integration |

**Rule:** Don't blindly port — the old code is BabylonJS 3D with inversify DI. Extract the *algorithms*, not the framework glue.

## Data Model — 2D Foundation

**Everything in Rust is 2D.** The grid is the foundation. Three.js reads 2D data and projects to 3D — game logic never touches 3D.

### Grid
- NxN flat `u8[]` array, owner_id per cell (0=free)
- The grid IS the game world — all spatial queries go through it
- Each cell tracks: zone ownership, trail segments passing through

### Player
- `(x: f32, y: f32)` — 2D position
- `dir: Direction` (Up/Down/Left/Right), `speed: f32`, `alive: bool`

### Trail
- `points: Vec<(f32, f32)>` — ordered 2D waypoints
- **Trails have WIDTH** — not just a line, but a thick path
  - Width matters for collision detection (thick line intersection)
  - Width matters for bot AI raycasting (visibility checks against rectangular segments)
- Tracked per-cell: each cell stores `startIdx..endIdx` ranges into the points array
- Collinear optimization: merge segments going the same direction

### Zone (Territory)
- `boundary: Vec<(f32, f32)>` — 2D polygon outline
- `cells: HashSet<u32>` — which grid cells are inside
- `area: f32` — shoelace formula

### Bot AI Raycasting
- Bots cast rays in 2D to detect obstacles (trails, zone boundaries, map edge)
- Rays intersect with **thick** trail segments (rectangles, not thin lines)
- Used for: evasion, pathfinding, attack decisions

### 2D → 3D Mapping (JS only)
| Rust 2D | Three.js 3D |
|---------|-------------|
| `grid cell (i, j)` | colored plane at `(i, 0, j)` |
| `player (x, y)` | cube at `(x, 0.5, y)` |
| `trail (x, y) + width` | ribbon/tube mesh at `(x, h, y)` |
| `zone polygon [(x,y)]` | flat mesh at `Y ≈ 0` |

### Shared Memory (WASM → JS, zero-copy)
All data is 2D — `(x, y)` pairs as `f32`. JS creates `Float32Array` views directly into WASM linear memory. Three.js `BufferAttribute` can reference these views.

⚠️ If WASM memory grows, typed array views invalidate — recreate views after grow or pre-allocate enough at init.

## UI Layer — Preact + HTML Overlay

**Framework:** Preact (3KB gzip, React API compatible)
**Approach:** HTML overlay on top of Three.js canvas. UI updates only on events, NOT every frame.

### Screen Stack (all position:fixed over canvas)
- **MainMenu** — play button, name input, settings
- **HUD** — leaderboard, kill feed, timer, ping (pointer-events:none)
- **GameOver** — stats, restart, share
- **Overlay** — countdown, kill notifications
- **Joystick** — touch input (separate, pointer-events:auto)

### Game State ↔ UI Bridge: Event Bus

Game loop and UI are decoupled via `GameEvents` (extends EventTarget):

1. WASM `tick()` writes events to `events[]` buffer in shared memory
2. JS game loop reads events each frame via typed array view
3. UI-relevant events dispatched to `GameEvents` bus
4. Preact components subscribe via `useGameEvent()` hook — rerender only when relevant event fires

**Event types from WASM:** kill, capture, game_over, player_joined, player_left

### Scores
- Read from WASM `scores_ptr()` on a throttled interval (~500ms), not every frame
- `useScores()` hook copies the data for Preact state

### Key Rule
- Preact NEVER reads WASM memory directly in render. Always through hooks that throttle/debounce.
- Game loop NEVER triggers Preact rerenders on every frame.
- Events flow one way: WASM → game loop → EventBus → Preact

## Worker Thread Strategy
WASM `tick()` runs on **main thread** for Phase 0-1. When tick becomes heavy (multiplayer, many bots), move to Web Worker with SharedArrayBuffer. Architecture already supports this — flat buffers translate directly. Note: SharedArrayBuffer requires Cross-Origin-Isolation headers (COOP/COEP), verify platform support (Yandex Games, FB Instant) before migrating.

Those headers are wired up and **off by default**, behind `COI=1`:

```bash
COI=1 npx vite               # dev server
COI=1 npx vite preview       # what the Playwright suite runs on
COI=1 bun run build:deploy   # writes .cf-assets/_headers for the Worker
```

One definition of "on" in `web/scripts/coi.mjs`, shared by the vite config and
the deploy step so they cannot drift. With it on, `crossOriginIsolated` is true,
`SharedArrayBuffer` constructs, and `performance.now()` goes from 100us
resolution to 5us — which is the difference between being able to time a single
frame and not. It stays off by default because `require-corp` blocks every
cross-origin subresource that does not opt in with CORP, which is exactly how a
platform SDK loads. `tests/e2e/coi.spec.ts` pins the default.

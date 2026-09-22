# Paper.io — shared agent guide

This is the canonical repository guide for any coding agent. Read it before
making changes. Keep shared instructions here; tool-specific entry points should
only point to this file. No particular agent, MCP server, or orchestration
framework is required to build, test, or contribute.

## Start here

- Inspect the working tree and preserve unrelated local changes.
- Create task worktrees only in `<primary-checkout>/.worktrees/<task-name>/`.
  Use `git worktree list` to identify the primary checkout; never create sibling
  checkouts or nest `.worktrees` inside a linked worktree. Give every assigned
  agent the exact absolute worktree path and require it to work there.
- Read [Architecture](docs/ARCHITECTURE.md), the relevant
  [ADRs](docs/adr/README.md), and [Status](docs/STATUS.md) for context.
- Treat old reports and milestone checklists as historical evidence. Check the
  implementation and accepted, non-superseded ADRs before relying on them.
- Use the repository's CLI commands below, regardless of which agent runs them.
- Update this guide when workflows change and `docs/STATUS.md` when completing
  work or encountering blockers. Record significant decisions in an ADR.
- Report what changed, which checks ran, and any checks that could not run.

## Commit discipline

- After completing a task and passing its relevant checks, create a local Git
  commit before the final response unless the user asks to leave it uncommitted.
  This is standing authorization; do not ask for commit confirmation each time.
- Review the diff and stage only that task's changes. Preserve unrelated edits
  and staged work; do not create empty commits or bypass failing checks/hooks.
- Automatic commits do not authorize pushing or rewriting existing commits.
- Keep each commit focused on one requested change. Avoid unrelated cleanup,
  broad documentation rewrites, and duplicate explanations across files.
- Limit the subject to 50 characters, including any prefix. Use an imperative
  verb, describe the concrete change, and omit the trailing period.
- Use a subject only by default. Add a body only for non-obvious rationale,
  breaking changes, or required migration steps; limit it to three short lines,
  each at most 72 characters.
- Do not include file inventories, test transcripts, implementation walkthroughs,
  or generated-by footers in commit messages.
- Routine wording and agent-rule tweaks do not need a new ADR. Keep status
  updates to one line for these changes.
- After committing, report the short hash and subject in one sentence. Add
  detail only for failures, blockers, or remaining uncommitted changes.

## Repository map

Paper.io is a mobile-first territorial conquest game: Rust owns the simulation;
TypeScript handles rendering, input, UI, audio, and platform integration.

| Path | Responsibility |
| --- | --- |
| `crates/engine/src/lib.rs` | `Game` API and wasm-bindgen exports |
| `crates/engine/src/engine.rs` | Simulation tick, movement, collisions, capture |
| `crates/engine/src/components.rs` | Rust ECS components (`hecs`) |
| `crates/engine/src/{grid,trail,zone,geometry,field,bot}.rs` | Spatial queries, territory, field boundaries, bot AI |
| `crates/engine/src/render_buffer.rs` | Flat buffers exported through WASM memory |
| `web/src/game-worker.ts` | Runs WASM in a Web Worker and sends frame buffers |
| `web/src/worker-bridge.ts`, `web/src/frame-layout.ts` | Frame receipt, pending updates, shared payload layout |
| `web/src/main.ts`, `web/src/ecs/` | Render loop and `bitecs` render-state mirror |
| `web/src/renderer.ts`, `web/src/ui/` | Three.js scene and Preact HTML overlay |
| `web/tests/`, `web/playwright.config.ts` | Browser regressions and performance diagnostics |
| `server/` | Nakama TypeScript match-handler scaffold and Docker services |
| `.github/workflows/`, `.githooks/` | CI, deployment, optional Git hooks |

## Setup and commands

Run from the repository root unless noted. Use Rust via rustup (the toolchain,
Clippy, rustfmt, and WASM target are pinned in `rust-toolchain.toml`), wasm-pack
0.15.0 (matching CI), and Bun. Bun is the package manager and runtime for every
JS operation — install, run, exec, test — in place of `npm`, `yarn`, `npx` or
`node`. Docker Compose is only needed for server work. Put `~/.cargo/bin` on
`PATH`.

```sh
# First-time setup: WASM must exist before installing its file: dependency.
rustup toolchain install
cargo install wasm-pack --locked --version 0.15.0
make wasm
(cd web && bun install --frozen-lockfile)

# Local development; make dev rebuilds WASM before starting Vite.
make dev

# Optional per-clone Git hook (runs the Rust lint gate for Rust changes).
make hooks
```

| Task | Command from repository root |
| --- | --- |
| Rebuild WASM after Rust changes | `make wasm` |
| Rust tests | `cargo test -p paper-io-engine` |
| One Rust test | `cargo test -p paper-io-engine <test_name>` |
| Rust lint, native and WASM, warnings as errors | `make lint-rust` |
| Web lint | `(cd web && bun run lint)` |
| Web production build | `(cd web && bun run build)` |
| Install browser for tests | `(cd web && npx playwright install chromium)` |
| Browser regression suite (CI project) | `(cd web && bun run test --project=chromium)` |
| One browser spec | `(cd web && bun run test tests/e2e/<name>.spec.ts --project=chromium)` |
| Performance diagnostics (separate from the CI gate) | `(cd web && bun run test:perf)` |
| Format web sources (writes files) | `(cd web && bun run format)` |
| Server setup/build | `(cd server && bun install && bun run build)` |
| Start local server services after building | `(cd server && docker compose up)` |

`make setup` builds WASM and installs locked web dependencies. `make build`
rebuilds WASM and the web bundle; `make preview` builds before serving it.
`make test PW_PORT=5187` builds and runs the Chromium regressions. Direct
Playwright commands require an up-to-date `web/dist`; they own a strict-port
preview server and never reuse an existing one. Interactive Make targets may
choose the next free port; use the URL Vite prints.

For parallel work, follow [the worktree workflow](docs/WORKTREES.md). Keep
dependencies, build outputs, and running servers local to each worktree. Never
symlink another worktree's `node_modules` or WASM package, share a Cargo target
directory, or stop another session's server to free a port.

Run checks appropriate to the change: engine tests and `make lint-rust` for Rust;
lint, build, and relevant Playwright regressions for web changes. For documentation
changes, verify links, paths, and commands against the tracked configuration.
See `.github/workflows/ci.yml` for the enforced gates. Performance specs are
diagnostic harnesses, not part of the Chromium regression gate.

## Multiplayer

- `server/` is a Nakama input relay; `web/src/net/` owns client networking. The
  server runs no physics: every client simulates the same inputs in WASM, so
  engine changes must stay deterministic — no wall clock, no unseeded randomness.
- Keep binary opcodes and layouts aligned across `crates/engine/src/protocol.rs`,
  `web/src/net/protocol.ts`, and `server/src/{opcodes,protocol}.ts`.
- Server code runs in Nakama's goja runtime as a single concatenated script
  (`module: none`, `outFile`), so it cannot use imports. List new files in both
  `server/tsconfig.json` `files` and the reference order in `server/src/index.ts`.
- Run it locally (Docker): `make install`, `make build-server`, `make server-up`,
  then open `/?mp`. See the README's "Multiplayer" section for URL parameters,
  ports, and the Vite `/v2` and `/ws` proxy.
- After server, protocol, or net changes: `make build-server && make server-restart`,
  then `NAKAMA=1 make test-e2e`. CI skips the Nakama specs, so a green CI run does
  not cover them; report them as not run when no server was available.

## Implementation conventions

- Keep game rules, geometry decisions, collisions, and AI in Rust. TypeScript
  may transform data for presentation but must not become a second simulation.
- Keep wasm-bindgen exports in `lib.rs`; internal modules use plain Rust.
- Keep Rust world data 2D (`x`, `y`, `f32`). Three.js maps it into 3D on the web
  side. Players steer by angle, not a four-direction enum.
- Keep the simulation/render bridge as flat numeric buffers. Avoid JSON/serde
  in the per-frame game-state path; debug snapshots are a separate path.
- Typed array views into WASM memory become invalid when memory grows. Refresh
  them when needed. WASM reads are zero-copy inside the worker; the worker packs
  and transfers buffers to the main thread.
- Preserve dirty-update semantics: `grid_dirty()` and `zone_dirty(idx)` consume
  update signals. Pending zone/capture updates must survive until rendered.
- Keep allocations out of the tick hot path; pre-allocate and reuse buffers.
- No `unwrap()` in the game loop. Handle `Option`/`Result` explicitly.
- Rust must be warning-free. Fix warnings; any lint suppression needs a reason
  next to it. Change the pinned toolchain deliberately (ADR 44).
- Preact is an HTML overlay. Keep UI updates event-driven or throttled; do not
  read WASM memory during component render or rerender UI every simulation tick.
- Mobile first: target 60 fps on budget Android and <500 KB WASM + <200 KB JS.
  Validate rendering changes at mobile viewport sizes.

## Gameplay invariants

- Territory is polygon-first: closing a trail unions it into the zone boundary,
  cuts affected enemy zones, and synchronizes grid ownership. Do not restore the
  superseded flood-fill capture model.
- Trails have width; collisions and bot raycasts must account for thick segments.
  Preserve collinear waypoint optimization and per-cell trail ranges.
- Movement/body resolution precedes trail and zone checks. Players are equal-mass
  solid discs that push each other; the convex field boundary is a sliding wall.
  Neither body contact nor field contact kills. A shove counts as movement for
  trail collisions (ADRs 47–48).
- Crossing a trail kills its owner; self-intersection starts the death process.
  Preserve the implemented grace periods and capture ordering in `engine.rs`.
- The simulation keeps ticking while the human is dead; respawn must not freeze
  bots (ADR 43).

## Legacy algorithm references

When changing gameplay algorithms, consult the corresponding legacy code if
available in `../paper-io-legacy/source/` (repository:
https://github.com/slavshik/flime-paper-io). The optional sibling checkout is a
reference, not a build prerequisite. If unavailable, state that limitation and
use current tests and ADRs. Extract algorithms, not BabylonJS/inversify glue.

| Current module | Legacy path relative to `../paper-io-legacy/source/` |
| --- | --- |
| `grid.rs` | `src/game/model/PGrid.ts` |
| Collision code in `engine.rs` | `src/game/model/PCell.ts` |
| `zone.rs` | `src/game/model/PZone.ts` |
| `trail.rs` | `src/game/model/PTrail.ts` |
| `geometry.rs` | `src/utils/Geometry.ts` |
| `bot.rs` | `src/game/character/components/movement/ai/` |

## Decision records

Use Nygard-format ADRs (Date, Status, Context, Decision, Consequences) for
significant decisions. `adr-tools` is optional tooling for maintaining them:

```sh
adr new "Title"
adr new -s 0015-hold "Title"
adr new -l "0016-hold:Amends:Amended by" "Title"
adr generate toc > docs/adr/README.md
```

Use filename prefixes, never bare numbers, for relationship targets: `-s 15`
can match an unrelated filename containing `15`. Preserve accepted records;
change their status links when superseding/amending them rather than rewriting
history. Without adr-tools, create the next numbered Markdown record in the
same format and update the index and any relationship links manually.

## Agent-specific integration

Codex, Cursor, Copilot's coding agent, Jules, opencode, Zed and Amp read
`AGENTS.md` natively. The rest are wired to it: `CLAUDE.md` imports it
(`@AGENTS.md`), `.gemini/settings.json` makes Gemini CLI load it,
`.aider.conf.yml` makes Aider read it, and `.github/copilot-instructions.md`
points Copilot Chat at it. For any other agent, tell it to read this file or
configure its instruction entry point to reference it. Shared
rules and review guidance belong in version control; local permissions, session
history, memory databases, and orchestration state do not. The existing ignored
`.claude/` and `.claude-flow/` directories are optional local tooling.

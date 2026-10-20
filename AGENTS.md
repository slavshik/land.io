# Land.io — shared agent guide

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
  work or encountering blockers. Record decisions in an ADR, not in STATUS
  (see [Decision records](#decision-records)).
- Report what changed, which checks ran, and any checks that could not run.

## Commit discipline

- After completing a task and passing its relevant checks, create a local Git
  commit before the final response unless the user asks to leave it uncommitted.
  This is standing authorization; do not ask for commit confirmation each time.
- Before committing, check the diff against the ADR triggers in
  [Decision records](#decision-records); if any applies, the ADR and its index
  entry go in the same commit.
- Review the diff and stage only that task's changes. Preserve unrelated edits
  and staged work; do not create empty commits or bypass failing checks/hooks.
- Automatic commits do not authorize pushing or rewriting existing commits.
- Keep each commit focused on one requested change. Avoid unrelated cleanup,
  broad documentation rewrites, and duplicate explanations across files.
- Use Conventional Commits with one gitmoji in the subject:
  `type(scope): <gitmoji> <imperative summary>`. Omit `(scope)` when it adds no
  useful context. Keep the type first and use an actual emoji, not a shortcode.
- Choose a lowercase type: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`,
  `build`, `ci`, `chore`, `style`, or `revert`. Match the gitmoji to the change,
  for example `feat: ✨ add bot hunting`, `fix(web): 🐛 show autoplay rays`,
  or `docs: 📝 clarify commit rules`. Add `!` before `:` for breaking changes.
- Limit the entire subject to 50 characters, including type, scope, and emoji.
  Start the summary with a lowercase imperative verb, describe the concrete
  change, and omit the trailing period.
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

Land.io (repository `paper-io`) is a mobile-first territorial conquest game: Rust owns the simulation;
TypeScript handles rendering, input, UI, audio, and platform integration.

| Path | Responsibility |
| --- | --- |
| `crates/engine/src/lib.rs` | `Game` API and wasm-bindgen exports |
| `crates/engine/src/engine.rs` | `GameEngine` state and the tick order |
| `crates/engine/src/engine/` | One file per system: movement, capture, trail hits, life, bots, collectibles, render, roster, level, snapshot; `tests/` |
| `crates/engine/src/territory/` | Grid index, trails and zone polygons |
| `crates/engine/src/{components,geometry,field,bot,collectible}.rs` | ECS components, geometry, field boundary, bot AI, collectibles |
| `crates/engine/src/render_buffer.rs` | Flat buffers exported through WASM memory |
| `crates/engine/src/probes/` | Test-only diagnostic probes |
| `web/src/app/` | Entry and game loop (`main.ts`), UI root, frame fan-out, snapshot mode, debug tools |
| `web/src/features/` | Gameplay slices (players, trails, zones, death, kills, collectibles, leaderboard, minimap, lobby, levels, globe, controls, …): 3D systems, HUD and state together |
| `web/src/core/` | Worker, bridge and frame layout (`engine/`), online play's socket and decoder (`net/`), `bitecs` render-state mirror (`ecs/`), Three.js stage (`scene/`), player names and colours (`identity/`), world countries (`geo/`), ad layer (`platform/ads/`), player storage (`platform/storage/`) |
| `web/src/shared/` | URL params, small utilities, UI kit, ambient types; no game knowledge |
| `web/tests/`, `web/playwright.config.ts` | Browser regressions and performance diagnostics |
| `web/stories/`, `web/.storybook/` | Storybook stories; they import `web/src/` directly |
| `android/` | Android app: a WebView shell serving the web build from APK assets (ADR 116) |
| `ios/` | iOS app: a WKWebView shell serving the web build from the app bundle (ADR 118) |
| `crates/server/` | Multiplayer game server: rooms on the engine, wire format, lobby, auth, grades (ADR 128) |
| `.github/workflows/`, `.githooks/` | CI, deployment, optional Git hooks |

## Setup and commands

Run from the repository root unless noted. Use Rust via rustup (the toolchain,
Clippy, rustfmt, and WASM target are pinned in `rust-toolchain.toml`), wasm-pack
0.15.0 (matching CI), Bun, and Node.js/npm for the existing `npx` commands.
Put `~/.cargo/bin` on `PATH`.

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
| Full verification gate | `make check` |
| Full lint (Rust + Web) | `make lint` |
| Rust tests (engine and server) | `make test-rust` |
| UI component workshop | `(cd web && bun run storybook)` (see [Storybook](docs/STORYBOOK.md)) |
| Storybook build / type check / browser tests | `(cd web && bun run build-storybook && bun run typecheck:stories && bun run test:stories)` |
| Web unit tests (pure TS, `web/unit/`) | `make test-web-unit` (or `cd web && bun run test:unit`) |
| Rebake globe countries (`public/globe/`) | `(cd web && bun run globe:data)` |
| Bake missing country SVGs / replace all (`public/levels/countries/`) | `(cd web && bun run level:fields)` / `(cd web && bun run level:fields --force)` |
| One Rust test | `cargo test -p paper-io-engine <test_name>` |
| Rust lint, native and WASM, warnings as errors | `make lint-rust` |
| Web lint | `make lint-web` (or `cd web && bun run lint`) |
| Web production build | `(cd web && bun run build)` |
| Production build that keeps debug code | `(cd web && DEBUG_BUILD=1 bun run build)` |
| Install browser for tests | `(cd web && npx playwright install chromium)` |
| Browser regression suite (CI project) | `(cd web && bun run test --project=chromium)` |
| One browser spec | `(cd web && bun run test tests/e2e/<name>.spec.ts --project=chromium)` |
| Performance diagnostics (separate from the CI gate) | `(cd web && bun run test:perf)` |
| Format web sources (writes files) | `(cd web && bun run format)` |
| Android web bundle (`web/dist-android`, no ads) | `make android-web` |
| Android debug APK (Android SDK, JDK 17+) | `make android` (see [android/README.md](android/README.md)) |
| iOS web bundle (`web/dist-ios`, no ads) | `make ios-web` |
| iOS simulator build (Xcode, XcodeGen) | `make ios` (see [ios/README.md](ios/README.md)) |
| Run the game server locally (guests, port 8787) | `make server` |
| One server test | `cargo test -p paper-io-server <test_name>` |
| Load test a running server (players, seconds) | `cargo run --release -p paper-io-server --example loadtest -- ws://127.0.0.1:8787/play 100 30` |
| Game server image / deploy (Fly.io, ADR 130) | `docker build -f crates/server/Dockerfile .` / `fly deploy` |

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

Storybook is outside `src/` and the app's type check: any web change that
touches UI, or renames/moves/changes exports under `web/src/`, must also pass
the Storybook type check, build and story tests (command table). Search all of
`web/` (not just `src/`) for references when renaming.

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
- Per frame, upload only the used part of a dynamic buffer (`uploadPrefix`),
  never read layout (use `core/scene/viewport.ts`), and give see-through
  `DoubleSide` materials `forceSinglePass` (ADR 117).
- No `unwrap()` in the game loop. Handle `Option`/`Result` explicitly.
- Rust must be warning-free. Fix warnings; any lint suppression needs a reason
  next to it. Change the pinned toolchain deliberately (ADR 44).
- Preact is an HTML overlay. Keep UI updates event-driven or throttled; do not
  read WASM memory during component render or rerender UI every simulation tick.
- Guard debug-only web code with the compile-time `__DEBUG__` constant
  (`web/src/shared/types/debug-flag.d.ts`) so production builds drop it (ADR
  53). Document new URL parameters in `URL_PARAMS`
  (`web/src/shared/config/url-params.ts`); `?` lists them.
- Web code is layered `app → features → core → shared`; a layer imports only
  layers below it, and a feature uses another only through that slice's
  `index.ts`. A new gameplay feature is a folder under `features/` holding its
  render systems, HUD and state, wired in `app/`. `bun run lint` enforces the
  imports (ADR 72; layout in [Architecture](docs/ARCHITECTURE.md)).
- In Rust, `engine.rs` owns the tick order and each system is an
  `impl GameEngine` block in its own `engine/` file (ADR 72).
- Mobile first: target 60 fps on budget Android and <500 KB WASM + <200 KB JS.
  Validate rendering changes at mobile viewport sizes.
- CSS Modules go through Lightning CSS: nest phone rules as `@media (--phone)`
  (`shared/ui/media.css`), use the `pop.css` tokens and `--z-*` scale, and
  `composes` shared pieces from `shared/ui/pop.module.css`, whose rules are
  `:where()`-weightless so features override them (ADR 102).
- Never compile a shader mid-game. Do not create and dispose a material per
  effect: take fading ones from `core/scene/fade-materials.ts`, and give any
  new material kind a stand-in in `app/warm-up.ts`. `shader-warmup.spec.ts`
  fails if play creates a program (ADR 76).

## Gameplay invariants

- Territory is polygon-first: closing a trail unions it into the zone boundary,
  cuts affected enemy zones, and synchronizes grid ownership. Do not restore the
  superseded flood-fill capture model.
- Trails have width; collision checks must account for thick segments. Bot hunting
  raycasts use exact 2D x/y ray–trail centreline intersections (ADR 54).
  Preserve collinear waypoint optimization and per-cell trail ranges.
- Movement/body resolution precedes trail and zone checks. Players are equal-mass
  solid discs that push each other; the convex field boundary is a sliding wall.
  Neither body contact nor field contact kills. A shove counts as movement for
  trail collisions (ADRs 47–48).
- Crossing a trail kills its owner; self-intersection starts the death process.
  Preserve the implemented grace periods and capture ordering (`engine.rs`
  tick order, `engine/capture.rs`, `engine/life.rs`).
- The simulation keeps ticking while the human is dead; respawn must not freeze
  bots (ADR 43). Only a level's revive offer pauses it, while the human is
  downed (ADR 97).
- Collectibles are static pickups: each stays where it appeared until taken or
  expired, and never moves, pushes or kills. A death drops a skull; a kill also
  puts coins on the centres of the level's `coinShare` (default 15%) of the
  grid cells the victim held. A player takes one by touch, or every one in
  the ground a capture encloses. Add new kinds through `collectible::Kind`
  (ADRs 71, 73–75, 80, 124).
- A level is won when the main player captures its target beyond its starting
  circle and failed when that player dies, decided in Rust (`LevelState`);
  `win_share` 0 is endless play. A level is a fresh `Game` built in place by
  `loadLevel`; its bots respawn from a shared pool (`None` = unlimited).
  Countries fill run by run; the target passed in is what is left (ADRs 84–87).

## Decision records

Use Nygard-format ADRs (Date, Status, Context, Decision, Consequences) for
significant decisions. `adr-tools` is optional tooling for maintaining them:

```sh
adr new "Title"
adr new -s 0015-hold "Title"
adr new -l "0016-hold:Amends:Amended by" "Title"
adr generate toc > docs/adr/README.md
```

Write the ADR in the same commit as the change. An ADR is required, not
optional, when a change does any of the following:

- adds or changes a build flag, environment variable, or bundler/tool setting;
- introduces a convention other agents must follow, including any new bullet
  in Implementation conventions or Gameplay invariants;
- changes what ships to production or how it is built, tested, or deployed;
- changes gameplay rules, balance, bot behavior, or the sim/render contract;
- reverses, amends, or works around an accepted ADR;
- chooses between alternatives someone could reasonably revisit.

STATUS is a log of what was done and which checks ran: one short entry per
task that links the ADR. It never holds the rationale, alternatives, or
trade-offs; those belong in the ADR. If a STATUS entry needs "because", the
change needs an ADR. Only routine wording and agent-rule tweaks are exempt.

Use filename prefixes, never bare numbers, for relationship targets: `-s 15`
can match an unrelated filename containing `15`. Preserve accepted records;
change their status links when superseding/amending them rather than rewriting
history. Without adr-tools, create the next numbered Markdown record in the
same format and update the index and any relationship links manually.

## Agent-specific integration

Codex, Cursor, Copilot's coding agent, Jules, opencode, Zed and Amp read
`AGENTS.md` natively. The rest are wired to it: `CLAUDE.md` imports it
(`@AGENTS.md`), `GEMINI.md` and `.gemini/settings.json` wire Google Antigravity
and Gemini CLI to it, `.cursorrules` and `.windsurfrules` connect Cursor and
Windsurf, `.clinerules` connects Cline / Roo Code, `.aider.conf.yml` makes
Aider read it, and `.github/copilot-instructions.md` points Copilot Chat at it.
Reusable agent skills and project rules live in `.agents/` (`.agents/skills/`,
`.agents/rules/`). For any other agent, tell it to read this file or configure
its instruction entry point to reference it. Shared rules and review guidance
belong in version control; local permissions, session history, memory databases,
and orchestration state do not. The existing ignored `.claude/` and
`.claude-flow/` directories are optional local tooling.

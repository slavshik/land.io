# Git Worktree Guide

Manage isolated parallel checkouts under `.worktrees/`. See [ADR 50](adr/0050-isolate-worktree-builds-and-test-servers.md).

## Invariants
1. **Location:** Worktrees live ONLY in `<primary-checkout>/.worktrees/<task-name>/`. Run `git worktree list` to locate the primary checkout. Never nest worktrees.
2. **Isolation:** Never share or symlink `node_modules`, `target/`, or `crates/engine/pkg` across checkouts. Bun's package cache and Cargo toolchains are shared globally.
3. **Ports:** Every worktree must use unique ports for dev, preview, and test servers.

## Quick Reference

```sh
# 1. Create worktree from primary checkout
mkdir -p .worktrees
git worktree add -b feat/<task> .worktrees/<task> HEAD

# 2. Setup (builds local WASM package before bun install)
make -C .worktrees/<task> setup

# 3. Dev server (allocate unique PORT, e.g. 5273)
make -C .worktrees/<task> dev PORT=5273

# 4. Browser tests (allocate unique PW_PORT, e.g. 6273)
make -C .worktrees/<task> test PW_PORT=6273

# 5. Teardown
git worktree remove .worktrees/<task>
```

## Directory Ownership
Build outputs are strictly local to each worktree:
- `target/` — Rust intermediates (`CARGO_TARGET_DIR` must remain local).
- `crates/engine/pkg/` — Generated WASM/JS package (local `file:` dependency).
- `web/node_modules/`, `web/dist/` — Isolated frontend dependencies and bundle.
- `web/test-results/`, `web/playwright-report/` — Local test outputs.

## Server & Test Port Rules
- **Dev:** `PORT=5173` default; Vite binds next free port if occupied. Always check the printed URL.
- **Preview:** `PREVIEW_PORT=4173` default. Rebuilds before serving (`make preview`).
- **Tests:** `PW_PORT=4173` default. Playwright requires a strict port; collisions fail rather than rebinding.
- **Multiplayer:** `make server` listens on 8787; give each worktree its own `PORT=` (and `?server=` in the client).

# Working in Git worktrees

Use one checkout, dependency installation, and Vite process per task. Git shares
history between worktrees; build outputs remain in each checkout.

## Create and initialize

Create all task worktrees under the primary checkout's ignored `.worktrees/`
directory. Run these commands from the primary checkout:

```sh
mkdir -p .worktrees
git worktree add -b feat/task-a .worktrees/task-a HEAD
git worktree add -b feat/task-b .worktrees/task-b HEAD
make -C .worktrees/task-a setup
make -C .worktrees/task-b setup
```

If already inside a linked worktree, use `git worktree list` to locate the
primary checkout and create worktrees there, not inside the current worktree.
Every agent assignment must name the exact absolute path, for example
`/path/to/paper-io/.worktrees/task-a`, and direct the agent to run edits, builds,
tests, and commits from that checkout. All `make -C` examples below run from the
primary checkout.

`make setup` builds `crates/engine/pkg` first, then runs
`bun install --frozen-lockfile` in `web/`. The generated package is a local
`file:` dependency, so a fresh worktree cannot install it before the WASM build.
Use the prerequisites in the [README](../README.md).

Each checkout needs its own `web/node_modules`. Bun's download cache is shared
automatically; do not symlink the whole directory from another checkout. Branches
can have different dependency versions, and the local engine dependency must
resolve within the same checkout. After a lockfile change, run `make setup`
again. For an intentional dependency change, use Bun normally and commit both
`package.json` and `bun.lock`.

Cargo downloads and installed toolchains can be shared. Keep Cargo's build
directory local: do not set a global `CARGO_TARGET_DIR` or `build.target-dir` to
a shared directory. If your shell already does this, run
`CARGO_TARGET_DIR="$PWD/target" make setup` from the worktree root, and use the
same override for subsequent Cargo/build commands.

## Outputs

The same relative paths in different worktrees are different files:

| Path within each worktree | Contents |
| --- | --- |
| `target/` | Rust build intermediates |
| `crates/engine/pkg/` | Generated WASM and JS bindings |
| `web/node_modules/` | Installed dependencies and Vite's `.vite` cache |
| `web/dist/` | Production JS, WASM, and static assets |
| `web/test-results/`, `web/playwright-report/` | Browser test artifacts |
| `.cf-assets/` | Deployment staging, when explicitly built |

There is no need for `dist-a` and `dist-b`: use `.worktrees/task-a/web/dist` and
`.worktrees/task-b/web/dist`. `make build` rebuilds both WASM and the frontend in the
current checkout. Builds in separate worktrees can run concurrently; avoid two
build/test jobs writing the same output directory within one worktree.

## Vite runtime

Start each server in its own terminal:

```sh
# Terminal A
make -C .worktrees/task-a dev PORT=5173

# Terminal B
make -C .worktrees/task-b dev PORT=5273
```

Each process watches its own source tree, uses its local engine alias/cache,
and serves its own HMR connection. Dev mode serves source modules; it does not
serve `web/dist`. If the preferred port is busy, interactive targets select the
next available port. Open the URL Vite actually prints. Keep that URL with the
task's terminal/session, and stop only that process with Ctrl-C.

TypeScript changes are handled by Vite. Rust changes need `make wasm` in that
same worktree, followed by a browser reload to recreate the worker and WASM
instance. `make dev` builds WASM at startup but does not watch Rust files.

To compare production builds, run `make preview PREVIEW_PORT=4173` in A and
`make preview PREVIEW_PORT=4273` in B. Each command builds its local output first.
Preview does not provide source HMR; rebuild and reload after changes.

## Browser tests

Use a free, distinct port for each concurrent suite, separate from interactive
dev and preview servers:

```sh
make -C .worktrees/task-a test PW_PORT=6173
make -C .worktrees/task-b test PW_PORT=6273
```

`make test` rebuilds WASM and the frontend, then runs the Chromium regression
project. Install Chromium once with `(cd web && npx playwright install chromium)`.
Playwright starts and stops its own preview server on loopback. A busy port fails
the run; tests never adopt another worktree's server or silently move ports.
Direct commands such as `PW_PORT=6173 bun run test:perf` from `web/` need a prior
`make build`. The default test port is 4173.

The optional Nakama Docker stack has fixed host ports in `server/docker-compose.yml`.
Use one shared local stack, or supply a Compose override with distinct host ports
and a distinct project name for each stack; the frontend workflow above does not
start Docker services.

References: [Bun installs](https://bun.com/docs/pm/cli/install),
[Vite server options](https://vite.dev/config/server-options), and
[Playwright web servers](https://playwright.dev/docs/test-webserver).

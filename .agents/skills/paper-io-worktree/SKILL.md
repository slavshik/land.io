---
name: paper-io-worktree
description: Runbook for creating and managing isolated Git worktrees in Paper.io. Use when initiating parallel tasks, isolating dependencies, or running parallel dev/test servers.
---

# Paper.io Git Worktree Runbook

Paper.io uses isolated Git worktrees under `.worktrees/` for parallel agent workflows.

## Critical Rules

1. **Only create worktrees under `<primary-checkout>/.worktrees/<task-name>/`**.
   Never create sibling checkouts or nest `.worktrees` inside another worktree.
2. **Find the primary checkout**:
   Run `git worktree list`. The first entry is the primary checkout.
3. **Isolate dependencies**:
   Never symlink `node_modules` or `target` between checkouts.

## Creating a Worktree

Run from the primary checkout root:

```sh
# 1. Create worktree directory and branch
mkdir -p .worktrees
git worktree add -b <branch-name> .worktrees/<task-name> HEAD

# 2. Initialize dependencies (builds local WASM package before bun install)
make -C .worktrees/<task-name> setup
```

## Running Dev and Test Servers

Each worktree needs unique, dedicated ports:

```sh
# Development server (assign unique PORT, e.g. 5273)
make -C .worktrees/<task-name> dev PORT=5273

# Playwright browser tests (assign unique PW_PORT, e.g. 6273)
make -C .worktrees/<task-name> test PW_PORT=6273
```

## Removing a Worktree

When work is finished and merged/committed:
```sh
# From primary checkout:
git worktree remove .worktrees/<task-name>
```

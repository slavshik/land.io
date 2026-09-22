# 50. Isolate worktree builds and test servers

Date: 2026-09-22

## Status

Accepted

## Context

Parallel worktrees already have separate output paths, but require a WASM build
before dependency installation. Local Playwright runs could reuse an unrelated
server on port 5173 and report results for the wrong checkout.

## Decision

Keep dependency installations, Cargo targets, WASM packages, and Vite outputs
local to each worktree; share download caches. Add `make setup`, `build`, and
`test`; make preview rebuild its input. Keep interactive Vite port fallback.
Browser tests own a loopback preview server, reject occupied ports, and use
`PW_PORT` (default 4173) to support concurrent suites.

## Consequences

Branches can build and run independently without sharing mutable outputs.
Tests require distinct ports and cannot reuse an interactive preview. Per-worktree
builds use more disk space; package downloads remain cacheable across checkouts.

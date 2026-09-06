# 51. Verification runs through Make targets

Date: 2026-09-07

## Status

Accepted

Amends [49. Use AGENTS.md as the shared agent guide](0049-use-agents-md-as-the-shared-agent-guide.md)

## Context

Local setup and the checks CI runs were ad hoc commands that drifted from what
CI actually did, so "it passes here" said little about the pipeline.

ADR 49 already makes `AGENTS.md` the single assistant guide. This record covers
the other half of the same decision: how that guide describes running checks.

(Written on the multiplayer branch as a `docs/DECISIONS.md` entry dated
2026-09-07; carried over as an ADR when the branch was rebased onto main, where
the decision log had already become `docs/adr/`.)

## Decision

- Verification runs through Make targets, not hand-copied shell lines:
  `make setup` (WASM plus a locked web install), `make unit` (Rust tests),
  `make lint-rust`, `make lint`, `make build`, `make test`, `make test-perf`.
- `make ci` chains the same targets the GitHub Actions workflow runs.
- `AGENTS.md` names these targets rather than restating their commands, and
  records which Rust surfaces have no tests.

## Consequences

- One place to change a check; CI and local runs cannot drift apart.
- `make ci` is what to run before calling work done.

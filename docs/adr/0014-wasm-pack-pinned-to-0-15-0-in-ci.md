# 14. wasm-pack pinned to 0.15.0 in CI

Date: 2026-09-07

## Status

Accepted

## Context

CI previously ran `command -v wasm-pack || cargo install`, which the `restore-keys: rust-<os>-` cache made a no-op forever — a `~/.cargo/bin/wasm-pack` restored from any older run satisfied the check, so CI silently stayed on whatever version first got cached.

## Decision

Upgrade local (brew + cargo) and CI from 0.14.0 to 0.15.0. The CI install step now compares `wasm-pack --version` against a pinned `WASM_PACK_VERSION` and reinstalls on mismatch.

## Consequences

Local and CI builds stay on the same toolchain.

# 45. The shipped WASM is optimized for size

Date: 2026-09-22

## Status

Accepted

Amends [44. Rust builds are warning-free, enforced by clippy on a pinned toolchain](0044-rust-builds-are-warning-free-enforced-by-clippy-on-a-pinned-toolchain.md)

## Context

`crates/engine/Cargo.toml` declared `[profile.release] opt-level = "s"` and
`lto = true`, but cargo ignores profiles in member crates of a workspace, so
neither had ever applied — every WASM shipped so far was built at the default
`opt-level = 3` without LTO. It surfaced as the last warning of the cleanup in
ADR 44. Making the warning go away meant choosing: move the profile to the
workspace root and turn it on, or delete it and keep what ships.

Measured on the real game in the browser, 40 bots, ~1500 ticks per run, two
runs each (on Rust 1.94.1): the tick went from 0.31 ms mean to 0.35 ms with the
profile, about 13% slower but +0.04 ms of a 16.7 ms frame. `lto` on its own
saves nothing (187 047 bytes against 187 078), so the whole size win is
`opt-level = "s"`.

## Decision

Enable it: the profile lives in the workspace-root `Cargo.toml`.

## Consequences

On the pinned Rust 1.98.1 the WASM goes from 187 KB to 146 KB, gzip 81 KB to
60 KB — a quarter less to download, which is what matters on the mobile and
Telegram WebView targets. The tick costs about 0.04 ms more. All 22 e2e tests
pass on the new build. If the tick ever becomes the constraint, `opt-level = 3`
with the profile still at the root is the lever to pull back.

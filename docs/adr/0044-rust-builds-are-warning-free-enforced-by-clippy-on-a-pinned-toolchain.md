# 44. Rust builds are warning-free, enforced by clippy on a pinned toolchain

Date: 2026-09-22

## Status

Accepted

Amended by [45. The shipped WASM is optimized for size](0045-the-shipped-wasm-is-optimized-for-size.md)

## Context

The engine built with warnings — 3 in the library, 6 more in the tests, about 20
from clippy — and nothing stopped more from landing: CI never ran a Rust check
of any kind, not even `cargo test`. One of the warnings was hiding a real
defect: `profiles for the non root package will be ignored` meant the
`opt-level = "s"` and `lto = true` in `crates/engine/Cargo.toml` had never
applied to a single build. Another was a stale header in `bot.rs` documenting
the A* and hunting behaviour that [35](0035-bots-close-loops-by-turning-at-a-constant-rate-not-by-following-a-waypoints.md)
and [36](0036-hunting-is-off-because-it-was-the-single-biggest-thing-killing-bots.md)
had deleted.

## Decision

`make lint-rust` runs clippy with `-D warnings` twice: natively over all
targets (lib, tests, probes) and for `wasm32-unknown-unknown` (what ships),
because part of the engine is `cfg(target_arch = "wasm32")`-specific. CI runs
it as its own job, and `.githooks/pre-commit` runs it on any commit that touches
Rust (enabled per clone with `make hooks`).

The toolchain is pinned in `rust-toolchain.toml` (1.98.1, the version `@stable`
resolved to in CI, i.e. what already built production). Warnings-as-errors on a
floating `stable` means any Rust release can add a lint and fail CI on a commit
that changed nothing: 1.98 added one (`sort_by_key`) that 1.94 — the local
toolchain at the time — did not know. All three workflows install from the pin
with `rustup toolchain install`, so it is the single source of the version.

Existing warnings were fixed rather than silenced. Test-only helpers are
`#[cfg(test)]`; dead code is deleted; the stale doc was rewritten. Four
`#[allow]`s remain, each with its reason at the site: the last `phase!` timer
restart in `tick`, which is uniform on purpose; two segment-intersection
functions that take scalar coordinates because every caller has them loose;
and `Bot::steer_outside`, whose eleven arguments want to be a context struct.

## Consequences

The simulation is bit-for-bit unchanged: `render_buffer_checksum` over 20 000
ticks at 20 bots is `49f4da7926df7a51` before and after. The one semantic edge
is `line_intersection`'s range test, now `!(-EPS..=1.0 + EPS).contains(&t)`,
which rejects a NaN `t` the old comparisons let through; `t` is only NaN for NaN
input.

Bumping Rust is now deliberate: change the pin, fix what new lints it brings.
The hook checks the working tree, not the staged snapshot, so a partially
staged commit can pass or fail on changes it does not contain — CI checks the
real thing. `rustfmt` is not enforced: the crate was never formatted (`cargo fmt
--check` reports 121 differing hunks), and adding a format gate means one reformatting
commit first. `Bot::steer_outside` wants its context struct.

---
name: paper-io-verify
description: Step-by-step verification commands and quality gates for Paper.io. Use when testing changes, verifying builds, running lints, or running regressions across Rust and Web.
---

# Paper.io Verification Guide

Follow this guide to validate changes before creating commits or pull requests.

## Fast Individual Checks

Always run checks relevant to the files touched:

### 1. Rust Simulation Changes (`crates/engine/`, `Cargo.*`)
```sh
# Lint Rust engine (both native and wasm32-unknown-unknown targets, warnings as errors)
make lint-rust

# Run all Rust tests
make test-rust

# Run a specific Rust test by name
cargo test -p paper-io-engine <test_name>
```

### 2. Web Frontend Changes (`web/src/`, `web/tests/`)
```sh
# Lint TypeScript and check layer rules (must pass with 0 errors)
make lint-web

# Rebuild WASM and production web bundle
make build
```

### 3. Browser End-to-End Regressions
```sh
# Run the Chromium regression suite (owns its preview server)
make test
# Or override test preview port:
make test PW_PORT=5187

# Run a single Playwright spec
(cd web && bun run test tests/e2e/<spec_name>.spec.ts --project=chromium)
```

## Complete Pre-Commit Gate

To run the complete verification suite across both Rust and Web:
```sh
make check
```
This executes:
1. `make lint` (`lint-rust` and `lint-web`)
2. `make test-rust`
3. `make build`
4. `make test` (Playwright regressions)

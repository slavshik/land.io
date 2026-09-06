# Project status

Last reviewed: 2026-09-07.

## Implemented in the current tree

- Rust ECS simulation, movement, trails, polygon territory capture/cuts,
  collision handling, bots and pathfinding.
- Worker-hosted WASM with transferred render buffers; Three.js/bitecs renderer.
- Preact overlay, joystick/keyboard input, debug and snapshot rendering tools.
- Playwright screenshot fixtures and FPS, memory and battery benchmarks.
- Static frontend deployment workflow; Nakama multiplayer input relay and client networking.
- Shared agent guidance, root setup/check/test commands and CI lint/type gates.

## Follow-up priorities

- Add Rust regression tests for capture, collision and geometry edge cases.
  The native suite currently contains four protocol tests.
- Resolve remaining ESLint warnings incrementally (mostly explicit `any`).
- Establish comparable performance baselines on target mobile hardware.
- Validate multiplayer synchronization with the Nakama-backed browser tests.
- Gate main-branch merges on CI; deployment currently triggers independently.

## Validation notes

After rebasing onto multiplayer, `make check` passed: four Rust protocol tests,
WASM build, TypeScript, lint (58 warnings, no errors), and production build.
Vite reports a large JS chunk. Nakama-backed tests and performance benchmarks
have not been run during this rebase.

Rebased browser suite: four snapshot tests passed, the blank-field visual test
failed against its existing baseline, and six Nakama-dependent tests skipped.
Baselines were not regenerated. Failure artifacts are in `web/test-results/`.

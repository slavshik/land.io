# Bot AI Architecture & Roadmap

Authoritative bot AI lives in Rust (`crates/engine/src/bot.rs` and `crates/engine/src/engine/bots.rs`).

## Key Invariants
- **Simulation-Only:** All AI logic executes in Rust. TypeScript handles zero AI decisions.
- **Zero Allocations:** No heap allocation inside the tick hot path; reuse persistent buffers.
- **Deterministic:** Decisions derive strictly from the seed via `BotAI::sample`, never from tick counts.
- **Steering:** Bots close loops through waypoints and constant turning rates (ADR 35, 58).
- **Hunting:** 2D x/y ray-trail crossings, permitted both inside and outside home territory (ADR 52, 54, 55).
- **Self-Preservation:** Bots avoid their own trails and run home when threatened (ADR 37, 56).

## Implemented Capabilities
- **Phase 0 (Refactoring):** Grouped steering context struct; per-tick player snapshot buffer.
- **Phase 1 (Survival):** Early race check vs enemy intercept; trail avoidance on loop return; body collision avoidance.
- **Phase 2 (Hunting):** Territory defense; raycast chase evaluation (`d(me, P) < d(enemy, enemy_home)`); neighbor zone cuts.

## Open Roadmap (Phase 3: Personality & Fairness)
1. **Aggression Trait:** Seed-derived channel distinguishing defensive farmers, balanced expanders, and aggressive raiders (alongside `boldness`, ADR 38).
2. **Human Fairness:** Reaction latency and aim error (150–250 ms stale perception) when targeting human player; cap concurrent bot chasers.
3. **Difficulty Scaling:** Modulate aggression distribution and safety margins by arena difficulty.

## Benchmark & Quality Gate
Run native probe to measure performance and bot metrics:
```sh
cargo test --release -p paper-io-engine -- --ignored --nocapture bot_quality_probe
```
Acceptance thresholds:
- Median zone area: $\ge 350$
- Deaths per bot per minute: $\le 2.0$
- Captures per death: non-declining vs baseline

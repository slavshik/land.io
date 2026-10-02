# Performance Reference: Simulation Stalls & dt Handling

Archived investigation of intermittent simulation slow-motion stalls with steady 60 FPS rendering.

## Symptom & Distinction
- **Symptom:** World simulation slowed down intermittently while UI input and rAF rendering remained at 60 FPS.
- **Key Diagnostic:** Differentiate **slow motion** (`simRatio < 1.0`, simulation advances less than wall time) from **motion jitter** (correct aggregate time, uneven frame delivery).

## Verified Performance Baselines (Native Rust Engine)
Rigorous native headless profiling (`crates/engine/src/probes/perf.rs`) established that the Rust tick is NOT the bottleneck:
- 5 bots: median tick $72\,\mu\text{s}$, max $477\,\mu\text{s}$ over 30,000 ticks.
- 30 bots: median tick $409\,\mu\text{s}$, max $1,871\,\mu\text{s}$ (well within the 16.7 ms frame budget).
- Zone polygon vertex counts and PTI intersection counts remain strictly bounded during extended play.
- Worker frame building cost is $<0.3\,\text{ms}$.

## Root Cause & Invariant
- **Root Cause:** A frame scheduling cliff in `main.ts`. When worker round-trip latency exceeded 16.7 ms, ticks were dropped without carrying over unspent time, causing the simulation clock to drift behind real time.
- **Resolution:** `main.ts` accumulates and preserves `pendingDt` across ticks to guarantee 1:1 simulation-to-wall-clock progression.
- **Diagnostic Tool:** Inspect recent frame timings in browser devtools via `window.__perf.slice(-30)`.

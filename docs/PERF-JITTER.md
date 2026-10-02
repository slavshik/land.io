# Performance Reference: Frame Jitter & Memory Allocation

Archived investigation of visible stutter despite 60 FPS readout.

## Symptom: Micro-Stutter at 60 FPS
The rAF loop rendered at 60 FPS, but players exhibited visible stutter. Cause:
- `main.ts` renders on every rAF, but positions only update when a `frame` message arrives from `game-worker.ts`.
- Without interpolation, uneven worker delivery intervals (e.g. p99 gap 25–30 ms) cause the renderer to draw the same position twice, followed by a double-distance jump.

## Root Causes
1. **Per-Frame Worker Allocations:**
   - ~85 objects/frame (~5,000 allocations/sec) created in `game-worker.ts`.
   - Untransferred `Float32Array` buffers triggered structured clones and frequent micro-GC spikes.
2. **Buffer Sizing Defect:**
   - Statically sized for 16 players (`MAX_PLAYERS = 16`). When running $>16$ bots, trails for higher-index bots were silently dropped.

## Invariants Established
- **Zero Allocations in Worker Hot Path:** Reuse pre-allocated `Float32Array` buffers (`trailBuf`, `zoneBuf`, `grooveBuf`, `captureBuf`).
- **Zero-Copy Transfers:** Transfer underlying `ArrayBuffer`s via `postMessage` transfer list.
- **Dynamic Sizing:** Sized on initialization to `maxPlayers = bots + headroom`.
- **Diagnostic Measurement:** Measure rAF interval distributions (p50/p95/p99) rather than simple FPS frame counts (`tests/performance/jitter.spec.ts`).

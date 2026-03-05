# Decision Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-03-05 | Rust WASM core + JS renderer | Heavy math in Rust (grid, collision, territory, AI), JS only renders. Zero-copy via shared memory. |
| 2026-03-05 | Canvas2D over WebGL | 2D game, battery-efficient, simpler, smaller bundle |
| 2026-03-05 | Vite + wasm-pack | Modern toolchain, fast dev, native WASM support |
| 2026-03-05 | Shared Rust core for client + server | Same logic everywhere, no desync, server can run native Rust |

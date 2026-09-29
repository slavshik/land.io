---
trigger: always_on
---

# Paper.io Agent Guidelines

Read and follow [AGENTS.md](../../AGENTS.md) at the repository root before making changes.

## Core Directives
1. **Simulation vs Presentation**: Keep game rules, geometry, collisions, and AI in Rust (`crates/engine/`). TypeScript (`web/`) handles presentation, Three.js 3D rendering, and UI.
2. **Architecture Layers**: Web layers are strictly `app -> features -> core -> shared`.
3. **Verification**: Run `make check` (or `make lint`, `make test-rust`, `make build`, `make test`) before completing tasks.
4. **ADRs**: Consult and record decisions in `docs/adr/` if triggering changes occur.
5. **Commit Discipline**: Conventional Commits with gitmoji (`type(scope): <emoji> <summary>`).

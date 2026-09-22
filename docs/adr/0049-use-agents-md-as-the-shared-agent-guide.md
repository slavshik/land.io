# 49. Use AGENTS.md as the shared agent guide

Date: 2026-09-22

## Status

Accepted

## Context

Project guidance lived primarily in `CLAUDE.md`, while GitHub Copilot had a
separate copy. The copies drifted from each other and from the implementation:
they described Canvas2D, main-thread simulation, and missing browser tests even
though the project now uses Three.js, a Web Worker, and Playwright. Contributors
should be able to use any coding agent without depending on Claude-specific
hooks, orchestration, or an external knowledge-sync service.

## Decision

- Put shared project guidance in root `AGENTS.md`, including setup, commands,
  current architecture, gameplay conventions, and the ADR workflow.
- Keep `CLAUDE.md` and `.github/copilot-instructions.md` as small entry points
  that direct their tools to the shared guide. The existing reviewer definition
  also refers to it.
- Explain discovery in the README: tools that do not automatically read
  `AGENTS.md` should be explicitly directed to it.
- Use the existing CLI commands and versioned Git hooks across tools. No agent
  or MCP service is required for the build/test workflow.
- Keep local `.claude/` and `.claude-flow/` state ignored and preserve existing
  local tooling. Do not migrate machine-specific permissions or hooks into
  shared instructions.
- Preserve historical ADRs and reports; update active navigation and mark the
  old status checklist as historical.

## Consequences

Shared instructions have one maintenance location, and existing Claude Code
and Copilot users retain an entry point. Other tools can consume the same plain
Markdown guide. Tool discovery still varies, so some agents need an explicit
instruction to read it. Future tool-specific entry points should reference the
shared guide instead of copying its rules.

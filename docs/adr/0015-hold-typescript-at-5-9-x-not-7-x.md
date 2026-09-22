# 15. Hold TypeScript at 5.9.x, not 7.x

Date: 2026-09-07

## Status

Superceded by [33. TypeScript goes to 6.0.3, not 7 — typescript-eslint still refuses](0033-typescript-goes-to-6-0-3-not-7-typescript-eslint-still-refuses.md)

## Context

typescript-eslint 8.70 hard-errors on load with "typescript-eslint does not support TS 7.0" (its peer range is `>=4.8.4 <6.1.0`), so `bun run lint` cannot run at all under TS 7.0.2. On the server, TS 7 additionally stops resolving nakama-common's global `nkruntime` namespace (56 TS2503 errors in src/).

## Decision

Hold TypeScript at 5.9.x.

## Consequences

Revisit once typescript-eslint ships TS 7 support.

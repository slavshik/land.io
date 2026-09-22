# 33. TypeScript goes to 6.0.3, not 7 — typescript-eslint still refuses

Date: 2026-09-14

## Status

Accepted

Supercedes [15. Hold TypeScript at 5.9.x, not 7.x](0015-hold-typescript-at-5-9-x-not-7-x.md)

## Context

Re-checked rather than inherited from [15. Hold TypeScript at 5.9.x, not 7.x](0015-hold-typescript-at-5-9-x-not-7-x.md). `typescript-eslint` is still 8.70.0 with peer `typescript >=4.8.4 <6.1.0`, and its canary (8.70.1-alpha.0) carries the same range; under TS 7.0.2 it hard-errors at module load — `bun run lint` does not run at all. TS 7 itself is fine for this code: `tsc --noEmit` under 7.0.2 produces the same 10 pre-existing errors as 5.9 and no new ones, and the server compiles clean. There is a documented side-by-side escape (`typescript` aliased to `@typescript/typescript6`, `@typescript/native` aliased to `typescript@7`) that would give TS 7 for builds while lint keeps the TS 6 API, but the prize was measured before taking it: a full typecheck is 1.70s on 6.0.3 against 0.54s on 7.0.2.

## Decision

Go to TypeScript 6.0.3. Saving 1.2s is not worth two compilers with different semantics in one repo, lint type-checking against a different TypeScript than the build, and a `typescript` package that is not TypeScript.

## Consequences

6.0.3 is the largest version the toolchain actually supports, is a real major bump off 5.9, and keeps lint working. Revisit when typescript-eslint ships support — their tracking issue is #10940 and targets TS >=7.1, whose dev builds are already published.

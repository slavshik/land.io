# 23. Snapshot mode's groove is a JS copy of Rust, and the two had drifted

Date: 2026-09-13

## Status

Accepted

## Context

`world.grooveData` has two producers: `wasm-sync.ts` for the live game, and a ~130-line `computeGroove` in `snapshot-loader.ts` for snapshot mode, which exists because `GameSnapshot` derives `Deserialize` but nothing ever loads one — Rust can serialise a game, not restore it. So the three groove screenshot tests only ever exercised the JS copy. The copies disagreed on `EDGE_EPS` (0.17 in Rust, 0.5 in JS), both added in `db8e5ea`, which also regenerated the baselines — the reference images were captured from geometry the game never renders. The constant moves 0.12-0.77% of pixels (max channel delta 227) against a `maxDiffPixelRatio` of 0.01, so the tests passed either way.

## Decision

JS now matches the shipping value.

## Consequences

The real fix is a Rust snapshot loader, so snapshot mode replays through WASM and `computeGroove` can be deleted.

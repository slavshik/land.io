# 34. bitecs stays on 0.3.x, re-verified against the published 0.4.0

Date: 2026-09-14

## Status

Accepted

Amends [16. Hold bitecs at 0.3.x, not 0.4.0](0016-hold-bitecs-at-0-3-x-not-0-4-0.md)

## Context

[16. Hold bitecs at 0.3.x, not 0.4.0](0016-hold-bitecs-at-0-3-x-not-0-4-0.md) said 0.4.0 removes the API this project uses; checking the tarball makes it precise. 0.4.0's entry point (`dist/core/index.d.ts`) exports `createWorld`, `addEntity`, `addComponent`, `query` — and not `defineComponent`, `defineQuery`, `Types` or `IWorld`, which survive only under the `bitecs/legacy` subpath.

## Decision

bitecs stays on 0.3.x.

## Consequences

The choice is a real migration of the JS ECS layer or an import rewrite to `legacy`, which buys nothing. Still its own piece of work, not a dependency bump.

# 16. Hold bitecs at 0.3.x, not 0.4.0

Date: 2026-09-07

## Status

Accepted

Amended by [34. bitecs stays on 0.3.x, re-verified against the published 0.4.0](0034-bitecs-stays-on-0-3-x-re-verified-against-the-published-0-4-0.md)

## Context

bitecs 0.4.0 removes the entire API this project uses — `defineComponent`, `Types`, `defineQuery`, `IWorld` — across 8 files in web/src/ecs.

## Decision

Hold bitecs at 0.3.x.

## Consequences

Moving to 0.4 is a migration of the JS ECS layer, not a dependency bump, and it should be scheduled as its own piece of work rather than folded into a dependency sweep.

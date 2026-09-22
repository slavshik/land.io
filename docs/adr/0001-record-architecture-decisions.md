# 1. Record architecture decisions

Date: 2026-09-22

## Status

Accepted

## Context

We need to record the architectural decisions made on this project.

Until now they lived in one append-only table, `docs/DECISIONS.md`: a date, a
one-line decision and a rationale per row. It grew to 42 rows, many of them
long, and a table cannot say that one row replaced another — the replacement
could only say so in prose, and the replaced row kept reading as current.

## Decision

We will use Architecture Decision Records, as [described by Michael Nygard](http://thinkrelevance.com/blog/2011/11/15/documenting-architecture-decisions).

## Consequences

The 42 rows were migrated as ADRs 2–43, in table order, each keeping its
original date. Each rationale was split into Context, Decision and
Consequences with its wording kept; where a row pointed at another row ("the
row above", "the 2026-09-07 row") it now links to that ADR. Where a later row
replaced or refined an earlier one, the pair is linked through the Status
sections (Superceded by / Amends / Resolves).

New decisions are made with `adr new "Title"`; one that replaces an earlier
decision with `adr new -s <target> "Title"`, and one that refines it with
`adr new -l "<target>:Amends:Amended by" "Title"`.

Pass the target as a **filename prefix** (`0015-hold`), not a bare number:
adr-tools resolves it with `adr list | grep <target> | head -1`, so `15`
matches the first file containing "15" anywhere in its name — which during the
migration was `0014-wasm-pack-pinned-to-0-15-0-in-ci.md`.

See Michael Nygard's article, linked above. For a lightweight ADR toolset, see Nat Pryce's [adr-tools](https://github.com/npryce/adr-tools).

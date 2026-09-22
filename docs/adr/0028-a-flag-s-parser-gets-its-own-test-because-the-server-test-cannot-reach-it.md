# 28. A flag's parser gets its own test, because the server test cannot reach it

Date: 2026-09-14

## Status

Accepted

## Context

A debugging edit left `return true` inside `coiEnabled`, which would have shipped `COI=0` as *enabled*. Every check that ran still passed: a server-side test can only exercise the one value the suite was launched with, and the two that got exercised — unset and `COI=1` — both take branches where the bug is invisible (unset returns early, `1` is true either way). It was caught by `no-unused-vars` noticing the now-dead local.

## Decision

`coi.spec.ts` asserts the parse for the off spellings directly.

## Consequences

The parser is covered for every spelling, whichever value the suite happens to be launched with.

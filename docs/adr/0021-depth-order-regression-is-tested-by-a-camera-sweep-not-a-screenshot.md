# 21. Depth-order regression is tested by a camera sweep, not a screenshot

Date: 2026-09-13

## Status

Accepted

## Context

A still frame of two coplanar zones shows one arbitrary winner and looks correct — the first measurement on Metal reported a clean image, 5 connected components, and would have closed the bug as not reproducible. The defect only exists across frames.

## Decision

`zone-depth.spec.ts` nudges the camera by a fraction of a pixel and counts pixels that change which zone they belong to.

## Consequences

Verified against the unfixed build, so the gate can actually fail.

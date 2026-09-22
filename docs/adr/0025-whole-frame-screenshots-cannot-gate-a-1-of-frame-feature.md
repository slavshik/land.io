# 25. Whole-frame screenshots cannot gate a 1%-of-frame feature

Date: 2026-09-13

## Status

Accepted

## Context

The three tests named "groove …" in `snapshot-render.spec.ts` pass with the groove rendered completely invisible — verified by zeroing its opacity. With it gone only 1.09% of pixels differ perceptibly, against `maxDiffPixelRatio: 0.01` and Playwright's default colour threshold of 0.2. The tolerance cannot be tightened: `snapshotPathTemplate` has no platform token, so one baseline must satisfy macOS/Metal locally and Linux/SwiftShader in CI. And a still frame cannot show a temporal defect at all.

## Decision

The rule that had the bug moved into `web/src/ecs/systems/groove-ribbon.ts` and is gated by unit tests that run without a browser, verified to fail when the old rule is restored.

## Consequences

Same lesson as [21. Depth-order regression is tested by a camera sweep, not a screenshot](0021-depth-order-regression-is-tested-by-a-camera-sweep-not-a-screenshot.md): pick a measurement that can only be satisfied by the property you care about.

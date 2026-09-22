# 32. A gate written against one fix can describe the fix instead of the property

Date: 2026-09-14

## Status

Accepted

Amends [30. Measure a render defect against the silhouette, and an overlap against the centre-line](0030-measure-a-render-defect-against-the-silhouette-and-an-overlap-against-the-centre-line.md)

## Context

The iteration-7 assertions of [30. Measure a render defect against the silhouette, and an overlap against the centre-line](0030-measure-a-render-defect-against-the-silhouette-and-an-overlap-against-the-centre-line.md) — centre-line must not end inside the cube, end cap must sit on the trailing face — were a faithful description of the square cut, so they rejected the better shape that replaced it.

## Decision

Gate on the property both fixes are really about, which is two numbers: does the centre-line reach the player (a gap otherwise), and is the ribbon, inside the cube, ever wider than the wedge it should be (a sliver otherwise).

## Consequences

Original: 0.0 and 0.5. Square cut: 0.5 and 0.0. Taper: 0.0 and 0.0. Each bad variant now fails on the assertion that names its own defect, verified by putting each back.

# 121. Flat skull token

Date: 2026-10-07

## Status

Accepted

Amends [80. Fewer, bigger coins and a rounded skull](0080-fewer-bigger-coins-and-a-rounded-skull.md)

## Context

The player asked for the skull to be made like the coin: flat, with no
rounded edges. ADR 80 had made it a cushion so it would not read as a coin
stamped with a skull. The skull icon was also redrawn stricter (a squarish
dome, a straight jaw).

## Decision

- The skull is its SVG silhouette extruded straight through, eye and nose
  holes included, to the coin's thickness (0.26 of its width), no bevel.
- Like the coin: unlit white faces (`MeshBasicMaterial`) keep the icon's
  colour, and the side is lit (`MeshLambertMaterial`, grey).

## Consequences

- Skulls and coins read as one family of tokens.
- The lattice-and-earcut cushion build is gone; the skull is far fewer
  triangles.

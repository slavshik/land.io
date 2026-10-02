# 82. Show the capture popup as text only

Date: 2026-10-02

## Status

Accepted

Amends [81. Bring back the capture share popup](0081-bring-back-the-capture-share-popup.md)

## Context

ADR 81 brought back the "+X.X%" capture popup together with the cream
halftone star that burst from the cube under it. The player likes the text
as it is but does not want the extra UI flash.

## Decision

- **The popup is the text alone.** The star flash, its element and its CSS
  are gone. The text keeps everything ADR 81 describes: size, colours,
  shadows, the pop, the float up and fade over 3 s, and the stacking.
- The 3D cube burst on capture is not a UI animation and stays.

## Consequences

- A capture shows one HTML element over the human instead of two.
- The rest of ADR 81 stands.

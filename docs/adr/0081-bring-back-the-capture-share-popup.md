# 81. Bring back the capture share popup

Date: 2026-10-01

## Status

Accepted

Amends [65. Restyle the HUD as Pop Print](0065-restyle-the-hud-as-pop-print.md)

Amended by [82. Show the capture popup as text only](0082-show-the-capture-popup-as-text-only.md)

## Context

ADR 65 removed the "+X.X%" capture popup and its star flash at the player's
request. The capture share stayed in the frame header, driving the cube
burst, and the leaderboard showed the running total. The player now wants
the popup back.

## Decision

- **The popup is restored as ADR 60 and 64 left it.** "+X.X%" (one decimal,
  "<0.1%" for less) floats over the human's cube after each of its captures:
  70 px Anton in yellow with red and ink shadows on desktop, 54 px on
  phones. It pops to 1.35×, settles, floats up and fades over 3 s, with a
  cream halftone star bursting from the cube. Captures in quick succession
  stack upwards. It shows for the camera-followed player only (header 0),
  the same player whose captures get the cube burst.
- **It now lives in the zones slice**, as `features/zones/capture-popups.tsx`
  with its CSS. Capture events (`captureEvents`, `removeCapture`,
  `formatShare`) are in `features/zones/capture-events.ts`, beside the
  bursts, and `emitCapture` feeds both. The app renders it from the slice's
  public API (ADR 72).
- `tests/e2e/capture-popup.spec.ts` returns unchanged. It closes a real loop
  and expects the popup to appear with `+N.N%` and then go away.

## Consequences

- The HUD shows each capture's gain again alongside the leaderboard's total.
- The rest of ADR 65 stands.

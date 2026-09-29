# 77. Fly pickups to the HUD as the 3D model

Date: 2026-09-29

## Status

Accepted

Amends [75. Spill a third of the coins and fly pickups to the HUD](0075-spill-a-third-of-the-coins-and-fly-pickups-to-the-hud.md)

## Context

ADR 75 flew each of the human's pickups to its counter as a copy of the
counter's HUD icon: a DOM element animated with Web Animations. The HUD draws
the skull in ink, so a collected skull flew as a black silhouette. The player
did not like it. They wanted the 3D model itself to fly, and the UI to take
over once it arrives.

## Decision

- **The item flies in 3D.** A pickup by the camera-followed player sets off
  from exactly where it was drawn, as the same instanced model. It flies in
  the same draw call as the items on the field, with no new material and so
  no new shader (ADR 76).
- **Screen-space path, scene-space model.**
  - The path is laid out on screen: a quadratic curve from the item's
    projected point to the centre of the counter icon, arcing 80 px up and
    eased in and out over 0.65 s.
  - Each frame, the point on the curve is mapped back into the scene at a view
    depth that runs from the item's own depth to 6 units in front of the
    camera. Nearer than anything in the scene, so nothing hides it on the way.
  - Scale is set from the depth, so the on-screen width runs from the item's
    own width to the icon's, growing 30% mid-flight as if thrown at the
    screen.
  - At the start the model is exactly the item, so the hand-off is seamless.
- **Arrival faces the screen.** The model spins on the way. Over the second
  half it turns (slerp towards the camera's rotation) to face the screen
  square on, so it lands looking like the icon it drops into.
- **The UI takes over.** On arrival, `arriveAtCounter` counts the pickup
  (ADR 75's in-flight accounting is unchanged) and pops the counter icon:
  1.6×, back under, settled, over 0.36 s. A new arrival restarts a running
  pop.
- ADR 75's rules otherwise hold. Pickups set off on one frame leave 35 ms
  apart. At most 40 are on the way at once; past that, a pickup counts at
  once. A flight whose counter is gone counts at once. Bots' pickups still
  fly into the bot. The DOM icon clone is gone.

## Consequences

- The model ends under the HUD chip, which sits over the canvas, so it
  disappears into the counter as it lands. That is the intended hand-off.
- A flight uses last frame's camera matrices, one frame behind a moving
  camera. That is too small to see.

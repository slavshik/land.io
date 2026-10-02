# Rendering Reference: Zone Groove & Trail Ribbon

Archived investigation of flickering groove tips and torn boundary caps when crossing foreign territory.

## System Context
- **Groove:** The dark ribbon rendered on a foreign zone's top face (`y = 0.75`) to indicate a trail passing underneath (`y = 0.05`).
- **Buffer:** Separated runs of 2D coordinates packed into flat buffers, delimited by `NaN`.

## Root Cause of Flicker
1. **Engine Optimization:** `Trail::add_point` collapses collinear steps into existing waypoints, and `Trail::write_to_buffer` drops the live head coordinate when it coincides with the latest waypoint (~66% of frames).
2. **Renderer Flaw:** The renderer attempted to create end caps by tapering ribbon width to zero at the first and last points. When the live head point was dropped, the zero-width taper jumped to the preceding waypoint, collapsing the visible ribbon tip.

## Invariants & Design Decisions
1. **Constant Width:** The groove maintains uniform full width across the entire zone crossing (ADR 24).
2. **Edge Normal Caps:** Entry and exit end caps are oriented along the crossed zone boundary's normal vector, not tapered to a point (ADR 24).
3. **Head Ribbon:** The trail ribbon maintains full width until the cube's trailing face, tapering only to the player's center (ADR 29, 31).
4. **Snapshot Parity:** Rendering logic for groove geometry must maintain parity between live simulation and snapshot debug mode (ADR 23).

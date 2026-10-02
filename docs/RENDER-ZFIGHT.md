# Rendering Reference: Zone Z-Fighting & Depth Ordering

Archived investigation of surface flickering and depth fighting between adjacent or overlapping zones.

## Problem: Coplanar Z-Fighting
- Zone meshes are extruded prisms with horizontal top faces rendered at exactly `y = ZONE_HEIGHT = 0.75`.
- Boundary cuts, overlapping spawns, or multi-player cuts can produce overlapping or abutting zone polygons.
- With identical depth values, uniform `polygonOffset`, and identical `renderOrder`, the WebGL depth buffer produced random pixel speckling.

## Invariants & Design Decisions
1. **Per-Player Depth Bias:**
   - Zone meshes apply a deterministic, per-player depth bias (`renderOrder` and material polygon offset) to ensure consistent depth tie-breaking across frames (ADR 20).
2. **Camera Sweep Verification:**
   - Static single-frame screenshots cannot detect depth instability under motion.
   - Depth stability is strictly verified via moving-camera angle sweeps (`tests/e2e/zone-depth.spec.ts`), measuring pixel flip rates across camera rotations (ADR 21).
3. **Owned Cell Overlay:**
   - Debug cell overlay (`?cells`) renders beneath zone geometry rather than on top to prevent visual interference with depth bias (ADR 26).

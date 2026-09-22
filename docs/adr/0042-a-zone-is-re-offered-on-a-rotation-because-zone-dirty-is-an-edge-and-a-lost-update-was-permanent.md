# 42. A zone is re-offered on a rotation, because `zone_dirty` is an edge and a lost update was permanent

Date: 2026-09-21

## Status

Accepted

Issue resolved by [43. The simulation keeps running while the human is dead](0043-the-simulation-keeps-running-while-the-human-is-dead.md)

## Context

Report: the territory vanishes while the player is still alive and still trailing. It could not be reproduced — over 17 minutes of simulation the engine never once held a live player with a sub-3-point polygon, `zone.head` never escaped its own polygon, the largest polygon seen was 294 points against a 1024 ceiling, and ~6 minutes of browser play (380 turns, captures, deaths, respawns) never blanked a live player's zone mesh. Two things were wrong. First, the worker answered "zone cleared" for two different questions: the polygon is empty (the player is dead) and the polygon did not fit in the frame buffer. The second is a lie that erases a live player's territory. Second, and the reason any such slip is *permanent* rather than a blink: `zone_dirty_flags` is an edge, not a level — a zone is handed over once, on the tick it changes, and never again, so whatever the renderer missed it keeps missing for as long as that zone then holds still, which can be the rest of the match.

## Decision

Close the class rather than chase the instance. When the polygon does not fit, the worker now says nothing instead of "cleared". `update_render_buffer` re-offers one player's zone per tick on a rotation. `zoneSyncSystem` compares the offered polygon against the one it holds and only raises the dirty flag on a real difference.

## Consequences

Measured cost: `update_render_buffer` 43.6us/tick with the rotation against 44.0us without, i.e. none — one polygon is nothing beside the grooves that dominate that phase. On the JS side an unchanged zone costs a few hundred float compares instead of an earcut. Verified by injecting the fault: a deliberately wiped zone came back in 33ms, where before it never came back at all. Two further defects found and left alone: the simulation does not tick at all while the human is dead (`if (alive) game.tick()`), freezing every bot for the respawn delay; and `ShapeUtils.triangulateShape` occasionally returns a partial fan for a self-intersecting zone (once 22 faces where 56 were due), which a re-offer cannot repair because earcut is deterministic.

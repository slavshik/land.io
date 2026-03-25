import { Position, Steering, PlayerData, Trail, Zone } from "../components";
import type { GameWorld } from "../world";
import { playerColor } from "../../colors";

/** Shape of the Rust GameSnapshot JSON */
export interface GameSnapshot {
    grid: {
        size: number;
        cell_size: number;
        cells: number[];
    };
    spawn_counter: number;
    players: PlayerSnapshot[];
}

interface PlayerSnapshot {
    transform: { x: number; y: number; prev_x: number; prev_y: number; angle: number };
    steering: { target_angle: number; speed: number; moving: boolean };
    state: { id: number; alive: boolean; outside_zone: boolean; spawn_seed: number; dying_timer: number };
    trail: { points: [number, number][]; cumulative_length: number; anchor: [number, number] | null };
    zone: { points: [number, number][]; area: number; owner: number; head: [number, number] };
    bot_ai: unknown | null;
    is_human: boolean;
}

/**
 * Load a snapshot directly into the ECS world, bypassing the worker/WASM.
 * Populates all ECS components and data stores so render systems can draw immediately.
 */
export function loadSnapshot(world: GameWorld, snapshot: GameSnapshot) {
    for (const player of snapshot.players) {
        const id = player.state.id;
        const color = playerColor(id);
        const eid = world.ensurePlayer(id, color);

        if (id === 1) {
            world.setCameraTarget(eid);
        }

        // Position
        Position.x[eid] = player.transform.x;
        Position.y[eid] = player.transform.y;

        // Steering
        Steering.angle[eid] = player.transform.angle;

        // PlayerData
        PlayerData.id[eid] = id;
        PlayerData.alive[eid] = player.state.alive ? 1 : 0;
        PlayerData.color[eid] = color;
        PlayerData.dyingProgress[eid] = player.state.dying_timer >= 0
            ? 1.0 - Math.max(0, Math.min(1, player.state.dying_timer / 0.3))
            : 0;

        // Trail data
        const trailPts = player.trail.points;
        if (trailPts.length > 0) {
            const flat = new Float32Array(trailPts.length * 2);
            for (let i = 0; i < trailPts.length; i++) {
                flat[i * 2] = trailPts[i][0];
                flat[i * 2 + 1] = trailPts[i][1];
            }
            world.trailData.set(eid, flat);
            Trail.pointCount[eid] = trailPts.length;
        } else {
            world.trailData.delete(eid);
            Trail.pointCount[eid] = 0;
        }

        // Zone data
        const zonePts = player.zone.points;
        if (zonePts.length >= 3) {
            const flat = new Float32Array(zonePts.length * 2);
            for (let i = 0; i < zonePts.length; i++) {
                flat[i * 2] = zonePts[i][0];
                flat[i * 2 + 1] = zonePts[i][1];
            }
            world.zoneData.set(eid, flat);
            Zone.pointCount[eid] = zonePts.length;
            Zone.dirty[eid] = 1;
        } else {
            world.zoneData.delete(eid);
            Zone.pointCount[eid] = 0;
            Zone.dirty[eid] = 1;
        }
    }
}

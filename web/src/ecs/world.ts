import { createWorld, addEntity, addComponent, removeEntity, hasComponent, IWorld } from "bitecs";
import { Position, Rotation, PlayerData, TrailState, ZoneState, CameraTarget } from "./components";
import type { PlayerVisuals } from "../renderer";

/** Object stores for non-numeric data (Three.js meshes, WASM buffers) */
export const meshStore = new Map<number, PlayerVisuals>();
export const trailDataStore = new Map<number, Float32Array>();
export const zoneDataStore = new Map<number, Float32Array>();

/** Map from WASM player ID to bitecs entity ID */
const playerIdToEid = new Map<number, number>();

export function createIWorld(): IWorld {
    return createWorld();
}

/** Get or create a render entity for a WASM player ID */
export function ensurePlayerEntity(world: IWorld, playerId: number, color: number): number {
    let eid = playerIdToEid.get(playerId);
    if (eid !== undefined) {
        // Update color if changed
        if (PlayerData.color[eid] !== color) {
            PlayerData.color[eid] = color;
        }
        return eid;
    }

    eid = addEntity(world);
    addComponent(world, Position, eid);
    addComponent(world, Rotation, eid);
    addComponent(world, PlayerData, eid);
    addComponent(world, TrailState, eid);
    addComponent(world, ZoneState, eid);

    PlayerData.id[eid] = playerId;
    PlayerData.color[eid] = color;
    PlayerData.alive[eid] = 1;

    playerIdToEid.set(playerId, eid);
    return eid;
}

/** Mark an entity as camera target */
export function setCameraTarget(world: IWorld, eid: number) {
    if (!hasComponent(world, CameraTarget, eid)) {
        addComponent(world, CameraTarget, eid);
    }
}

/** Remove a player entity */
export function removePlayerEntity(world: IWorld, playerId: number) {
    const eid = playerIdToEid.get(playerId);
    if (eid === undefined) return;

    meshStore.delete(eid);
    trailDataStore.delete(eid);
    zoneDataStore.delete(eid);
    playerIdToEid.delete(playerId);
    removeEntity(world, eid);
}

/** Get entity ID for a WASM player ID (if exists) */
export function getPlayerEid(playerId: number): number | undefined {
    return playerIdToEid.get(playerId);
}

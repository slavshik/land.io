import {defineQuery, IWorld} from "bitecs";
import {CameraTarget, PlayerData, Position, Rotation, TrailState, ZoneState} from "./components";
import {ensurePlayerEntity, setCameraTarget, trailDataStore, zoneDataStore} from "./world";
import type {Renderer} from "../renderer";
import type {Game} from "paper-io-engine";
import {emitDeath} from "../death-events";

// Queries
const playerQuery = defineQuery([Position, Rotation, PlayerData]);
const cameraQuery = defineQuery([CameraTarget, Position]);

/**
 * Ensure ECS entities exist for all WASM players.
 * Returns eidByIndex array for use by subsequent systems.
 */
export function entitySyncSystem(
    world: IWorld,
    game: Game,
    pData: Float32Array,
    pCount: number,
    stride: number
): number[] {
    const eidByIndex: number[] = [];
    for (let i = 0; i < pCount; i++) {
        const id = pData[i * stride + 4];
        const color = game.player_color(id);
        const eid = ensurePlayerEntity(world, id, color);
        eidByIndex.push(eid);

        if (id === 1) {
            setCameraTarget(world, eid);
        }
    }
    return eidByIndex;
}

/** Track previous dying state per player id to detect death transitions */
const prevDying = new Map<number, boolean>();

/**
 * Detect death transitions and emit skull events.
 */
export function deathDetectionSystem(
    game: Game,
    pData: Float32Array,
    pCount: number,
    stride: number
) {
    for (let i = 0; i < pCount; i++) {
        const pid = pData[i * stride + 4];
        const dyingProgress = pData[i * stride + 5];
        const isAlive = pData[i * stride + 3] > 0.5;
        const isDying = dyingProgress > 0 || !isAlive;
        const wasDying = prevDying.get(pid) ?? false;
        if (!wasDying && isDying) {
            const wx = pData[i * stride + 0];
            const wy = pData[i * stride + 1];
            const color = game.player_color(pid);
            emitDeath(wx, wy, color);
        }
        prevDying.set(pid, isDying);
    }
}

/**
 * Sync WASM shared memory → ECS components.
 * Reads flat player buffer and updates Position, Rotation, PlayerData.
 */
export function wasmSyncSystem(
    world: IWorld,
    pData: Float32Array,
    pCount: number,
    stride: number,
    eidByIndex: number[]
) {
    for (let i = 0; i < pCount; i++) {
        const off = i * stride;
        const eid = eidByIndex[i];

        Position.x[eid] = pData[off];
        Position.y[eid] = pData[off + 1];
        Rotation.angle[eid] = pData[off + 2];
        PlayerData.alive[eid] = pData[off + 3] > 0 ? 1 : 0;
        PlayerData.dyingProgress[eid] = pData[off + 5];
        // id and color already set during ensurePlayerEntity
    }
}

/**
 * Sync trail data from WASM into ECS stores.
 */
export function trailSyncSystem(
    world: IWorld,
    game: Game,
    memory: WebAssembly.Memory,
    pCount: number,
    eidByIndex: number[]
) {
    for (let i = 0; i < pCount; i++) {
        const eid = eidByIndex[i];
        const tPtr = game.trail_ptr(i);
        const tLen = game.trail_len(i);

        if (tLen >= 4) {
            const tData = new Float32Array(memory.buffer, tPtr, tLen);
            trailDataStore.set(eid, tData);
            TrailState.pointCount[eid] = tLen / 2;
        } else {
            trailDataStore.delete(eid);
            TrailState.pointCount[eid] = 0;
        }
    }
}

/**
 * Sync zone data from WASM into ECS stores (only when dirty).
 */
export function zoneSyncSystem(
    world: IWorld,
    game: Game,
    memory: WebAssembly.Memory,
    pCount: number,
    eidByIndex: number[]
) {
    for (let i = 0; i < pCount; i++) {
        const eid = eidByIndex[i];

        if (game.zone_dirty(i)) {
            const zPtr = game.zone_polygon_ptr(i);
            const zLen = game.zone_polygon_len(i);
            if (zLen >= 6) {
                const zData = new Float32Array(memory.buffer, zPtr, zLen);
                zoneDataStore.set(eid, zData);
                ZoneState.pointCount[eid] = zLen / 2;
            } else {
                zoneDataStore.delete(eid);
                ZoneState.pointCount[eid] = 0;
            }
            ZoneState.dirty[eid] = 1;
        }
    }
}

/**
 * Render system: sync ECS data → Three.js meshes via Renderer.
 */
export function renderSystem(world: IWorld, renderer: Renderer) {
    const entities = playerQuery(world);

    for (const eid of entities) {
        const id = PlayerData.id[eid];
        const color = PlayerData.color[eid];
        const alive = PlayerData.alive[eid] > 0;

        // Ensure mesh exists
        renderer.ensurePlayer(id, color);

        // Update player cube
        renderer.updatePlayerTransform(
            id,
            Position.x[eid],
            Position.y[eid],
            Rotation.angle[eid],
            alive
        );

        // Update trail (with dying fade)
        const dyingProgress = PlayerData.dyingProgress[eid];
        const trailData = trailDataStore.get(eid);
        const trailCount = TrailState.pointCount[eid];
        if (trailData && trailCount >= 2) {
            renderer.updateTrail(id, trailData, trailCount);
        } else {
            renderer.updateTrail(id, null, 0);
        }
        renderer.setTrailOpacity(id, 1.0 - dyingProgress);

        // Update zone (only when dirty)
        if (ZoneState.dirty[eid]) {
            const zoneData = zoneDataStore.get(eid);
            const zoneCount = ZoneState.pointCount[eid];
            if (zoneData && zoneCount >= 3) {
                renderer.updateZonePolygon(id, zoneData, zoneCount, color);
            } else {
                renderer.clearZonePolygon(id);
            }
            ZoneState.dirty[eid] = 0;
        }
    }
}

/**
 * Camera system: returns position of camera target entity.
 */
export function getCameraTargetPosition(world: IWorld): {x: number; y: number} | null {
    const entities = cameraQuery(world);
    if (entities.length === 0) return null;

    const eid = entities[0];
    if (PlayerData.alive[eid] === 0) return null;

    return {x: Position.x[eid], y: Position.y[eid]};
}

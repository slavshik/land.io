import { Position, Steering, PlayerData } from "./components";
import { P, PLAYER_HEADER } from "../engine/frame-layout";

/**
 * Sync WASM frame headers → ECS components.
 */
export function wasmSyncSystem(
    headers: Float32Array,
    pCount: number,
    eidByIndex: number[]
) {
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const eid = eidByIndex[i];

        Position.x[eid] = headers[h + P.x];
        Position.y[eid] = headers[h + P.y];
        Steering.angle[eid] = headers[h + P.angle];
        PlayerData.alive[eid] = headers[h + P.alive] > 0 ? 1 : 0;
        PlayerData.dyingProgress[eid] = headers[h + P.dyingProgress];
        PlayerData.cutAt[eid] = headers[h + P.cutAt];
    }
}

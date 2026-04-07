import {addComponent, addEntity, createWorld, hasComponent, removeComponent, IWorld, removeEntity} from "bitecs";
import {CameraTarget, PlayerData, Position, Steering, Trail, Zone} from "./components";
import type * as THREE from "three";
import {TrailVisual} from "./types/TrailVisual";
import {ZoneVisual} from "./types/ZoneVisual";

// ── Visual types ─────────────────────────────────────────────────────

// ── ECS World ────────────────────────────────────────────────────────

export class GameWorld {
    readonly ecs: IWorld;

    /** Three.js cube meshes, keyed by entity ID */
    readonly cubes = new Map<number, THREE.Mesh>();
    /** Trail + groove visuals, keyed by entity ID */
    readonly trails = new Map<number, TrailVisual>();
    /** Zone polygon visuals, keyed by entity ID */
    readonly zones = new Map<number, ZoneVisual>();

    /** WASM trail point data (Float32Array views) */
    readonly trailData = new Map<number, Float32Array>();
    /** WASM zone polygon data */
    readonly zoneData = new Map<number, Float32Array>();
    /** WASM groove data (sampled trail over foreign zones) */
    readonly grooveData = new Map<number, Float32Array>();

    /** WASM player ID → bitecs entity ID */
    private readonly playerIdToEid = new Map<number, number>();

    constructor() {
        this.ecs = createWorld();
    }

    /** Get or create a render entity for a WASM player ID */
    ensurePlayer(playerId: number, color: number): number {
        let eid = this.playerIdToEid.get(playerId);
        if (eid !== undefined) {
            if (PlayerData.color[eid] !== color) {
                PlayerData.color[eid] = color;
            }
            return eid;
        }

        eid = addEntity(this.ecs);
        addComponent(this.ecs, Position, eid);
        addComponent(this.ecs, Steering, eid);
        addComponent(this.ecs, PlayerData, eid);
        addComponent(this.ecs, Trail, eid);
        addComponent(this.ecs, Zone, eid);

        PlayerData.id[eid] = playerId;
        PlayerData.color[eid] = color;
        PlayerData.alive[eid] = 1;

        this.playerIdToEid.set(playerId, eid);
        return eid;
    }

    /** Mark an entity as the exclusive camera target */
    setCameraTarget(eid: number) {
        // Remove from previous target (only one entity should have CameraTarget)
        if (this.cameraTargetEid !== undefined && this.cameraTargetEid !== eid) {
            if (hasComponent(this.ecs, CameraTarget, this.cameraTargetEid)) {
                removeComponent(this.ecs, CameraTarget, this.cameraTargetEid);
            }
        }
        if (!hasComponent(this.ecs, CameraTarget, eid)) {
            addComponent(this.ecs, CameraTarget, eid);
        }
        this.cameraTargetEid = eid;
    }
    private cameraTargetEid: number | undefined;

    /** Remove a player entity and clean up all stores */
    removePlayer(playerId: number) {
        const eid = this.playerIdToEid.get(playerId);
        if (eid === undefined) return;

        this.cubes.delete(eid);
        this.trails.delete(eid);
        this.zones.delete(eid);
        this.trailData.delete(eid);
        this.zoneData.delete(eid);
        this.grooveData.delete(eid);
        this.playerIdToEid.delete(playerId);
        removeEntity(this.ecs, eid);
    }

    /** Get entity ID for a WASM player ID (if exists) */
    getPlayerEid(playerId: number): number | undefined {
        return this.playerIdToEid.get(playerId);
    }
}

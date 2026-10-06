import * as THREE from "three";
import { defineQuery } from "bitecs";
import { PlayerData, Zone } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";
import {ZoneVisual} from "../../core/ecs/types/ZoneVisual";
import { playerDepthBias } from "../../core/scene/depth-bias";
import { uploadPrefix } from "../../core/scene/upload";
import { deathFadeProgress } from "../death";
import { zoneGrowth, CAPTURE_RISE, MAX_PIECE_POINTS } from "./zone-growth";

const ZONE_HEIGHT = 0.75;
const MAX_ZONE_PTS = 1024;

const zoneQuery = defineQuery([PlayerData, Zone]);

function createZoneVisual(
    color: number,
    playerId: number,
    scene: THREE.Scene,
    maxPoints: number
): ZoneVisual {
    const zoneMat = new THREE.MeshLambertMaterial({
        color,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: playerDepthBias(playerId)
    });

    // Per contour point: 1 top vert, 1 bottom vert, 4 side verts.
    const verts = 6 * maxPoints;
    const positions = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    const normals = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    normals.setUsage(THREE.DynamicDrawUsage);
    const zoneIndex = new THREE.BufferAttribute(new Uint16Array(12 * maxPoints), 1);
    zoneIndex.setUsage(THREE.DynamicDrawUsage);

    const zoneGeo = new THREE.BufferGeometry();
    zoneGeo.setAttribute("position", positions);
    zoneGeo.setAttribute("normal", normals);
    zoneGeo.setIndex(zoneIndex);
    zoneGeo.setDrawRange(0, 0);

    const mesh = new THREE.Mesh(zoneGeo, zoneMat);
    mesh.position.y = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);

    return { mesh, positions, normals, index: zoneIndex, maxPoints };
}

/**
 * Meshes for newly captured ground on its way up, keyed by entity.
 *
 * Sized for `MAX_PIECE_POINTS` rather than a whole zone — a piece is the trail
 * plus the boundary it cut across — so pooling a dozen of them costs a fraction
 * of what pooling full zone buffers would.
 */
const growthVisuals = new Map<number, ZoneVisual>();
const growthPool: ZoneVisual[] = [];

function takeGrowthVisual(color: number, playerId: number, scene: THREE.Scene): ZoneVisual {
    const pooled = growthPool.pop();
    if (!pooled) return createZoneVisual(color, playerId, scene, MAX_PIECE_POINTS);
    const mat = pooled.mesh.material as THREE.MeshLambertMaterial;
    mat.color.set(color);
    mat.polygonOffsetUnits = playerDepthBias(playerId);
    pooled.mesh.geometry.setDrawRange(0, 0);
    scene.add(pooled.mesh);
    return pooled;
}

/** Take a finished growth mesh out of the scene. Safe to call when there is none. */
function releaseGrowthVisual(eid: number, scene: THREE.Scene) {
    const vis = growthVisuals.get(eid);
    if (!vis) return;
    scene.remove(vis.mesh);
    growthVisuals.delete(eid);
    growthPool.push(vis);
}

/**
 * Zone render system: creates zone meshes, updates extruded polygon geometry when dirty.
 */
export function zoneRenderSystem(world: GameWorld, scene: THREE.Scene) {
    const entities = zoneQuery(world.ecs);

    for (const eid of entities) {
        let zoneVisual = world.zones.get(eid);

        // Lazy init
        if (!zoneVisual) {
            const color = PlayerData.color[eid];
            zoneVisual = createZoneVisual(color, PlayerData.id[eid], scene, MAX_ZONE_PTS);
            world.zones.set(eid, zoneVisual);
        }

        // Update color, and the depth bias with it — entities are recycled, so
        // a mesh can outlive the player it was built for.
        const color = PlayerData.color[eid];
        const mat = zoneVisual.mesh.material as THREE.MeshLambertMaterial;
        if (mat.color.getHex() !== color) {
            mat.color.set(color);
        }
        const bias = playerDepthBias(PlayerData.id[eid]);
        if (mat.polygonOffsetUnits !== bias) {
            mat.polygonOffsetUnits = bias;
        }

        // Death teardown: squash the slab flat instead of letting it vanish.
        //
        // The extrusion runs from y=0 up to ZONE_HEIGHT and the mesh sits at
        // y=0, so scaling Y alone sinks the territory into the ground it stood
        // on — one float per frame, no geometry rebuild, and none of the
        // render-order risk that making the zone material transparent would
        // carry (see docs/RENDER-ZFIGHT.md).
        //
        // The engine clears a dead player's polygon on the tick it kills, so
        // the dirty flag is already up with nothing behind it. Leave it up and
        // skip the rebuild: the frozen slab is what collapses, and once the
        // teardown ends the flag is still set and the geometry empties on the
        // next frame.
        //
        // Linear, so the drop is visible for the whole teardown. Easing it was
        // tried first, on the theory that a flattened slab is still a disc of
        // solid colour and wants passing through quickly — but the grid lines
        // sit at y=0.01 and the slab is ZONE_HEIGHT tall, so it only goes under
        // them below scale 0.02. That is one frame either way, and easing cost
        // the whole read: squared made the collapse hard to see, cubed hid it.
        const fade = deathFadeProgress(eid);
        if (fade !== null) {
            releaseGrowthVisual(eid, scene);
            zoneVisual.mesh.scale.y = 1 - fade;
            continue;
        }
        if (zoneVisual.mesh.scale.y !== 1) zoneVisual.mesh.scale.y = 1;

        // Newly captured ground rises before the zone is redrawn around it.
        //
        // The engine hands over the won ground as its own polygon (see
        // `RenderBuffer::capture_buffers`), which is drawn as a second slab and
        // scaled up in Y from nothing. The merged polygon is already sitting in
        // `world.zoneData` with its dirty flag up — leaving the flag alone and
        // skipping the rebuild keeps the main mesh on the pre-capture outline
        // underneath, so the two do not both draw the same ground. Once the
        // rise ends the flag is still up and the next frame redraws the zone
        // whole, in one mesh, and drops this one.
        const growth = zoneGrowth(eid);
        if (growth) {
            let gvis = growthVisuals.get(eid);
            if (!gvis) {
                gvis = takeGrowthVisual(color, PlayerData.id[eid], scene);
                growthVisuals.set(eid, gvis);
                updateZoneGeometry(gvis, growth.points, growth.points.length / 2);
            }
            gvis.mesh.scale.y = Math.min(1, growth.t / CAPTURE_RISE);
            continue;
        }
        releaseGrowthVisual(eid, scene);

        // Only update geometry when dirty
        if (!Zone.dirty[eid]) continue;
        Zone.dirty[eid] = 0;

        const data = world.zoneData.get(eid);
        const pointCount = Zone.pointCount[eid];

        if (!data || pointCount < 3) {
            zoneVisual.mesh.geometry.setDrawRange(0, 0);
            continue;
        }

        updateZoneGeometry(zoneVisual, data, pointCount);
    }
}

function updateZoneGeometry(zoneVisual: ZoneVisual, data: Float32Array, pointCount: number) {
    // Build 2D contour for triangulation.
    // contour.x → world X, contour.y → world Z (mapped from data[y])
    const contour: THREE.Vector2[] = [];
    for (let i = 0; i < pointCount; i++) {
        contour.push(new THREE.Vector2(data[i * 2], data[i * 2 + 1]));
    }

    // Remove duplicate end point if polygon is explicitly closed
    const last = contour[contour.length - 1];
    const first = contour[0];
    if (contour.length > 3 && Math.abs(last.x - first.x) < 1e-6 && Math.abs(last.y - first.y) < 1e-6) {
        contour.pop();
    }

    // More points than the buffers hold would write off the end of the typed
    // arrays, which is silently dropped rather than thrown — a mangled polygon
    // instead of an error. Draw nothing instead.
    if (contour.length > zoneVisual.maxPoints) {
        zoneVisual.mesh.geometry.setDrawRange(0, 0);
        return;
    }

    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    if (faces.length === 0) {
        zoneVisual.mesh.geometry.setDrawRange(0, 0);
        return;
    }

    const N = contour.length;
    const posArr = zoneVisual.positions.array as Float32Array;
    const nrmArr = zoneVisual.normals.array as Float32Array;
    const idxArr = zoneVisual.index.array as Uint16Array;

    // Layout: [0..N) = top verts, [N..2N) = bottom verts, [2N..6N) = side verts (4 per edge)
    // Top face (y = ZONE_HEIGHT)
    for (let i = 0; i < N; i++) {
        const vi = i * 3;
        posArr[vi] = contour[i].x;
        posArr[vi + 1] = ZONE_HEIGHT;
        posArr[vi + 2] = contour[i].y;
        nrmArr[vi] = 0; nrmArr[vi + 1] = 1; nrmArr[vi + 2] = 0;
    }
    // Bottom face (y = 0)
    for (let i = 0; i < N; i++) {
        const vi = (N + i) * 3;
        posArr[vi] = contour[i].x;
        posArr[vi + 1] = 0;
        posArr[vi + 2] = contour[i].y;
        nrmArr[vi] = 0; nrmArr[vi + 1] = -1; nrmArr[vi + 2] = 0;
    }

    let idxCount = 0;

    // Top face indices (reverse winding so front face points +Y)
    for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        idxArr[idxCount++] = f[0];
        idxArr[idxCount++] = f[2];
        idxArr[idxCount++] = f[1];
    }
    // Bottom face indices (same winding as triangulator = front face points -Y)
    for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        idxArr[idxCount++] = N + f[0];
        idxArr[idxCount++] = N + f[1];
        idxArr[idxCount++] = N + f[2];
    }

    // Side walls — each edge becomes a quad (2 triangles)
    const sideBase = 2 * N;
    for (let i = 0; i < N; i++) {
        const next = (i + 1) % N;
        const dx = contour[next].x - contour[i].x;
        const dz = contour[next].y - contour[i].y;
        const len = Math.sqrt(dx * dx + dz * dz);
        const nx = len > 0.001 ? dz / len : 0;
        const nz = len > 0.001 ? -dx / len : 0;

        // 4 verts per side quad
        const v0 = sideBase + i * 4;
        const v1 = v0 + 1;
        const v2 = v0 + 2;
        const v3 = v0 + 3;

        const vi0 = v0 * 3;
        posArr[vi0] = contour[i].x;     posArr[vi0 + 1] = ZONE_HEIGHT; posArr[vi0 + 2] = contour[i].y;
        posArr[vi0 + 3] = contour[i].x; posArr[vi0 + 4] = 0;           posArr[vi0 + 5] = contour[i].y;
        posArr[vi0 + 6] = contour[next].x; posArr[vi0 + 7] = ZONE_HEIGHT; posArr[vi0 + 8] = contour[next].y;
        posArr[vi0 + 9] = contour[next].x; posArr[vi0 + 10] = 0;          posArr[vi0 + 11] = contour[next].y;

        nrmArr[vi0] = nx;     nrmArr[vi0 + 1] = 0; nrmArr[vi0 + 2] = nz;
        nrmArr[vi0 + 3] = nx; nrmArr[vi0 + 4] = 0; nrmArr[vi0 + 5] = nz;
        nrmArr[vi0 + 6] = nx; nrmArr[vi0 + 7] = 0; nrmArr[vi0 + 8] = nz;
        nrmArr[vi0 + 9] = nx; nrmArr[vi0 + 10] = 0; nrmArr[vi0 + 11] = nz;

        idxArr[idxCount++] = v0;
        idxArr[idxCount++] = v1;
        idxArr[idxCount++] = v2;
        idxArr[idxCount++] = v2;
        idxArr[idxCount++] = v1;
        idxArr[idxCount++] = v3;
    }

    uploadPrefix(zoneVisual.positions, 6 * N * 3);
    uploadPrefix(zoneVisual.normals, 6 * N * 3);
    uploadPrefix(zoneVisual.index, idxCount);
    zoneVisual.mesh.geometry.setDrawRange(0, idxCount);
}

/**
 * Dispose zone mesh for an entity.
 */
export function disposeZone(world: GameWorld, eid: number, scene: THREE.Scene) {
    releaseGrowthVisual(eid, scene);
    const zoneVisual = world.zones.get(eid);
    if (!zoneVisual) return;
    scene.remove(zoneVisual.mesh);
    zoneVisual.mesh.geometry.dispose();
    (zoneVisual.mesh.material as THREE.Material).dispose();
    world.zones.delete(eid);
}

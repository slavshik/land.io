import * as THREE from "three";
import { defineQuery } from "bitecs";
import { PlayerData, Zone } from "../components";
import type { GameWorld } from "../world";
import {ZoneVisual} from "../types/ZoneVisual";

const ZONE_HEIGHT = 0.75;
const MAX_ZONE_PTS = 1024;
const MAX_ZONE_VERTS = 6 * MAX_ZONE_PTS;
const MAX_ZONE_INDICES = 12 * MAX_ZONE_PTS;

const zoneQuery = defineQuery([PlayerData, Zone]);

/**
 * Depth bias per player, in units of the smallest resolvable depth difference.
 *
 * Every zone's top face sits at exactly `y = ZONE_HEIGHT`, so two zones that
 * claim the same ground are perfectly coplanar and the depth test has nothing
 * to separate them. Which one survives then comes down to how each polygon
 * happened to be triangulated, and that answer changes as the camera moves —
 * which is what players see as z-fighting: not a static seam but a region that
 * snaps between two colours while the camera follows them.
 *
 * Biasing by player id makes the tie resolve the same way from every camera
 * position. The step is deliberately larger than one unit so the ordering
 * survives drivers that treat the unit generously. Ids share the palette's
 * 16-slot wrap, so two players that collide here already share a colour and
 * their tie is invisible either way.
 *
 * This does not make overlapping zones correct — see docs/RENDER-ZFIGHT.md.
 * It makes them render stably, which is also what keeps the frame steady in
 * the frames between a capture and the cut that resolves it.
 */
const ZONE_DEPTH_BIAS_STEP = 4;

function zoneDepthBias(playerId: number): number {
    const slot = (((playerId - 1) % 16) + 16) % 16;
    return 1 + slot * ZONE_DEPTH_BIAS_STEP;
}

function createZoneVisual(color: number, playerId: number, scene: THREE.Scene): ZoneVisual {
    const zoneMat = new THREE.MeshLambertMaterial({
        color,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: zoneDepthBias(playerId)
    });

    const positions = new THREE.BufferAttribute(new Float32Array(MAX_ZONE_VERTS * 3), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    const normals = new THREE.BufferAttribute(new Float32Array(MAX_ZONE_VERTS * 3), 3);
    normals.setUsage(THREE.DynamicDrawUsage);
    const zoneIndex = new THREE.BufferAttribute(new Uint16Array(MAX_ZONE_INDICES), 1);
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

    return { mesh, positions, normals, index: zoneIndex };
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
            zoneVisual = createZoneVisual(color, PlayerData.id[eid], scene);
            world.zones.set(eid, zoneVisual);
        }

        // Update color, and the depth bias with it — entities are recycled, so
        // a mesh can outlive the player it was built for.
        const color = PlayerData.color[eid];
        const mat = zoneVisual.mesh.material as THREE.MeshLambertMaterial;
        if (mat.color.getHex() !== color) {
            mat.color.set(color);
        }
        const bias = zoneDepthBias(PlayerData.id[eid]);
        if (mat.polygonOffsetUnits !== bias) {
            mat.polygonOffsetUnits = bias;
        }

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

    zoneVisual.positions.needsUpdate = true;
    zoneVisual.normals.needsUpdate = true;
    zoneVisual.index.needsUpdate = true;
    zoneVisual.mesh.geometry.setDrawRange(0, idxCount);
}

/**
 * Dispose zone mesh for an entity.
 */
export function disposeZone(world: GameWorld, eid: number, scene: THREE.Scene) {
    const zoneVisual = world.zones.get(eid);
    if (!zoneVisual) return;
    scene.remove(zoneVisual.mesh);
    zoneVisual.mesh.geometry.dispose();
    (zoneVisual.mesh.material as THREE.Material).dispose();
    world.zones.delete(eid);
}

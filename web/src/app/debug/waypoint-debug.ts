import * as THREE from "three";
import { playerColor } from "../../core/identity/colors";

/**
 * Debug overlay (`?waypoints`): one transparent cell-sized cube per bot
 * waypoint — the loop's two waypoints still ahead, and the point it is
 * steering at otherwise (home, a hunt, or an escape). The engine clears each
 * once reached, so a cube vanishes on the frame the bot gets there.
 */

const MAX_PER_KIND = 128;
// Loop waypoints are fainter than targets, so the two read apart.
const OPACITY = [0.2, 0.4];

let meshes: THREE.InstancedMesh[] = [];
const matrix = new THREE.Matrix4();
const color = new THREE.Color();

export function initWaypointDebug(scene: THREE.Scene, cellSize: number) {
    const geometry = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
    meshes = OPACITY.map(opacity => {
        const material = new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false });
        const mesh = new THREE.InstancedMesh(geometry, material, MAX_PER_KIND);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.renderOrder = 998;
        scene.add(mesh);
        return mesh;
    });
}

/** `data` is flat `[id, kind, x, y]` quads from `Game.bot_waypoints`. */
export function updateWaypointDebug(data: Float32Array | null, cellSize: number) {
    if (!data || meshes.length === 0) return;
    for (const mesh of meshes) mesh.count = 0;
    for (let i = 0; i + 3 < data.length; i += 4) {
        const mesh = meshes[data[i + 1]];
        if (!mesh || mesh.count >= MAX_PER_KIND) continue;
        // World x/y map to three.js x/z; sit the cube on the ground.
        matrix.makeTranslation(data[i + 2], cellSize / 2, data[i + 3]);
        mesh.setMatrixAt(mesh.count, matrix);
        mesh.setColorAt(mesh.count, color.setHex(playerColor(data[i])));
        mesh.count++;
    }
    for (const mesh of meshes) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
}

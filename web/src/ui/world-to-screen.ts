import * as THREE from "three";
import { getCamera } from "../camera";

const _projVec = new THREE.Vector3();

/** Project game world (x, y) to screen pixels, or null when behind the camera. */
export function worldToScreen(worldX: number, worldY: number): { x: number; y: number } | null {
    const cam = getCamera();
    if (!cam) return null;
    // Game world 2D (x, y) maps to 3D (x, 0.5, y) — cube height.
    const v = _projVec.set(worldX, 0.5, worldY);
    v.project(cam);
    if (v.z > 1) return null;
    return {
        x: (v.x * 0.5 + 0.5) * window.innerWidth,
        y: (0.5 - v.y * 0.5) * window.innerHeight,
    };
}

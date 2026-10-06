import * as THREE from "three";
import { getCamera } from "./camera";
import { viewport } from "./viewport";

const _projVec = new THREE.Vector3();

/**
 * Project game world (x, y) to screen pixels, or null when behind the camera.
 * `height` is how far above the ground; the default is the cube's middle.
 */
export function worldToScreen(worldX: number, worldY: number, height = 0.5): { x: number; y: number } | null {
    const cam = getCamera();
    if (!cam) return null;
    // Game world 2D (x, y) maps to 3D (x, height, y).
    const v = _projVec.set(worldX, height, worldY);
    v.project(cam);
    if (v.z > 1) return null;
    return {
        x: (v.x * 0.5 + 0.5) * viewport.width,
        y: (0.5 - v.y * 0.5) * viewport.height,
    };
}

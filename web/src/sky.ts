import * as THREE from "three";
import { BASE_FOLLOW_OFFSET } from "./camera";

/** Clearance between the farthest camera position and the sphere wall. */
const MARGIN = 1.25;

/**
 * A radius that holds the whole field and the camera wherever it follows: a
 * player in the field's far corner puts the camera at the corner plus the
 * follow offset, and that point must still be inside, with room to spare.
 */
export function skyRadius(worldHalf: number): number {
    const o = BASE_FOLLOW_OFFSET;
    const farthest = Math.hypot(worldHalf + Math.abs(o.x), o.y, worldHalf + Math.abs(o.z));
    return farthest * MARGIN;
}

/**
 * The star map on the sphere's inner face: one equirectangular image (2:1,
 * x round the sphere, y pole to pole) from `web/public/textures/`. Relative
 * to the page, like Vite's `base: "./"`, so it works under the site's sub-path.
 */
const STAR_TEXTURE_URL = "./textures/stars.jpg";
/**
 * Multiplies the star map. The Solar System Scope map is photographically
 * dark and is seen through the tinted field, so it is lifted to read.
 */
const STAR_BRIGHTNESS = 1.8;

/**
 * A sphere of `radius` round the origin with the star map inside it. Hidden
 * until the image arrives, and stays hidden if it cannot be loaded. `ready`
 * settles either way, so a deterministic render can wait for it.
 */
export function createStarSphere(
    radius: number,
    renderer: THREE.WebGLRenderer
): { mesh: THREE.Mesh; ready: Promise<void> } {
    const material = new THREE.MeshBasicMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        color: new THREE.Color(STAR_BRIGHTNESS, STAR_BRIGHTNESS, STAR_BRIGHTNESS)
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), material);
    // Drawn first, behind everything, whatever the depth says.
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    mesh.visible = false;

    const ready = new Promise<void>(resolve => {
        new THREE.TextureLoader().load(
            STAR_TEXTURE_URL,
            texture => {
                texture.colorSpace = THREE.SRGBColorSpace;
                // Sharp when seen at a glancing angle near the horizon.
                texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
                material.map = texture;
                material.needsUpdate = true;
                mesh.visible = true;
                resolve();
            },
            undefined,
            () => {
                console.warn(`[sky] star texture not found at ${STAR_TEXTURE_URL}`);
                resolve();
            }
        );
    });
    return { mesh, ready };
}

import * as THREE from "three";

/**
 * Materials for short-lived effects that fade out, such as the capture burst
 * and the death shatter: see-through Lambert, one per effect so its pieces
 * fade together.
 *
 * Pooled and never disposed. three.js frees a shader program when the last
 * material using it is disposed, and nothing else in the scene is
 * see-through Lambert. So an effect that made its own material and disposed
 * it at the end threw the program away every time, and the next capture or
 * death paid a 2–4 ms compile on the frame it started: the hitch after a
 * zone cut. See docs/adr/0076.
 */

const pool: THREE.MeshLambertMaterial[] = [];

/** A fading material in `color`, fully opaque to start. */
export function takeFadeMaterial(color: number): THREE.MeshLambertMaterial {
    const mat = pool.pop() ?? new THREE.MeshLambertMaterial({ transparent: true });
    mat.color.set(color);
    mat.opacity = 1;
    return mat;
}

/** Hand a fading material back once its effect is over. */
export function returnFadeMaterial(mat: THREE.MeshLambertMaterial) {
    pool.push(mat);
}

/**
 * A mesh in a pooled fading material, for `warmUpShaders` to compile before
 * play starts. Remove it once compiled; its material stays in the pool, and
 * with it the program.
 */
export function fadeWarmUpMesh(): THREE.Mesh {
    const mat = takeFadeMaterial(0xffffff);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    mesh.addEventListener("removed", () => {
        mesh.geometry.dispose();
        returnFadeMaterial(mat);
    });
    return mesh;
}

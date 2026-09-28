import type * as THREE from "three";
import { fadeWarmUpMesh } from "../core/scene/fade-materials";
import type { Renderer } from "../core/scene/renderer";

/**
 * Compile the shader programs play needs later, on the first rendered frame,
 * while the lobby is up. Compiling one on first use stalls that frame for a
 * few milliseconds on a desktop, and many more on a phone.
 *
 * Call it after the first frame's systems have run. Instanced meshes they
 * built with nothing to draw yet (skulls, coins, the kill tail) are compiled
 * then, because `compile` ignores the instance count. Short-lived effects
 * get a stand-in mesh, which is in the scene only while `compile` runs,
 * since it skips anything not in the scene.
 */
export function warmUpShaders(renderer: Renderer, camera: THREE.Camera) {
    const meshes = [fadeWarmUpMesh()];
    for (const m of meshes) renderer.scene.add(m);
    renderer.renderer.compile(renderer.scene, camera);
    for (const m of meshes) renderer.scene.remove(m);
}

import * as THREE from "three";

// Base isometric-style follow offset (scaled by cellSize)
export const BASE_FOLLOW_OFFSET = new THREE.Vector3(0, 25, -25);

let _activeCamera: THREE.PerspectiveCamera | null = null;

/** Get the active Three.js camera for projection (used by UI overlay) */
export function getCamera(): THREE.PerspectiveCamera | null {
    return _activeCamera;
}

export class FollowCamera {
    readonly camera: THREE.PerspectiveCamera;
    private target = new THREE.Vector3();
    private followOffset: THREE.Vector3;

    constructor(aspect: number, cellSize: number = 1.0) {
        const cameraScale = 1.0;  // fixed: camera independent of cellSize
        this.followOffset = BASE_FOLLOW_OFFSET.clone().multiplyScalar(cameraScale);
        const farPlane = Math.max(500, 500 * cellSize);
        this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, farPlane);
        this.camera.position.copy(this.followOffset);
        this.camera.lookAt(0, 0, 0);
        _activeCamera = this.camera;

        window.addEventListener("resize", () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
        });
    }

    /** Pull the camera back (`k` > 1) or in, along its follow direction. */
    setZoom(k: number) {
        this.followOffset.copy(BASE_FOLLOW_OFFSET).multiplyScalar(k);
    }

    update(playerPos: THREE.Vector3) {
        this.target.copy(playerPos).add(this.followOffset);
        this.camera.position.copy(this.target);
        this.camera.lookAt(playerPos);
    }
}

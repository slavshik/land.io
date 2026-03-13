import * as THREE from "three";

// Isometric-style follow offset (matches legacy: y=25 up, z=-25 behind)
const FOLLOW_OFFSET = new THREE.Vector3(0, 25, -25);

let _activeCamera: THREE.PerspectiveCamera | null = null;

/** Get the active Three.js camera for projection (used by UI overlay) */
export function getCamera(): THREE.PerspectiveCamera | null {
    return _activeCamera;
}

export class FollowCamera {
    readonly camera: THREE.PerspectiveCamera;
    private target = new THREE.Vector3();

    constructor(aspect: number) {
        this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 500);
        this.camera.position.copy(FOLLOW_OFFSET);
        this.camera.lookAt(0, 0, 0);
        _activeCamera = this.camera;

        window.addEventListener("resize", () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
        });
    }

    update(playerPos: THREE.Vector3) {
        this.target.copy(playerPos).add(FOLLOW_OFFSET);
        this.camera.position.copy(this.target);
        this.camera.lookAt(playerPos);
    }
}

import * as THREE from "three";

// Base isometric-style follow offset (scaled by cellSize)
export const BASE_FOLLOW_OFFSET = new THREE.Vector3(0, 25, -25);

/**
 * A level opens on its whole field from straight above, its extent filling
 * this share of the screen's narrower side: the globe's dive ends framing
 * the country the same way, so one hands over to the other. Then the camera
 * comes down to the player over `INTRO_S` seconds.
 */
export const OVERVIEW_FILL = 0.8;
const INTRO_S = 1.4;

function easeInOut(k: number): number {
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

let _activeCamera: THREE.PerspectiveCamera | null = null;

/** Get the active Three.js camera for projection (used by UI overlay) */
export function getCamera(): THREE.PerspectiveCamera | null {
    return _activeCamera;
}

export class FollowCamera {
    readonly camera: THREE.PerspectiveCamera;
    private target = new THREE.Vector3();
    private followOffset: THREE.Vector3;
    private readonly baseFar: number;
    /** The opening descent: from above `centre`, `height` up. */
    private intro: { centre: THREE.Vector3; height: number; start: number } | null = null;
    private readonly look = new THREE.Vector3();
    private readonly from = new THREE.Vector3();

    constructor(aspect: number, cellSize: number = 1.0) {
        const cameraScale = 1.0;  // fixed: camera independent of cellSize
        this.followOffset = BASE_FOLLOW_OFFSET.clone().multiplyScalar(cameraScale);
        const farPlane = Math.max(500, 500 * cellSize);
        this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, farPlane);
        this.baseFar = farPlane;
        // Screen-up is +z: the same view as the default up for the follow
        // offset, and still defined when looking straight down.
        this.camera.up.set(0, 0, 1);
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

    /** Open on the whole field round `centre` (`extent` across, world
     *  units), then come down to the player. */
    startIntro(centre: THREE.Vector3, extent: number) {
        const fov = this.camera.fov * (Math.PI / 180);
        const across = 2 * Math.tan(fov / 2) * Math.min(1, this.camera.aspect);
        const height = extent / (OVERVIEW_FILL * across);
        this.intro = { centre: centre.clone(), height, start: performance.now() };
        this.camera.far = Math.max(this.baseFar, height * 2);
        this.camera.updateProjectionMatrix();
    }

    /** The descent is still under way. */
    get introducing(): boolean {
        return this.intro !== null;
    }

    update(playerPos: THREE.Vector3) {
        this.target.copy(playerPos).add(this.followOffset);
        const intro = this.intro;
        if (!intro) {
            this.camera.position.copy(this.target);
            this.camera.lookAt(playerPos);
            return;
        }
        const k = Math.min(1, (performance.now() - intro.start) / (INTRO_S * 1000));
        const e = easeInOut(k);
        // Straight down over the field's centre, to the follow view.
        const c = intro.centre;
        this.from.set(c.x, c.y + intro.height, c.z - intro.height * 1e-3);
        this.camera.position.lerpVectors(this.from, this.target, e);
        this.look.lerpVectors(intro.centre, playerPos, e);
        this.camera.lookAt(this.look);
        if (k >= 1) {
            this.intro = null;
            this.camera.far = this.baseFar;
            this.camera.updateProjectionMatrix();
        }
    }
}

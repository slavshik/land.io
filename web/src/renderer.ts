import * as THREE from "three";

const FIELD_COLOR = 0x2a2a4a;
const ZONE_HEIGHT = 0.75;

export class Renderer {
    readonly scene: THREE.Scene;
    readonly renderer: THREE.WebGLRenderer;
    private readonly gridSize: number;
    private readonly cellSize: number;

    // Zone grid cell instances (debug overlay)
    private readonly zoneGridMesh: THREE.InstancedMesh;
    private zoneGridDummy = new THREE.Object3D();

    private minimapCam: THREE.OrthographicCamera;
    private minimapVisible = false;

    constructor(
        canvas: HTMLCanvasElement,
        gridSize: number,
        cellSize: number = 1.0,
        preserveDrawingBuffer: boolean = false
    ) {
        this.gridSize = gridSize;
        this.cellSize = cellSize;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x1a1a2e);

        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            stencil: true,
            preserveDrawingBuffer
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.resize();

        // Lighting
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444466, 1.2);
        hemiLight.position.set(0, 30, 0);
        this.scene.add(hemiLight);

        const dirLight = new THREE.DirectionalLight(0xffffff, 0.6);
        dirLight.position.set(10, 20, 10);
        this.scene.add(dirLight);

        // Field (ground plane)
        const worldSize = gridSize * cellSize;
        const fieldGeo = new THREE.PlaneGeometry(worldSize, worldSize);
        const fieldMat = new THREE.MeshLambertMaterial({ color: FIELD_COLOR });
        const field = new THREE.Mesh(fieldGeo, fieldMat);
        field.rotation.x = -Math.PI / 2;
        this.scene.add(field);

        // Grid lines — half-cell subdivisions
        const GRID_FINE = 0x2a2a3e;
        const gridFine = new THREE.GridHelper(worldSize, gridSize * 2, GRID_FINE, GRID_FINE);
        gridFine.position.y = 0.01;
        this.scene.add(gridFine);

        // Grid lines — full model cells
        const GRID_COARSE = 0x4a4a6e;
        const gridCoarse = new THREE.GridHelper(worldSize, gridSize, GRID_COARSE, GRID_COARSE);
        gridCoarse.position.y = 0.015;
        this.scene.add(gridCoarse);

        // Zone territory — instanced grid cells (debug overlay)
        const maxZoneCells = gridSize * gridSize;
        const zoneGridGeo = new THREE.PlaneGeometry(cellSize, cellSize);
        zoneGridGeo.rotateX(-Math.PI / 2);
        const zoneGridMat = new THREE.MeshLambertMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.08,
            wireframe: true
        });
        this.zoneGridMesh = new THREE.InstancedMesh(zoneGridGeo, zoneGridMat, maxZoneCells);
        this.zoneGridMesh.count = 0;
        this.zoneGridMesh.position.y = ZONE_HEIGHT + 0.01;
        this.zoneGridMesh.frustumCulled = false;
        this.scene.add(this.zoneGridMesh);

        // Minimap: top-down orthographic camera
        const worldExtentHalf = gridSize * cellSize * 0.5;
        const minimapFar = Math.max(100, 100 * cellSize);
        this.minimapCam = new THREE.OrthographicCamera(
            -worldExtentHalf,
            worldExtentHalf,
            worldExtentHalf,
            -worldExtentHalf,
            0.1,
            minimapFar
        );
        this.minimapCam.position.set(0, minimapFar * 0.5, 0);
        this.minimapCam.up.set(0, 0, 1);
        this.minimapCam.lookAt(0, 0, 0);

        window.addEventListener("resize", () => this.resize());
    }

    resize() {
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    }

    updateZoneGrid(gridData: Uint8Array) {
        const cs = this.cellSize;
        const half = this.gridSize * cs * 0.5;
        let count = 0;

        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                const owner = gridData[row * this.gridSize + col];
                if (owner !== 0) {
                    const wx = col * cs - half + cs * 0.5;
                    const wy = row * cs - half + cs * 0.5;
                    this.zoneGridDummy.position.set(wx, 0, wy);
                    this.zoneGridDummy.updateMatrix();
                    this.zoneGridMesh.setMatrixAt(count, this.zoneGridDummy.matrix);
                    count++;
                }
            }
        }

        this.zoneGridMesh.count = count;
        this.zoneGridMesh.instanceMatrix.needsUpdate = true;
    }

    setMinimapVisible(visible: boolean) {
        this.minimapVisible = visible;
    }

    isMinimapVisible(): boolean {
        return this.minimapVisible;
    }

    setMinimapVisible(visible: boolean) {
        this.minimapVisible = visible;
    }

    isMinimapVisible(): boolean {
        return this.minimapVisible;
    }

    render(camera: THREE.Camera) {
        const r = this.renderer;
        const sz = r.getSize(new THREE.Vector2());
        const w = sz.x;
        const h = sz.y;

        // Main render
        r.setViewport(0, 0, w, h);
        r.setScissor(0, 0, w, h);
        r.setScissorTest(false);
        r.render(this.scene, camera);

        // Minimap (top-down preview, bottom-right corner)
        if (this.minimapVisible) {
            const size = Math.min(w, h) * 0.25;
            const padding = 8;
            const mx = w - size - padding;
            const my = padding;

            r.setViewport(mx, my, size, size);
            r.setScissor(mx, my, size, size);
            r.setScissorTest(true);
            r.setClearColor(0x0a0a1e, 1);
            r.clearColor();
            r.render(this.scene, this.minimapCam);
            r.setScissorTest(false);
            r.setClearColor((this.scene.background as THREE.Color).getHex(), 1);
        }
    }
}

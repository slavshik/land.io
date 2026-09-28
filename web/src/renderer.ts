import * as THREE from "three";
import { createSky, createStarSphere, skyRadius } from "./sky";

const FIELD_COLOR = 0x2a2a4a;
/** How much the field tints the sky seen through it. */
const FIELD_OPACITY = 0.18;
const GRID_FINE = 0x8a8ac8;
const GRID_COARSE = 0xb4b4f0;
const BACKGROUND_COLOR = 0x1a1a2e;
const WALL_COLOR = 0x6a6a9e;
/** Tall enough to read as a wall over a zone's edge, low enough not to hide a cube behind it. */
const WALL_HEIGHT = 1.0;
const ZONE_HEIGHT = 0.75;

/** A THREE.Shape from game-space (x, y) pairs, for a mesh laid flat with rotateX(-PI/2). */
function shapeFromGamePoints(flat: ArrayLike<number>): THREE.Shape {
    // rotateX(-PI/2) takes shape (x, sy) to world (x, 0, -sy), and game y is
    // world z, so the shape takes -y.
    const shape = new THREE.Shape();
    for (let i = 0; i < flat.length; i += 2) {
        if (i === 0) shape.moveTo(flat[i], -flat[i + 1]);
        else shape.lineTo(flat[i], -flat[i + 1]);
    }
    shape.closePath();
    return shape;
}

/** Vertical quads along a closed game-space outline, from the ground to `height`. */
function wallGeometry(flat: ArrayLike<number>, height: number): THREE.BufferGeometry {
    const n = flat.length / 2;
    const pos = new Float32Array(n * 6 * 3);
    let o = 0;
    const put = (x: number, y: number, z: number) => {
        pos[o++] = x;
        pos[o++] = y;
        pos[o++] = z;
    };
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = flat[2 * i], az = flat[2 * i + 1];
        const bx = flat[2 * j], bz = flat[2 * j + 1];
        put(ax, 0, az); put(bx, 0, bz); put(bx, height, bz);
        put(ax, 0, az); put(bx, height, bz); put(ax, height, az);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
}

/**
 * Grid lines every `step` across the world, clipped to a convex game-space
 * outline, as world-space line segments at height `y`. Clipped here rather
 * than covered with a mask outside the field, because the field is see-through
 * and a mask would hide the sky.
 */
function gridLinesInField(outline: ArrayLike<number>, half: number, step: number, y: number): THREE.BufferGeometry {
    const n = outline.length / 2;
    /** The span of the outline along the line `axis = c` (0: x = c, 1: y = c). */
    const span = (axis: 0 | 1, c: number): [number, number] | null => {
        let lo = Infinity;
        let hi = -Infinity;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const a0 = outline[2 * i + axis], a1 = outline[2 * j + axis];
            const b0 = outline[2 * i + 1 - axis], b1 = outline[2 * j + 1 - axis];
            if (c < Math.min(a0, a1) || c > Math.max(a0, a1)) continue;
            if (a0 === a1) {
                // The edge lies along the line itself: all of it counts.
                lo = Math.min(lo, b0, b1);
                hi = Math.max(hi, b0, b1);
                continue;
            }
            const b = b0 + ((b1 - b0) * (c - a0)) / (a1 - a0);
            lo = Math.min(lo, b);
            hi = Math.max(hi, b);
        }
        return hi > lo ? [lo, hi] : null;
    };
    const pts: number[] = [];
    const lines = Math.round((half * 2) / step);
    for (let k = 0; k <= lines; k++) {
        const c = -half + k * step;
        const vx = span(0, c);
        if (vx) pts.push(c, y, vx[0], c, y, vx[1]);
        const hz = span(1, c);
        if (hz) pts.push(hz[0], y, c, hz[1], y, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return geo;
}

export class Renderer {
    readonly scene: THREE.Scene;
    readonly renderer: THREE.WebGLRenderer;
    private readonly gridSize: number;
    private readonly cellSize: number;

    /**
     * Debug overlay marking which grid cells a player owns. Off unless
     * `?cells` in a debug build — see the note where it is built.
     */
    private readonly zoneGridMesh: THREE.InstancedMesh | null;
    private zoneGridDummy = new THREE.Object3D();

    private readonly sky: THREE.Object3D;
    /** Grid lines; too dense to read at minimap size, where they fill it solid. */
    private readonly grid = new THREE.Group();
    private minimapCam: THREE.OrthographicCamera;
    private minimapVisible = false;

    constructor(
        canvas: HTMLCanvasElement,
        gridSize: number,
        cellSize: number = 1.0,
        preserveDrawingBuffer: boolean = false,
        showCellGrid: boolean = false,
        /** Field outline, flat game-space x, y pairs. Absent = the square world. */
        field?: ArrayLike<number>
    ) {
        this.gridSize = gridSize;
        this.cellSize = cellSize;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(BACKGROUND_COLOR);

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

        // Field (ground), shaped like the engine's field polygon.
        const worldSize = gridSize * cellSize;
        const half = worldSize * 0.5;
        const outline = field && field.length >= 6
            ? field
            : [-half, -half, half, -half, half, half, -half, half];
        // The whole game, camera included, sits inside a wireframe sphere,
        // seen below through the field.
        const radius = skyRadius(half);
        this.sky = new THREE.Group();
        this.sky.add(createStarSphere(radius, this.renderer), createSky(radius));
        this.scene.add(this.sky);

        // The field is a faint tinted glass: it reads as a floor, but the sky
        // shows through. No depth write, so it never hides the sky or lines.
        const fieldGeo = new THREE.ShapeGeometry(shapeFromGamePoints(outline));
        fieldGeo.rotateX(-Math.PI / 2);
        this.scene.add(new THREE.Mesh(fieldGeo, new THREE.MeshBasicMaterial({
            color: FIELD_COLOR,
            transparent: true,
            opacity: FIELD_OPACITY,
            depthWrite: false
        })));

        // A low wall along the edge: it no longer kills, it stops you.
        const wall = new THREE.Mesh(
            wallGeometry(outline, WALL_HEIGHT),
            new THREE.MeshLambertMaterial({ color: WALL_COLOR, side: THREE.DoubleSide })
        );
        this.scene.add(wall);

        // Grid lines, clipped to the field: half-cell subdivisions faint, full
        // model cells brighter. Translucent, so the sky glows between them.
        const gridLines = (step: number, y: number, color: number, opacity: number) =>
            new THREE.LineSegments(
                gridLinesInField(outline, half, step, y),
                new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
            );
        this.grid.add(gridLines(cellSize / 2, 0.01, GRID_FINE, 0.25));
        this.grid.add(gridLines(cellSize, 0.015, GRID_COARSE, 0.55));
        this.scene.add(this.grid);

        // Zone territory — one quad per owned grid cell, behind `?cells`.
        //
        // This used to be on always, and it was the source of the stray
        // diagonal hairlines drifting across empty ground. A `wireframe` plane
        // draws both its triangles' edges, hypotenuse included; its four outer
        // edges land exactly on the coarse grid lines above, because both are
        // one cell wide — so the only thing the wireframe ever added to the
        // grid already drawn was the diagonal. And it sits at
        // `ZONE_HEIGHT + 0.01` for every cell the *grid* calls owned, which
        // outlives the polygon that stamped it (see the open zone-cut record,
        // docs/adr/0022) — hence diagonals hanging in the air over ground
        // with no zone under it at all.
        //
        // Kept as a diagnostic, because that divergence between grid ownership
        // and zone polygons is an open bug and this is what shows it. Filled
        // rather than wireframe now: "which cells are owned" is the question it
        // answers, and an outline flush with the grid lines could not answer it.
        if (__DEBUG__ && showCellGrid) {
            const maxZoneCells = gridSize * gridSize;
            const zoneGridGeo = new THREE.PlaneGeometry(cellSize, cellSize);
            zoneGridGeo.rotateX(-Math.PI / 2);
            const zoneGridMat = new THREE.MeshLambertMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.08,
                depthWrite: false
            });
            this.zoneGridMesh = new THREE.InstancedMesh(zoneGridGeo, zoneGridMat, maxZoneCells);
            this.zoneGridMesh.count = 0;
            this.zoneGridMesh.position.y = ZONE_HEIGHT + 0.01;
            this.zoneGridMesh.frustumCulled = false;
            this.scene.add(this.zoneGridMesh);
        } else {
            this.zoneGridMesh = null;
        }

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
        if (!this.zoneGridMesh) return;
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
            // The minimap is a plan of the field: no sky, no grid lines.
            this.sky.visible = false;
            this.grid.visible = false;
            r.render(this.scene, this.minimapCam);
            this.sky.visible = true;
            this.grid.visible = true;
            r.setScissorTest(false);
            r.setClearColor((this.scene.background as THREE.Color).getHex(), 1);
        }
    }
}

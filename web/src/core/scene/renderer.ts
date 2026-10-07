import * as THREE from "three";
import { DEFAULT_GROUND, GROUNDS, paintSurface, type GroundName } from "./ground";

const BACKGROUND_COLOR = 0x1a1a2e;
/** How far the plain runs past the field: beyond anything the camera sees,
 *  even from the level's opening overview. */
const PLAIN_MARGIN = 120;
/** World units one grass tile of the plain covers. */
const PLAIN_TILE = 2.5;
/** Tall enough to read as a wall over a zone's edge, low enough not to hide a cube behind it. */
const WALL_HEIGHT = 1.0;
const ZONE_HEIGHT = 0.75;

/** Highest drawing-buffer pixels per CSS pixel; also where play starts. */
const MAX_PIXEL_RATIO = 2;
/** Lowest the resolution steps down to. */
const MIN_PIXEL_RATIO = 1;
const PIXEL_RATIO_STEP = 0.25;
/** Seconds of play judged at once. */
const RESOLUTION_WINDOW_S = 2;
/** A window averaging fewer frames a second than this steps resolution down. */
const RESOLUTION_MIN_FPS = 50;
/** Longer frames are stalls (a level loading, a tab coming back), not load. */
const RESOLUTION_STALL_S = 0.1;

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

/** A wide square at the wall tops with the field's outline cut out of it,
 *  so the field reads as a pit sunk in a plain. */
function plainGeometry(outline: ArrayLike<number>, half: number): THREE.BufferGeometry {
    const h = half * 2 + PLAIN_MARGIN;
    const plain = shapeFromGamePoints([-h, -h, h, -h, h, h, -h, h]);
    plain.holes.push(new THREE.Path(shapeFromGamePoints(outline).getPoints()));
    const geo = new THREE.ShapeGeometry(plain);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, WALL_HEIGHT, 0);
    return geo;
}

/** The field outline, or the whole square world when there is none. */
function outlineOrSquare(field: ArrayLike<number> | undefined, half: number): ArrayLike<number> {
    return field && field.length >= 6 ? field : [-half, -half, half, -half, half, half, -half, half];
}

/** The floor inside `outline`, laid flat, with UVs in world units so one
 *  checker tile covers one grid cell on any level. */
function floorGeometry(outline: ArrayLike<number>, cellSize: number): THREE.BufferGeometry {
    const geo = new THREE.ShapeGeometry(shapeFromGamePoints(outline));
    const positions = geo.getAttribute("position");
    const uv = geo.getAttribute("uv");
    const period = 2 * cellSize;
    for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, positions.getX(i) / period, positions.getY(i) / period);
    }
    geo.rotateX(-Math.PI / 2);
    return geo;
}

export class Renderer {
    readonly scene: THREE.Scene;
    readonly renderer: THREE.WebGLRenderer;
    /** Resolves once the field's textures are in: the tiles are painted at
     *  start-up, so at once. Kept for deterministic renders to wait on. */
    readonly fieldTextureReady: Promise<void> = Promise.resolve();
    private gridSize: number;
    private cellSize: number;
    private readonly floor: THREE.Mesh;
    private readonly wall: THREE.Mesh;
    private readonly plain: THREE.Mesh;
    private readonly tiles: THREE.CanvasTexture;
    private readonly grass: THREE.CanvasTexture;
    private ground: GroundName | null = null;
    private pixelRatio: number;
    private windowTime = 0;
    private windowFrames = 0;

    /**
     * Debug overlay marking which grid cells a player owns. Off unless
     * `?cells` in a debug build — see the note where it is built.
     */
    private readonly zoneGridMesh: THREE.InstancedMesh | null;
    private zoneGridDummy = new THREE.Object3D();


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
        this.pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
        this.renderer.setPixelRatio(this.pixelRatio);
        this.resize();

        // Lighting
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444466, 1.2);
        hemiLight.position.set(0, 30, 0);
        this.scene.add(hemiLight);

        const dirLight = new THREE.DirectionalLight(0xffffff, 0.6);
        dirLight.position.set(10, 20, 10);
        this.scene.add(dirLight);

        // Field (ground), shaped like the engine's field polygon.
        const half = gridSize * cellSize * 0.5;
        const outline = outlineOrSquare(field, half);
        // The SVG outline defines the floor: checker tiles, one per grid cell.
        // Mipmaps plus modest anisotropy keep the grout lines stable at the
        // camera's grazing angle on mobile GPUs.
        const anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
        const surface = () => {
            const tex = new THREE.CanvasTexture(document.createElement("canvas"));
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.anisotropy = anisotropy;
            return tex;
        };
        const tiles = (this.tiles = surface());
        this.grass = surface();
        // The plain's UVs are world units: a 2×2-tile texture spans two tiles.
        this.grass.repeat.setScalar(1 / (2 * PLAIN_TILE));
        this.floor = new THREE.Mesh(floorGeometry(outline, cellSize), new THREE.MeshBasicMaterial({
            map: tiles,
            // Drawn first and never hides the trails or zones drawn after it.
            depthWrite: false
        }));
        this.floor.renderOrder = -1;
        this.scene.add(this.floor);

        // A low wall along the edge: it no longer kills, it stops you.
        this.wall = new THREE.Mesh(
            wallGeometry(outline, WALL_HEIGHT),
            new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
        );
        this.scene.add(this.wall);

        // The plain round the field, flush with the wall tops: the walls are
        // the sides of the field's pit, and there is nothing beyond to see.
        // Unlit and textured like the floor, so it shares the floor's shader.
        this.plain = new THREE.Mesh(plainGeometry(outline, half), new THREE.MeshBasicMaterial({ map: this.grass }));
        this.scene.add(this.plain);
        this.setGround(DEFAULT_GROUND);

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

        window.addEventListener("resize", () => this.resize());
    }

    resize() {
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    }

    /**
     * A new level's world: floor, wall and plain rebuilt for its outline.
     * Materials and textures stay, so no shader compiles.
     */
    setField(gridSize: number, cellSize: number, field: ArrayLike<number>) {
        this.gridSize = gridSize;
        this.cellSize = cellSize;
        const half = gridSize * cellSize * 0.5;
        const outline = outlineOrSquare(field, half);
        this.floor.geometry.dispose();
        this.floor.geometry = floorGeometry(outline, cellSize);
        this.wall.geometry.dispose();
        this.wall.geometry = wallGeometry(outline, WALL_HEIGHT);
        this.plain.geometry.dispose();
        this.plain.geometry = plainGeometry(outline, half);
    }

    /** Dress the field in a level's ground: repaint the floor and the plain,
     *  recolour the walls. Texture uploads, no shader compile. */
    setGround(name: GroundName) {
        if (name === this.ground) return;
        this.ground = name;
        const theme = GROUNDS[name];
        for (const [tex, look] of [
            [this.tiles, theme.floor],
            [this.grass, theme.plain]
        ] as const) {
            paintSurface(tex.image as HTMLCanvasElement, look);
            tex.needsUpdate = true;
        }
        (this.wall.material as THREE.MeshLambertMaterial).color.setHex(theme.wall);
    }

    updateZoneGrid(gridData: Uint8Array) {
        if (!this.zoneGridMesh) return;
        const cs = this.cellSize;
        const half = this.gridSize * cs * 0.5;
        // Sized for the first level's grid; a bigger one shows what fits.
        const capacity = this.zoneGridMesh.instanceMatrix.count;
        let count = 0;

        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                const owner = gridData[row * this.gridSize + col];
                if (owner !== 0 && count < capacity) {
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

    render(camera: THREE.Camera) {
        this.renderer.render(this.scene, camera);
    }

    /**
     * Dynamic resolution (ADR 117): told the length of each frame of play,
     * it lowers the drawing buffer's pixel ratio a step whenever a window of
     * play runs below `RESOLUTION_MIN_FPS`. A phone's screen is two to three
     * device pixels per CSS pixel; filling all of them, multisampled, is more
     * than a budget GPU manages at 60 fps, and on a small screen the drop is
     * hard to see. It never steps back up, so it cannot oscillate.
     */
    noteFrame(dt: number) {
        if (this.pixelRatio <= MIN_PIXEL_RATIO || dt <= 0 || dt > RESOLUTION_STALL_S) return;
        this.windowTime += dt;
        this.windowFrames++;
        if (this.windowTime < RESOLUTION_WINDOW_S) return;
        const fps = this.windowFrames / this.windowTime;
        this.windowTime = 0;
        this.windowFrames = 0;
        if (fps >= RESOLUTION_MIN_FPS) return;
        this.pixelRatio = Math.max(MIN_PIXEL_RATIO, this.pixelRatio - PIXEL_RATIO_STEP);
        this.renderer.setPixelRatio(this.pixelRatio);
    }
}

import * as THREE from "three";
import zoneCutoutVertexShader from "./shaders/zone-cutout.vert.glsl?raw";
import zoneCutoutFragmentShader from "./shaders/zone-cutout.frag.glsl?raw";

const FIELD_COLOR = 0x2a2a4a;
const CUBE_SIZE = 1.0;
const CUBE_Y = 0.5;
const TRAIL_HEIGHT = 0.05;
const ZONE_HEIGHT = 0.75;
const LIGHT_POS = new THREE.Vector3(0, 30, 0);

// Bot ray debug constants (renderer-side, matching Rust HUNT_RAY_*_CELLS)
const RAY_Y = 0.4;
const RAY_FORWARD_CELLS = 5.0;
const RAY_SIDE_CELLS = 6.0;
const RAY_FORWARD_COLOR = 0xff4444; // red
const RAY_LEFT_COLOR = 0x44ff44; // green
const RAY_RIGHT_COLOR = 0x4444ff; // blue

export interface PlayerVisuals {
    cube: THREE.Mesh;
    trailMesh: THREE.Mesh;
    grooveMesh: THREE.Mesh; // dark overlay trail above zone
    trailPositions: THREE.BufferAttribute;
    trailIndex: THREE.BufferAttribute;
    groovePositions: THREE.BufferAttribute;
    grooveIndex: THREE.BufferAttribute;
    taperScratch: Float32Array;
    zoneMesh: THREE.Mesh;
    color: number;
    trailDataTex: THREE.DataTexture;
    rawTrailData: Float32Array | null;
    rawTrailCount: number;
}

const MAX_TRAIL_VERTS = 4096;
const MAX_TRAIL_SEGMENTS = 128; // max trail points for cutout shader
const TRAIL_CUT_WIDTH = CUBE_SIZE * 0.5; // half-width of trail cutout (matches trail width)

export class Renderer {
    readonly scene: THREE.Scene;
    readonly renderer: THREE.WebGLRenderer;
    private playerVisuals: Map<number, PlayerVisuals> = new Map();
    private readonly gridSize: number;

    // Zone grid cell instances (debug overlay)
    private readonly zoneGridMesh: THREE.InstancedMesh;
    private zoneGridDummy = new THREE.Object3D();

    private readonly cellSize: number;

    // Bot ray debug visualization
    private readonly botRayGroup: THREE.Group;
    private botRayLines: Map<number, [THREE.Line, THREE.Line, THREE.Line]> = new Map();
    private grooveNormalTex: THREE.Texture;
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
        hemiLight.position.copy(LIGHT_POS);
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

        // Grid lines — half-cell subdivisions (thin, subtle)
        const GRID_FINE = 0x2a2a3e;
        const gridFine = new THREE.GridHelper(worldSize, gridSize * 2, GRID_FINE, GRID_FINE);
        gridFine.position.y = 0.01;
        this.scene.add(gridFine);

        // Grid lines — full model cells (brighter, more visible)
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

        // Bot ray debug group (hidden by default, toggle with 'R')
        this.botRayGroup = new THREE.Group();
        this.botRayGroup.visible = false;
        this.scene.add(this.botRayGroup);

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

        // Groove normal map for zone cutout
        this.grooveNormalTex = new THREE.TextureLoader().load("/groove-normal.png");
        this.grooveNormalTex.minFilter = THREE.LinearFilter;
        this.grooveNormalTex.magFilter = THREE.LinearFilter;
        this.grooveNormalTex.wrapS = THREE.ClampToEdgeWrapping;

        window.addEventListener("resize", () => this.resize());
    }

    resize() {
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    }

    ensurePlayer(id: number, color: number): PlayerVisuals {
        let vis = this.playerVisuals.get(id);
        if (vis) {
            if (vis.color !== color) {
                (vis.cube.material as THREE.MeshLambertMaterial).color.set(color);
                (vis.trailMesh.material as THREE.MeshLambertMaterial).color.set(color);
                (vis.zoneMesh.material as THREE.MeshLambertMaterial).color.set(color);
                vis.color = color;
            }
            return vis;
        }

        // Player cube
        const cubeGeo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
        const cubeMat = new THREE.MeshLambertMaterial({ color });
        const cube = new THREE.Mesh(cubeGeo, cubeMat);
        cube.position.y = CUBE_Y;
        this.scene.add(cube);

        // Trail mesh
        const trailGeo = new THREE.BufferGeometry();
        const trailPositions = new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_VERTS * 3), 3);
        trailPositions.setUsage(THREE.DynamicDrawUsage);
        trailGeo.setAttribute("position", trailPositions);

        const trailIndex = new THREE.BufferAttribute(new Uint16Array((MAX_TRAIL_VERTS / 2) * 6), 1);
        trailIndex.setUsage(THREE.DynamicDrawUsage);
        trailGeo.setIndex(trailIndex);

        const trailMat = new THREE.MeshLambertMaterial({
            color,
            side: THREE.DoubleSide,
            transparent: true
        });
        const trailMesh = new THREE.Mesh(trailGeo, trailMat);
        trailMesh.frustumCulled = false;
        trailMesh.renderOrder = 3; // render trail on top of groove
        this.scene.add(trailMesh);

        // Groove overlay — same shape as trail but dark, semi-transparent, just above zone
        const grooveGeo = new THREE.BufferGeometry();
        const groovePositions = new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_VERTS * 3), 3);
        groovePositions.setUsage(THREE.DynamicDrawUsage);
        grooveGeo.setAttribute("position", groovePositions);
        const grooveIndex = new THREE.BufferAttribute(
            new Uint16Array((MAX_TRAIL_VERTS / 2) * 6),
            1
        );
        grooveIndex.setUsage(THREE.DynamicDrawUsage);
        grooveGeo.setIndex(grooveIndex);
        const grooveMat = new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 0.35,
            side: THREE.DoubleSide,
            depthWrite: false
        });
        const grooveMesh = new THREE.Mesh(grooveGeo, grooveMat);
        grooveMesh.frustumCulled = false;
        grooveMesh.renderOrder = 2; // render after zones (stencil test)
        this.scene.add(grooveMesh);

        // Trail data texture for zone cutout shader (RGBA float, 1D)
        const trailTexData = new Float32Array(MAX_TRAIL_SEGMENTS * 4);
        const trailDataTex = new THREE.DataTexture(
            trailTexData,
            MAX_TRAIL_SEGMENTS,
            1,
            THREE.RGBAFormat,
            THREE.FloatType
        );
        trailDataTex.minFilter = THREE.NearestFilter;
        trailDataTex.magFilter = THREE.NearestFilter;
        trailDataTex.needsUpdate = true;

        // Zone polygon mesh (flat color, cutout shader disabled temporarily)
        const c = new THREE.Color(color);
        const zoneMat = new THREE.MeshLambertMaterial({
            color: c,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1
        });
        const zoneMesh = new THREE.Mesh(new THREE.BufferGeometry(), zoneMat);
        zoneMesh.position.y = 0;
        zoneMesh.frustumCulled = false;
        zoneMesh.renderOrder = 1; // render zones first to write stencil
        this.scene.add(zoneMesh);

        const taperScratch = new Float32Array((MAX_TRAIL_VERTS / 2 + 2) * 3);

        vis = {
            cube,
            trailMesh,
            grooveMesh,
            trailPositions,
            trailIndex,
            groovePositions,
            grooveIndex,
            taperScratch,
            zoneMesh,
            color,
            trailDataTex,
            rawTrailData: null,
            rawTrailCount: 0
        };
        this.playerVisuals.set(id, vis);
        return vis;
    }

    removePlayer(id: number) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        this.scene.remove(vis.cube);
        vis.cube.geometry.dispose();
        (vis.cube.material as THREE.Material).dispose();

        this.scene.remove(vis.trailMesh);
        vis.trailMesh.geometry.dispose();
        (vis.trailMesh.material as THREE.Material).dispose();

        this.scene.remove(vis.grooveMesh);
        vis.grooveMesh.geometry.dispose();
        (vis.grooveMesh.material as THREE.Material).dispose();

        this.scene.remove(vis.zoneMesh);
        vis.zoneMesh.geometry.dispose();
        (vis.zoneMesh.material as THREE.Material).dispose();

        this.playerVisuals.delete(id);
    }

    /**
     * Update all player cubes from the flat players buffer.
     * Layout per player: [x, y, angle, alive, id] (stride floats).
     */
    updatePlayers(data: Float32Array, count: number, stride: number) {
        for (let i = 0; i < count; i++) {
            const off = i * stride;
            const px = data[off];
            const py = data[off + 1];
            const angle = data[off + 2];
            const alive = data[off + 3] > 0;
            const id = data[off + 4];

            const vis = this.playerVisuals.get(id);
            if (!vis) continue;

            vis.cube.position.set(px, CUBE_Y, py);
            vis.cube.visible = alive;
            vis.cube.rotation.y = Math.atan2(-Math.cos(angle), -Math.sin(angle));
        }
    }

    /**
     * Update trail mesh for a specific player.
     * Same taper logic as before, but per player with their color.
     * grooveData: sampled trail points over foreign zones [x,y,...] with NaN separators between runs.
     */
    updateTrail(
        id: number,
        data: Float32Array | null,
        count: number,
        grooveData: Float32Array | null = null
    ) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        if (!data || count < 2) {
            vis.trailMesh.geometry.setDrawRange(0, 0);
            vis.grooveMesh.geometry.setDrawRange(0, 0);
            vis.rawTrailData = null;
            vis.rawTrailCount = 0;
            return;
        }

        const TRAIL_WIDTH = CUBE_SIZE;
        const hw = TRAIL_WIDTH * 0.5;
        const pos = vis.trailPositions.array as Float32Array;
        const idx = vis.trailIndex.array as Uint16Array;
        const maxPts = MAX_TRAIL_VERTS / 2;
        const pts = Math.min(count, maxPts);

        let taperCount = 0;
        const taperBuf = vis.taperScratch;

        if (pts >= 2) {
            const [x0, y0, x1, y1] = data;
            const dx = x1 - x0;
            const dy = y1 - y0;
            const len = Math.sqrt(dx * dx + dy * dy);

            if (len > 0.001) {
                const nx = dx / len;
                const ny = dy / len;
                const ai = taperCount * 3;
                taperBuf[ai] = x0 - nx * CUBE_SIZE;
                taperBuf[ai + 1] = y0 - ny * CUBE_SIZE;
                taperBuf[ai + 2] = 0;
                taperCount++;
            }

            const ei = taperCount * 3;
            taperBuf[ei] = x0;
            taperBuf[ei + 1] = y0;
            taperBuf[ei + 2] = hw;
            taperCount++;

            if (len > CUBE_SIZE) {
                const t = CUBE_SIZE / len;
                const ti = taperCount * 3;
                taperBuf[ti] = x0 + dx * t;
                taperBuf[ti + 1] = y0 + dy * t;
                taperBuf[ti + 2] = hw;
                taperCount++;
            }

            for (let i = 1; i < pts; i++) {
                const si = taperCount * 3;
                taperBuf[si] = data[i * 2];
                taperBuf[si + 1] = data[i * 2 + 1];
                taperBuf[si + 2] = hw;
                taperCount++;
            }
        } else if (pts === 1) {
            taperBuf[0] = data[0];
            taperBuf[1] = data[1];
            taperBuf[2] = 0;
            taperCount = 1;
        }

        const totalPts = Math.min(taperCount, MAX_TRAIL_VERTS / 2);

        for (let i = 0; i < totalPts; i++) {
            const bi = i * 3;
            const x = taperBuf[bi],
                y = taperBuf[bi + 1];

            let pnx = 0,
                pnz = 0;
            if (i < totalPts - 1) {
                const ni = (i + 1) * 3;
                const dx = taperBuf[ni] - x;
                const dy = taperBuf[ni + 1] - y;
                const len = Math.sqrt(dx * dx + dy * dy);
                if (len > 0.001) {
                    pnx = -dy / len;
                    pnz = dx / len;
                }
            } else if (i > 0) {
                const pi = (i - 1) * 3;
                const dx = x - taperBuf[pi];
                const dy = y - taperBuf[pi + 1];
                const len = Math.sqrt(dx * dx + dy * dy);
                if (len > 0.001) {
                    pnx = -dy / len;
                    pnz = dx / len;
                }
            }

            const w = taperBuf[bi + 2];

            const vi = i * 2 * 3;
            pos[vi] = x + pnx * w;
            pos[vi + 1] = TRAIL_HEIGHT;
            pos[vi + 2] = y + pnz * w;
            pos[vi + 3] = x - pnx * w;
            pos[vi + 4] = TRAIL_HEIGHT;
            pos[vi + 5] = y - pnz * w;

            if (i < totalPts - 1) {
                const ii = i * 6;
                const v = i * 2;
                idx[ii] = v;
                idx[ii + 1] = v + 1;
                idx[ii + 2] = v + 2;
                idx[ii + 3] = v + 1;
                idx[ii + 4] = v + 3;
                idx[ii + 5] = v + 2;
            }
        }

        vis.trailPositions.needsUpdate = true;
        vis.trailIndex.needsUpdate = true;
        vis.trailMesh.geometry.setDrawRange(0, (totalPts - 1) * 6);

        // Groove overlay — pre-computed sampled points over foreign zones.
        // grooveData format: [x0,y0, x1,y1, ..., NaN,NaN, x10,y10, ...] — NaN pairs separate runs.
        const GROOVE_Y = ZONE_HEIGHT + 0.005;
        const gpos = vis.groovePositions.array as Float32Array;
        const gidx = vis.grooveIndex.array as Uint16Array;

        let grooveVerts = 0;
        let grooveIdxCount = 0;

        if (grooveData && grooveData.length >= 4) {
            const ghw = CUBE_SIZE * 0.5;
            const floatCount = grooveData.length;

            // Parse runs separated by NaN pairs
            let runStartIdx = 0; // index into grooveData (in floats)
            let i = 0;
            while (i < floatCount) {
                // Find end of this run (NaN or end of data)
                let runEnd = i;
                while (runEnd < floatCount && !isNaN(grooveData[runEnd])) {
                    runEnd += 2;
                }

                const runPts = (runEnd - i) / 2;
                if (runPts >= 2) {
                    const runOff = i;
                    const runStartVert = grooveVerts;

                    for (let j = 0; j < runPts; j++) {
                        const fi = runOff + j * 2;
                        const px = grooveData[fi],
                            py = grooveData[fi + 1];

                        let pnx = 0,
                            pnz = 0;
                        if (j < runPts - 1) {
                            const nx = grooveData[fi + 2] - px;
                            const ny = grooveData[fi + 3] - py;
                            const len = Math.sqrt(nx * nx + ny * ny);
                            if (len > 0.001) {
                                pnx = -ny / len;
                                pnz = nx / len;
                            }
                        } else if (j > 0) {
                            const nx = px - grooveData[fi - 2];
                            const ny = py - grooveData[fi - 1];
                            const len = Math.sqrt(nx * nx + ny * ny);
                            if (len > 0.001) {
                                pnx = -ny / len;
                                pnz = nx / len;
                            }
                        }

                        const vi = grooveVerts * 2 * 3;
                        gpos[vi] = px + pnx * ghw;
                        gpos[vi + 1] = GROOVE_Y;
                        gpos[vi + 2] = py + pnz * ghw;
                        gpos[vi + 3] = px - pnx * ghw;
                        gpos[vi + 4] = GROOVE_Y;
                        gpos[vi + 5] = py - pnz * ghw;

                        if (j > 0) {
                            const v = grooveVerts * 2;
                            const ii = grooveIdxCount;
                            gidx[ii] = v - 2;
                            gidx[ii + 1] = v - 1;
                            gidx[ii + 2] = v;
                            gidx[ii + 3] = v - 1;
                            gidx[ii + 4] = v + 1;
                            gidx[ii + 5] = v;
                            grooveIdxCount += 6;
                        }
                        grooveVerts++;
                    }
                }

                // Skip NaN separator
                i = runEnd + 2;
            }
        }

        vis.groovePositions.needsUpdate = true;
        vis.grooveIndex.needsUpdate = true;
        vis.grooveMesh.geometry.setDrawRange(0, grooveIdxCount);

        // Store raw trail data for cross-player zone cutout
        vis.rawTrailData = data;
        vis.rawTrailCount = count;
    }

    /**
     * Update zone cutout textures: all foreign trail segments.
     * Points written sequentially per trail, with degenerate gap between trails.
     * Shader steps by 1, AABB reject + degenerate skip handle the rest.
     */
    updateZoneCutouts() {
        // Cutout shader temporarily disabled — zones use flat MeshLambertMaterial
    }

    /**
     * Update zone polygon for a specific player.
     */
    updateZonePolygon(id: number, data: Float32Array, pointCount: number, color: number) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        vis.zoneMesh.geometry.dispose();

        if (pointCount < 3) {
            vis.zoneMesh.geometry = new THREE.BufferGeometry();
            return;
        }

        const shape = new THREE.Shape();
        shape.moveTo(data[0], -data[1]);
        for (let i = 1; i < pointCount; i++) {
            shape.lineTo(data[i * 2], -data[i * 2 + 1]);
        }
        shape.closePath();

        const geo = new THREE.ExtrudeGeometry(shape, {
            depth: ZONE_HEIGHT,
            bevelEnabled: false
        });
        geo.rotateX(-Math.PI / 2);
        geo.computeBoundingBox();
        const minY = geo.boundingBox!.min.y;
        geo.translate(0, -minY, 0);

        vis.zoneMesh.geometry = geo;
        vis.zoneMesh.position.y = 0;

        // Update color if changed
        if (vis.color !== color) {
            const zoneMat = vis.zoneMesh.material as THREE.MeshLambertMaterial;
            zoneMat.color.set(color);
        }
    }

    /**
     * Visual indicator for bot hunting mode — bright red emissive glow on cube.
     */
    setPlayerHunting(id: number, hunting: boolean) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        const mat = vis.cube.material as THREE.MeshLambertMaterial;
        if (hunting) {
            mat.emissive.set(0xff0000);
            mat.emissiveIntensity = 0.8;
        } else {
            mat.emissive.set(0x000000);
            mat.emissiveIntensity = 0;
        }
    }

    setTrailOpacity(id: number, opacity: number) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        const mat = vis.trailMesh.material as THREE.MeshLambertMaterial;
        mat.opacity = opacity;
    }

    clearZonePolygon(id: number) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        vis.zoneMesh.geometry.dispose();
        vis.zoneMesh.geometry = new THREE.BufferGeometry();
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

    /**
     * Update a single player's cube transform from ECS data.
     */
    updatePlayerTransform(id: number, x: number, y: number, angle: number, alive: boolean) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        vis.cube.position.set(x, CUBE_Y, y);
        vis.cube.visible = alive;
        vis.cube.rotation.y = Math.atan2(-Math.cos(angle), -Math.sin(angle));
    }

    getPlayerPosition(id: number): THREE.Vector3 | null {
        const vis = this.playerVisuals.get(id);
        if (!vis || !vis.cube.visible) return null;
        return vis.cube.position;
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
            // Restore background
            r.setClearColor((this.scene.background as THREE.Color).getHex(), 1);
        }
    }

    // --- Bot ray debug visualization ---

    setRaysVisible(visible: boolean) {
        this.botRayGroup.visible = visible;
    }

    isRaysVisible(): boolean {
        return this.botRayGroup.visible;
    }

    /**
     * Draw 3 debug rays (forward/left/right) for a player.
     * Pure renderer-side — computed from position + angle, no WASM ray data needed.
     */
    updatePlayerRays(id: number, x: number, y: number, angle: number, alive: boolean) {
        if (!this.botRayGroup.visible) return;

        let lines = this.botRayLines.get(id);
        if (!lines) {
            lines = this.createRayLines();
            this.botRayLines.set(id, lines);
        }

        if (!alive) {
            for (const l of lines) l.visible = false;
            return;
        }

        // Forward ray (red) — along movement angle
        const fwdLen = RAY_FORWARD_CELLS * this.cellSize;
        const fwdX = x + Math.cos(angle) * fwdLen;
        const fwdY = y + Math.sin(angle) * fwdLen;
        this.setRayLine(lines[0], x, y, fwdX, fwdY);

        // Left ray (green) — 90° left
        const sideLen = RAY_SIDE_CELLS * this.cellSize;
        const leftAngle = angle + Math.PI / 2;
        const leftX = x + Math.cos(leftAngle) * sideLen;
        const leftY = y + Math.sin(leftAngle) * sideLen;
        this.setRayLine(lines[1], x, y, leftX, leftY);

        // Right ray (blue) — 90° right
        const rightAngle = angle - Math.PI / 2;
        const rightX = x + Math.cos(rightAngle) * sideLen;
        const rightY = y + Math.sin(rightAngle) * sideLen;
        this.setRayLine(lines[2], x, y, rightX, rightY);

        for (const l of lines) l.visible = true;
    }

    private createRayLines(): [THREE.Line, THREE.Line, THREE.Line] {
        const makeLine = (color: number): THREE.Line => {
            const geo = new THREE.BufferGeometry();
            const pos = new Float32Array(6); // 2 vertices × 3 components
            const attr = new THREE.BufferAttribute(pos, 3);
            attr.setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute("position", attr);
            const mat = new THREE.LineBasicMaterial({ color, depthTest: false });
            const line = new THREE.Line(geo, mat);
            line.frustumCulled = false;
            line.renderOrder = 999; // draw on top
            this.botRayGroup.add(line);
            return line;
        };
        return [makeLine(RAY_FORWARD_COLOR), makeLine(RAY_LEFT_COLOR), makeLine(RAY_RIGHT_COLOR)];
    }

    private setRayLine(line: THREE.Line, ox: number, oy: number, ex: number, ey: number) {
        const arr = (line.geometry.getAttribute("position") as THREE.BufferAttribute)
            .array as Float32Array;
        // 2D (x, y) → 3D (x, RAY_Y, y)
        arr[0] = ox;
        arr[1] = RAY_Y;
        arr[2] = oy;
        arr[3] = ex;
        arr[4] = RAY_Y;
        arr[5] = ey;
        (line.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    }
}

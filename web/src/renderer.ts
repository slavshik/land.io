import * as THREE from "three";

const FIELD_COLOR = 0x2a2a4a;
const CUBE_SIZE = 1.0;
const CUBE_Y = 0.5;
const TRAIL_HEIGHT = 0.05;
const ZONE_HEIGHT = 0.75;
const LIGHT_POS = new THREE.Vector3(0, 30, 0);

// Bot ray debug constants (must match Rust HUNT_RAY_* / ESCAPE_RAY_*)
const RAY_FORWARD_LEN = 10.0;
const RAY_SIDE_LEN = 15.0;
const RAY_Y = 0.4; // slight elevation above ground for visibility
const RAY_FORWARD_COLOR = 0xff4444; // red
const RAY_LEFT_COLOR = 0x44ff44; // green
const RAY_RIGHT_COLOR = 0x4444ff; // blue

export interface PlayerVisuals {
    cube: THREE.Mesh;
    trailMesh: THREE.Mesh;
    trailPositions: THREE.BufferAttribute;
    trailIndex: THREE.BufferAttribute;
    taperScratch: Float32Array;
    zoneMesh: THREE.Mesh;
    color: number;
    // Trail data for zone cutout shader
    trailDataTex: THREE.DataTexture;
    trailPointCount: number;
    // Raw trail points (x, y pairs) for sharing with other zones
    rawTrailData: Float32Array | null;
    rawTrailCount: number;
}

const MAX_TRAIL_VERTS = 4096;
const MAX_TRAIL_SEGMENTS = 512; // max trail points for cutout shader
const TRAIL_CUT_WIDTH = CUBE_SIZE * 0.55; // half-width of trail cutout

// Zone cutout shader: discards fragments near trail segments
const zoneCutoutVertexShader = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const zoneCutoutFragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform sampler2D uTrailData;    // 1D texture: each texel = (x, y, 0, 0)
uniform float uTrailCount;       // number of trail points
uniform float uCutWidth;         // half-width of cutout

varying vec3 vWorldPos;
varying vec3 vNormal;

// Distance from point p to line segment a-b
float distToSegment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    vec2 ap = p - a;
    float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 closest = a + t * ab;
    return length(p - closest);
}

void main() {
    // Check distance to each trail segment (using xz plane, y is up)
    vec2 pos = vWorldPos.xz;
    float texelSize = 1.0 / ${MAX_TRAIL_SEGMENTS}.0;

    if (uTrailCount >= 2.0) {
        for (float i = 0.0; i < ${MAX_TRAIL_SEGMENTS - 1}.0; i += 1.0) {
            if (i >= uTrailCount - 1.0) break;
            vec2 a = texture2D(uTrailData, vec2((i + 0.5) * texelSize, 0.5)).xy;
            vec2 b = texture2D(uTrailData, vec2((i + 1.5) * texelSize, 0.5)).xy;
            // Skip degenerate segments (both points at origin = empty data)
            if (length(a - b) < 0.001) continue;
            float d = distToSegment(pos, a, b);
            if (d < uCutWidth) {
                discard;
            }
        }
    }

    // Match Three.js HemisphereLight(0xffffff, 0x444466, 1.2) + DirectionalLight(0xffffff, 0.6)
    vec3 skyColor = vec3(1.0, 1.0, 1.0) * 1.2;
    vec3 groundColor = vec3(0.267, 0.267, 0.4) * 1.2;
    float hemiMix = dot(vNormal, vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5;
    vec3 hemi = mix(groundColor, skyColor, hemiMix);

    vec3 dirLightDir = normalize(vec3(10.0, 20.0, 10.0));
    float dirDiff = max(dot(vNormal, dirLightDir), 0.0) * 0.6;

    vec3 lighting = hemi + vec3(dirDiff);
    gl_FragColor = vec4(uColor * lighting, 1.0);
}
`;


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

    constructor(canvas: HTMLCanvasElement, gridSize: number, cellSize: number = 1.0) {
        this.gridSize = gridSize;
        this.cellSize = cellSize;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x1a1a2e);

        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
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
        this.botRayGroup.visible = true;
        this.scene.add(this.botRayGroup);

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
            transparent: true,
        });
        const trailMesh = new THREE.Mesh(trailGeo, trailMat);
        trailMesh.frustumCulled = false;
        this.scene.add(trailMesh);

        // Trail data texture for zone cutout shader (RGBA float, 1D)
        const trailTexData = new Float32Array(MAX_TRAIL_SEGMENTS * 4);
        const trailDataTex = new THREE.DataTexture(
            trailTexData, MAX_TRAIL_SEGMENTS, 1,
            THREE.RGBAFormat, THREE.FloatType
        );
        trailDataTex.minFilter = THREE.NearestFilter;
        trailDataTex.magFilter = THREE.NearestFilter;
        trailDataTex.needsUpdate = true;

        // Zone polygon mesh with cutout shader
        const c = new THREE.Color(color);
        const zoneMat = new THREE.ShaderMaterial({
            vertexShader: zoneCutoutVertexShader,
            fragmentShader: zoneCutoutFragmentShader,
            uniforms: {
                uColor: { value: new THREE.Vector3(c.r, c.g, c.b) },
                uTrailData: { value: trailDataTex },
                uTrailCount: { value: 0.0 },
                uCutWidth: { value: TRAIL_CUT_WIDTH },
            },
            side: THREE.DoubleSide,
        });
        const zoneMesh = new THREE.Mesh(new THREE.BufferGeometry(), zoneMat);
        zoneMesh.position.y = 0;
        zoneMesh.frustumCulled = false;
        this.scene.add(zoneMesh);

        const taperScratch = new Float32Array((MAX_TRAIL_VERTS / 2 + 2) * 3);

        vis = { cube, trailMesh, trailPositions, trailIndex, taperScratch, zoneMesh, color, trailDataTex, trailPointCount: 0, rawTrailData: null, rawTrailCount: 0 };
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
     */
    updateTrail(id: number, data: Float32Array | null, count: number) {
        const vis = this.playerVisuals.get(id);
        if (!vis) return;

        if (!data || count < 2) {
            vis.trailMesh.geometry.setDrawRange(0, 0);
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

        // Store raw trail data for cross-player zone cutout
        vis.rawTrailData = data;
        vis.rawTrailCount = count;
    }

    /**
     * Update zone cutout textures: each zone gets trail data from ALL OTHER players.
     * Call once per frame after all updateTrail() calls.
     */
    updateZoneCutouts() {
        for (const [zoneOwnerId, zoneVis] of this.playerVisuals) {
            const texData = zoneVis.trailDataTex.image.data as Float32Array;

            // Clear entire texture first to avoid stale data
            texData.fill(0);

            let totalPts = 0;

            // Collect trail points from all OTHER players
            for (const [trailOwnerId, trailVis] of this.playerVisuals) {
                if (trailOwnerId === zoneOwnerId) continue; // Skip own trail
                if (!trailVis.rawTrailData || trailVis.rawTrailCount < 2) continue;

                const pts = Math.min(trailVis.rawTrailCount, MAX_TRAIL_SEGMENTS - totalPts);
                for (let i = 0; i < pts; i++) {
                    const ti = (totalPts + i) * 4;
                    texData[ti] = trailVis.rawTrailData[i * 2];       // x
                    texData[ti + 1] = trailVis.rawTrailData[i * 2 + 1]; // y
                    texData[ti + 2] = 0;
                    texData[ti + 3] = 1;
                }
                totalPts += pts;
            }

            zoneVis.trailDataTex.needsUpdate = true;
            zoneVis.trailPointCount = totalPts;

            const zoneMat = zoneVis.zoneMesh.material as THREE.ShaderMaterial;
            if (zoneMat.uniforms) {
                zoneMat.uniforms.uTrailCount.value = totalPts;
            }
        }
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
            const zoneMat = vis.zoneMesh.material as THREE.ShaderMaterial;
            if (zoneMat.uniforms) {
                const c = new THREE.Color(color);
                zoneMat.uniforms.uColor.value.set(c.r, c.g, c.b);
            }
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

    render(camera: THREE.Camera) {
        this.renderer.render(this.scene, camera);
    }

    // --- Bot ray debug visualization ---

    setRaysVisible(visible: boolean) {
        this.botRayGroup.visible = visible;
    }

    isRaysVisible(): boolean {
        return this.botRayGroup.visible;
    }

    /**
     * Draw 3 debug rays (forward/left/right) for each alive bot.
     * Call every frame with the WASM player data buffer.
     */
    updateBotRays(data: Float32Array, count: number, stride: number) {
        if (!this.botRayGroup.visible) return;

        const activeBots = new Set<number>();

        for (let i = 0; i < count; i++) {
            const off = i * stride;
            const px = data[off];
            const py = data[off + 1];
            const angle = data[off + 2];
            const alive = data[off + 3] > 0;
            const id = data[off + 4];

            if (id === 1 || !alive) continue; // skip human + dead
            activeBots.add(id);

            let lines = this.botRayLines.get(id);
            if (!lines) {
                lines = this.createRayLines();
                this.botRayLines.set(id, lines);
            }

            // Forward ray (red)
            this.setRayEndpoints(lines[0], px, py, angle, RAY_FORWARD_LEN);
            // Left ray (green)
            this.setRayEndpoints(lines[1], px, py, angle + Math.PI / 2, RAY_SIDE_LEN);
            // Right ray (blue)
            this.setRayEndpoints(lines[2], px, py, angle - Math.PI / 2, RAY_SIDE_LEN);

            for (const l of lines) l.visible = true;
        }

        // Hide rays for bots no longer alive/present
        for (const [id, lines] of this.botRayLines) {
            if (!activeBots.has(id)) {
                for (const l of lines) l.visible = false;
            }
        }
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
        return [
            makeLine(RAY_FORWARD_COLOR),
            makeLine(RAY_LEFT_COLOR),
            makeLine(RAY_RIGHT_COLOR),
        ];
    }

    private setRayEndpoints(
        line: THREE.Line,
        px: number, py: number,
        angle: number, length: number,
    ) {
        const arr = (line.geometry.getAttribute("position") as THREE.BufferAttribute)
            .array as Float32Array;
        const ex = px + Math.cos(angle) * length;
        const ey = py + Math.sin(angle) * length;
        // 2D (x, y) → 3D (x, RAY_Y, y)
        arr[0] = px;  arr[1] = RAY_Y; arr[2] = py;
        arr[3] = ex;  arr[4] = RAY_Y; arr[5] = ey;
        (line.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    }
}

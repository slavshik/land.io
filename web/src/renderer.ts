import * as THREE from "three";

const FIELD_COLOR = 0x2a2a4a;
const GRID_COLOR = 0x3a3a5a;
const CUBE_SIZE = 1.0;
const CUBE_COLOR = 0xe94560;
const CUBE_Y = 0.5;
const TRAIL_COLOR = CUBE_COLOR;
const TRAIL_HEIGHT = 0.05;
const ZONE_HEIGHT = 0.75; // 3/4 of player height (head peeks out)
const ZONE_COLOR = 0xe94560;
const ZONE_OPACITY = 0.35;
const LIGHT_POS = new THREE.Vector3(0, 30, 0);

export class Renderer {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly player: THREE.Mesh;
  private trailMesh: THREE.Mesh;
  private trailPositions: THREE.BufferAttribute;
  private trailIndex: THREE.BufferAttribute;
  private trailVertCount = 0;
  // 2 verts per trail point × up to 2048 points (MAX_TRAIL_LENGTH / TRAIL_SAMPLE_DIST ≈ 1667)
  private readonly maxTrailVerts = 4096;
  // Pre-allocated scratch buffer for taper points [x, y, w] — avoids per-frame GC
  private taperScratch = new Float32Array((4096 / 2 + 2) * 3);
  private readonly gridSize: number;

  // Zone smooth polygon mesh
  private zonePolyMesh: THREE.Mesh;
  private zonePolyMat: THREE.MeshLambertMaterial;

  // Zone grid cell instances (debug overlay)
  private zoneGridMesh: THREE.InstancedMesh;
  private zoneGridDummy = new THREE.Object3D();

  private cellSize: number;

  constructor(canvas: HTMLCanvasElement, gridSize: number, cellSize: number = 1.0) {
    this.gridSize = gridSize;
    this.cellSize = cellSize;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1a2e);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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

    // Player cube
    const cubeGeo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
    const cubeMat = new THREE.MeshLambertMaterial({ color: CUBE_COLOR });
    this.player = new THREE.Mesh(cubeGeo, cubeMat);
    this.player.position.y = CUBE_Y;
    this.scene.add(this.player);

    // Pre-allocate trail mesh with max buffer size
    const trailGeo = new THREE.BufferGeometry();
    this.trailPositions = new THREE.BufferAttribute(
      new Float32Array(this.maxTrailVerts * 3), 3
    );
    this.trailPositions.setUsage(THREE.DynamicDrawUsage);
    trailGeo.setAttribute("position", this.trailPositions);

    this.trailIndex = new THREE.BufferAttribute(
      new Uint16Array((this.maxTrailVerts / 2) * 6), 1
    );
    this.trailIndex.setUsage(THREE.DynamicDrawUsage);
    trailGeo.setIndex(this.trailIndex);

    const trailMat = new THREE.MeshLambertMaterial({
      color: TRAIL_COLOR,
      side: THREE.DoubleSide,
    });
    this.trailMesh = new THREE.Mesh(trailGeo, trailMat);
    this.trailMesh.frustumCulled = false;
    this.scene.add(this.trailMesh);

    // Zone smooth polygon
    this.zonePolyMat = new THREE.MeshLambertMaterial({
      color: ZONE_COLOR,
      side: THREE.DoubleSide,
    });
    this.zonePolyMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.zonePolyMat);
    this.zonePolyMesh.position.y = 0;
    this.zonePolyMesh.frustumCulled = false;
    this.scene.add(this.zonePolyMesh);

    // Zone territory — instanced grid cells (debug overlay)
    const maxZoneCells = gridSize * gridSize;
    const zoneGridGeo = new THREE.PlaneGeometry(cellSize, cellSize);
    zoneGridGeo.rotateX(-Math.PI / 2);
    const zoneGridMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.08,
      wireframe: true,
    });
    this.zoneGridMesh = new THREE.InstancedMesh(zoneGridGeo, zoneGridMat, maxZoneCells);
    this.zoneGridMesh.count = 0;
    this.zoneGridMesh.position.y = ZONE_HEIGHT + 0.01;
    this.zoneGridMesh.frustumCulled = false;
    this.scene.add(this.zoneGridMesh);

    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  /**
   * Update trail mesh from flat f32 array of 2D points.
   * Updates pre-allocated buffers in-place (no alloc, no flicker).
   */
  updateTrail(data: Float32Array | null, count: number) {
    if (!data || count < 2) {
      this.trailMesh.geometry.setDrawRange(0, 0);
      return;
    }

    const TRAIL_WIDTH = CUBE_SIZE;
    const hw = TRAIL_WIDTH * 0.5;
    const pos = this.trailPositions.array as Float32Array;
    const idx = this.trailIndex.array as Uint16Array;
    const maxPts = this.maxTrailVerts / 2;
    const pts = Math.min(count, maxPts);

    // Taper: trail starts with a virtual anchor inside the zone (zero width),
    // widens to full width at the exit point. Hides the zone-trail seam.
    // Uses a pre-allocated scratch buffer to avoid per-frame GC pressure.
    // Layout: [x, y, w] per point, max capacity = maxPts + 2 (anchor + taper inject)
    let taperCount = 0;
    const taperBuf = this.taperScratch;

    if (pts >= 2) {
      const x0 = data[0], y0 = data[1];
      const x1 = data[2], y1 = data[3];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.sqrt(dx * dx + dy * dy);

      if (len > 0.001) {
        const nx = dx / len;
        const ny = dy / len;
        // Anchor: CUBE_SIZE back from exit point into zone, zero width
        const ai = taperCount * 3;
        taperBuf[ai] = x0 - nx * CUBE_SIZE; taperBuf[ai + 1] = y0 - ny * CUBE_SIZE; taperBuf[ai + 2] = 0;
        taperCount++;
      }

      // Exit point at full width
      const ei = taperCount * 3;
      taperBuf[ei] = x0; taperBuf[ei + 1] = y0; taperBuf[ei + 2] = hw;
      taperCount++;

      if (len > CUBE_SIZE) {
        const t = CUBE_SIZE / len;
        const ti = taperCount * 3;
        taperBuf[ti] = x0 + dx * t; taperBuf[ti + 1] = y0 + dy * t; taperBuf[ti + 2] = hw;
        taperCount++;
      }

      for (let i = 1; i < pts; i++) {
        const si = taperCount * 3;
        taperBuf[si] = data[i * 2]; taperBuf[si + 1] = data[i * 2 + 1]; taperBuf[si + 2] = hw;
        taperCount++;
      }
    } else if (pts === 1) {
      taperBuf[0] = data[0]; taperBuf[1] = data[1]; taperBuf[2] = 0;
      taperCount = 1;
    }

    const totalPts = Math.min(taperCount, this.maxTrailVerts / 2);

    for (let i = 0; i < totalPts; i++) {
      const bi = i * 3;
      const x = taperBuf[bi], y = taperBuf[bi + 1];

      let pnx = 0, pnz = 0;
      if (i < totalPts - 1) {
        const ni = (i + 1) * 3;
        const dx = taperBuf[ni] - x;
        const dy = taperBuf[ni + 1] - y;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0.001) { pnx = -dy / len; pnz = dx / len; }
      } else if (i > 0) {
        const pi = (i - 1) * 3;
        const dx = x - taperBuf[pi];
        const dy = y - taperBuf[pi + 1];
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0.001) { pnx = -dy / len; pnz = dx / len; }
      }

      const w = taperBuf[bi + 2];

      const vi = i * 2 * 3;
      pos[vi] = x + pnx * w; pos[vi + 1] = TRAIL_HEIGHT; pos[vi + 2] = y + pnz * w;
      pos[vi + 3] = x - pnx * w; pos[vi + 4] = TRAIL_HEIGHT; pos[vi + 5] = y - pnz * w;

      if (i < totalPts - 1) {
        const ii = i * 6;
        const v = i * 2;
        idx[ii] = v; idx[ii + 1] = v + 1; idx[ii + 2] = v + 2;
        idx[ii + 3] = v + 1; idx[ii + 4] = v + 3; idx[ii + 5] = v + 2;
      }
    }

    this.trailPositions.needsUpdate = true;
    this.trailIndex.needsUpdate = true;
    this.trailMesh.geometry.setDrawRange(0, (totalPts - 1) * 6);
  }

  /**
   * Update zone territory from grid cell data (fallback/debug).
   * gridData is a Uint8Array of gridSize*gridSize, value = owner_id (0=free).
   */
  updateZonePolygon(data: Float32Array, pointCount: number) {
    // Dispose old geometry
    this.zonePolyMesh.geometry.dispose();

    if (pointCount < 3) {
      this.zonePolyMesh.geometry = new THREE.BufferGeometry();
      return;
    }

    // Build THREE.Shape from 2D polygon points
    // Rust coords: (x, y) → Three.js Shape: (x, y), then rotated to XZ ground plane
    const shape = new THREE.Shape();
    // Negate Y: Rust Y → Three.js Z, but rotateX(-PI/2) flips Y→-Z, so negate to compensate
    shape.moveTo(data[0], -data[1]);
    for (let i = 1; i < pointCount; i++) {
      shape.lineTo(data[i * 2], -data[i * 2 + 1]);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: ZONE_HEIGHT,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);
    // Compute actual bounds and place on ground
    geo.computeBoundingBox();
    const minY = geo.boundingBox!.min.y;
    geo.translate(0, -minY, 0); // base at y=0, top at y=ZONE_HEIGHT

    this.zonePolyMesh.geometry = geo;
    this.zonePolyMesh.position.y = 0;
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

  render(camera: THREE.Camera) {
    this.renderer.render(this.scene, camera);
  }
}

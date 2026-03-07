import * as THREE from "three";

const FIELD_COLOR = 0x2a2a4a;
const GRID_COLOR = 0x3a3a5a;
const CUBE_SIZE = 1.0;
const CUBE_COLOR = 0xe94560;
const CUBE_Y = 0.5;
const TRAIL_COLOR = CUBE_COLOR;
const ZONE_HEIGHT = 0.75; // 3/4 of player height
const ZONE_COLOR = 0xe94560;
const ZONE_OPACITY = 0.35;
// Sit just above the zone top face so the trail appears flush with the
// territory when the player exits, eliminating the visual height gap.
const TRAIL_HEIGHT = ZONE_HEIGHT + 0.01;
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
      transparent: true,
      opacity: ZONE_OPACITY,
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

    for (let i = 0; i < pts; i++) {
      const x = data[i * 2];
      const y = data[i * 2 + 1];

      // Perpendicular for ribbon width
      let nx = 0, nz = 0;
      if (i < pts - 1) {
        const dx = data[(i + 1) * 2] - x;
        const dy = data[(i + 1) * 2 + 1] - y;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0.001) { nx = -dy / len; nz = dx / len; }
      } else if (i > 0) {
        const dx = x - data[(i - 1) * 2];
        const dy = y - data[(i - 1) * 2 + 1];
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0.001) { nx = -dy / len; nz = dx / len; }
      }

      const vi = i * 2 * 3;
      // Left vertex
      pos[vi] = x + nx * hw; pos[vi + 1] = TRAIL_HEIGHT; pos[vi + 2] = y + nz * hw;
      // Right vertex
      pos[vi + 3] = x - nx * hw; pos[vi + 4] = TRAIL_HEIGHT; pos[vi + 5] = y - nz * hw;

      if (i < pts - 1) {
        const ii = i * 6;
        const v = i * 2;
        idx[ii] = v; idx[ii + 1] = v + 1; idx[ii + 2] = v + 2;
        idx[ii + 3] = v + 1; idx[ii + 4] = v + 3; idx[ii + 5] = v + 2;
      }
    }

    this.trailPositions.needsUpdate = true;
    this.trailIndex.needsUpdate = true;
    this.trailMesh.geometry.setDrawRange(0, (pts - 1) * 6);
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
    // ExtrudeGeometry places the base at Z=0 and extrudes to Z=-depth.
    // After rotateX(-PI/2), Z maps to +Y — but we need to pre-shift by
    // +ZONE_HEIGHT so the base lands at Y=0 and the top at Y=+ZONE_HEIGHT
    // (above ground), not Y=0 to Y=-ZONE_HEIGHT (underground).
    geo.translate(0, 0, ZONE_HEIGHT);
    geo.rotateX(-Math.PI / 2); // XY → XZ (ground plane)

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

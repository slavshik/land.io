import * as THREE from "three";

const FIELD_COLOR = 0x2a2a4a;
const GRID_COLOR = 0x3a3a5a;
const CUBE_SIZE = 1.0;
const CUBE_COLOR = 0xe94560;
const CUBE_Y = 0.5;
const TRAIL_COLOR = CUBE_COLOR;
const TRAIL_HEIGHT = 0.05;
const ZONE_HEIGHT = 0.02;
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
  private readonly maxTrailVerts = 512; // max trail points * 2 verts each
  private readonly gridSize: number;
  private zoneMesh: THREE.InstancedMesh;
  private zoneInstanceCount = 0;
  private zoneDummy = new THREE.Object3D();

  constructor(canvas: HTMLCanvasElement, gridSize: number) {
    this.gridSize = gridSize;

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
    const fieldGeo = new THREE.PlaneGeometry(gridSize, gridSize);
    const fieldMat = new THREE.MeshLambertMaterial({ color: FIELD_COLOR });
    const field = new THREE.Mesh(fieldGeo, fieldMat);
    field.rotation.x = -Math.PI / 2;
    this.scene.add(field);

    // Grid lines
    const grid = new THREE.GridHelper(gridSize, gridSize, GRID_COLOR, GRID_COLOR);
    grid.position.y = 0.01;
    this.scene.add(grid);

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

    // Zone territory — instanced mesh of 1x1 quads
    const maxZoneCells = gridSize * gridSize;
    const zoneGeo = new THREE.PlaneGeometry(1, 1);
    zoneGeo.rotateX(-Math.PI / 2);
    const zoneMat = new THREE.MeshLambertMaterial({
      color: ZONE_COLOR,
      transparent: true,
      opacity: ZONE_OPACITY,
    });
    this.zoneMesh = new THREE.InstancedMesh(zoneGeo, zoneMat, maxZoneCells);
    this.zoneMesh.count = 0;
    this.zoneMesh.position.y = ZONE_HEIGHT;
    this.zoneMesh.frustumCulled = false;
    this.scene.add(this.zoneMesh);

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
   * Update zone territory from grid cell data.
   * gridData is a Uint8Array of gridSize*gridSize, value = owner_id (0=free).
   */
  updateZone(gridData: Uint8Array) {
    const half = this.gridSize * 0.5;
    let count = 0;

    for (let row = 0; row < this.gridSize; row++) {
      for (let col = 0; col < this.gridSize; col++) {
        const owner = gridData[row * this.gridSize + col];
        if (owner !== 0) {
          // Grid cell → world position (center of cell)
          const wx = col - half + 0.5;
          const wy = row - half + 0.5;
          this.zoneDummy.position.set(wx, 0, wy);
          this.zoneDummy.updateMatrix();
          this.zoneMesh.setMatrixAt(count, this.zoneDummy.matrix);
          count++;
        }
      }
    }

    this.zoneMesh.count = count;
    this.zoneMesh.instanceMatrix.needsUpdate = true;
  }

  render(camera: THREE.Camera) {
    this.renderer.render(this.scene, camera);
  }
}

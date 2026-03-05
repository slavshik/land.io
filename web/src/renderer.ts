import * as THREE from "three";

const FIELD_SIZE = 100;
const FIELD_COLOR = 0x2a2a4a;
const GRID_COLOR = 0x3a3a5a;
const GRID_DIVISIONS = 50;
const CUBE_SIZE = 1.0;
const CUBE_COLOR = 0xe94560;
const CUBE_Y = 0.5;
const LIGHT_POS = new THREE.Vector3(0, 30, 0);

export class Renderer {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly player: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement) {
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
    const fieldGeo = new THREE.PlaneGeometry(FIELD_SIZE, FIELD_SIZE);
    const fieldMat = new THREE.MeshLambertMaterial({ color: FIELD_COLOR });
    const field = new THREE.Mesh(fieldGeo, fieldMat);
    field.rotation.x = -Math.PI / 2;
    this.scene.add(field);

    // Grid lines on the field
    const grid = new THREE.GridHelper(FIELD_SIZE, GRID_DIVISIONS, GRID_COLOR, GRID_COLOR);
    grid.position.y = 0.01;
    this.scene.add(grid);

    // Player cube
    const cubeGeo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
    const cubeMat = new THREE.MeshLambertMaterial({ color: CUBE_COLOR });
    this.player = new THREE.Mesh(cubeGeo, cubeMat);
    this.player.position.y = CUBE_Y;
    this.scene.add(this.player);

    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  render(camera: THREE.Camera) {
    this.renderer.render(this.scene, camera);
  }
}

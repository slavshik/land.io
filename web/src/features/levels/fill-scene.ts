import {
    BoxGeometry,
    CircleGeometry,
    CylinderGeometry,
    DirectionalLight,
    DoubleSide,
    ExtrudeGeometry,
    Group,
    HemisphereLight,
    Material,
    Mesh,
    MeshBasicMaterial,
    MeshLambertMaterial,
    PerspectiveCamera,
    Plane,
    PlaneGeometry,
    Scene,
    Shape,
    Vector3,
    WebGLRenderer
} from "three";

/**
 * The fill screen's country: a thick slab in the country's shape, filling
 * from west to east. What earlier runs banked is dark, this run's part pink,
 * the rest cream. The player's cube rides the edge of the fill and a flag
 * stands at the far end. Its own canvas and renderer, made and disposed with
 * the screen.
 */

/** The slab's longer side and thickness, world units. */
const SIZE = 5;
const DEPTH = 0.32;
const BEVEL = 0.06;
const CUBE = 0.46;
const EMPTY = 0xfff4dc;
const BANKED = 0x2a2b45;
const GAINED = 0xff6fae;
const POLE = 0xffd400;
const FLAG = 0xff2e4d;
/** Columns the outline is cut into to find where a fill share ends. */
const COLUMNS = 160;

/** The outline cut into vertical strips: each strip's share of the area, and
 *  where the shape is in it (north, south), in outline units. */
interface Strips {
    x0: number;
    width: number;
    /** Share of the whole area west of each strip's east edge. */
    cumulative: number[];
    north: number[];
    south: number[];
}

/** Scan the outline (flat x, y pairs, y north) in vertical strips. */
function strips(outline: number[]): Strips {
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < outline.length; i += 2) {
        minX = Math.min(minX, outline[i]);
        maxX = Math.max(maxX, outline[i]);
    }
    const width = (maxX - minX) / COLUMNS;
    const area: number[] = [];
    const north: number[] = [];
    const south: number[] = [];
    const n = outline.length / 2;
    for (let c = 0; c < COLUMNS; c++) {
        const x = minX + (c + 0.5) * width;
        const ys: number[] = [];
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const [ax, ay, bx, by] = [outline[2 * i], outline[2 * i + 1], outline[2 * j], outline[2 * j + 1]];
            if (ax > x !== bx > x) ys.push(ay + ((x - ax) * (by - ay)) / (bx - ax));
        }
        ys.sort((a, b) => a - b);
        let span = 0;
        for (let k = 0; k + 1 < ys.length; k += 2) span += ys[k + 1] - ys[k];
        area.push(span);
        north.push(ys.length ? ys[ys.length - 1] : 0);
        south.push(ys.length ? ys[0] : 0);
    }
    const total = area.reduce((s, a) => s + a, 0) || 1;
    let run = 0;
    const cumulative = area.map(a => (run += a / total));
    return { x0: minX, width, cumulative, north, south };
}

/** Where (outline x) the fill ends when `share` of the area is filled. */
function edgeAt(s: Strips, share: number): number {
    if (share <= 0) return s.x0;
    for (let c = 0; c < COLUMNS; c++) {
        if (s.cumulative[c] >= share) {
            const before = c === 0 ? 0 : s.cumulative[c - 1];
            const k = (share - before) / Math.max(1e-9, s.cumulative[c] - before);
            return s.x0 + (c + k) * s.width;
        }
    }
    return s.x0 + COLUMNS * s.width;
}

function column(s: Strips, x: number): number {
    return Math.min(COLUMNS - 1, Math.max(0, Math.floor((x - s.x0) / s.width)));
}

export class FillScene {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera = new PerspectiveCamera(36, 1, 0.1, 100);
    private readonly strips: Strips;
    private readonly banked: Plane;
    private readonly gainedFrom: Plane;
    private readonly gainedTo: Plane;
    private readonly emptyFrom: Plane;
    private readonly cube: Mesh;
    private readonly shadow: Mesh;
    private readonly flag: Mesh;
    private readonly v = new Vector3();
    private raf = 0;
    private t = 0;
    private last = performance.now();
    private fill = 0;
    private bankedShare = 0;

    /** Called after each frame with where the fill edge's label goes. */
    onFrame: (label: { x: number; y: number }) => void = () => {};

    constructor(
        private readonly canvas: HTMLCanvasElement,
        outline: number[],
        playerColor: number
    ) {
        this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.localClippingEnabled = true;
        this.strips = strips(outline);

        this.scene.add(new HemisphereLight(0xffffff, 0x6a6a9e, 2.4));
        const sun = new DirectionalLight(0xffffff, 1.1);
        sun.position.set(-3, 6, 4);
        this.scene.add(sun);

        const shape = new Shape();
        for (let i = 0; i < outline.length; i += 2) {
            const [x, y] = [outline[i] * SIZE, outline[i + 1] * SIZE];
            if (i === 0) shape.moveTo(x, y);
            else shape.lineTo(x, y);
        }
        const slab = new ExtrudeGeometry(shape, {
            depth: DEPTH,
            bevelEnabled: true,
            bevelThickness: BEVEL,
            bevelSize: BEVEL,
            bevelSegments: 2,
            curveSegments: 1
        });
        // Lay it flat: outline y (north) away from the camera, thickness up.
        slab.rotateX(-Math.PI / 2);

        // One slab three times over, each part clipped to its stretch of x.
        this.banked = new Plane(new Vector3(-1, 0, 0), 0);
        this.gainedFrom = new Plane(new Vector3(1, 0, 0), 0);
        this.gainedTo = new Plane(new Vector3(-1, 0, 0), 0);
        this.emptyFrom = new Plane(new Vector3(1, 0, 0), 0);
        const part = (color: number, planes: Plane[]) =>
            new Mesh(slab, new MeshLambertMaterial({ color, side: DoubleSide, clippingPlanes: planes }));
        const country = new Group();
        country.add(part(BANKED, [this.banked]), part(GAINED, [this.gainedFrom, this.gainedTo]), part(EMPTY, [this.emptyFrom]));
        this.scene.add(country);

        this.cube = new Mesh(new BoxGeometry(CUBE, CUBE, CUBE), new MeshLambertMaterial({ color: playerColor }));
        this.shadow = new Mesh(
            new CircleGeometry(CUBE * 0.75, 24),
            new MeshBasicMaterial({ color: 0x111018, transparent: true, opacity: 0.25, depthWrite: false })
        );
        this.shadow.rotation.x = -Math.PI / 2;
        this.scene.add(this.cube, this.shadow);

        // The flag at the far east, where the fill is headed.
        const east = this.strips.x0 + (COLUMNS - 3) * this.strips.width;
        const c = column(this.strips, east);
        const z = (-(this.strips.north[c] + this.strips.south[c]) / 2) * SIZE;
        const top = DEPTH + BEVEL;
        const pole = new Mesh(new CylinderGeometry(0.035, 0.035, 1.3, 10), new MeshLambertMaterial({ color: POLE }));
        pole.position.set(east * SIZE, top + 0.65, z);
        this.flag = new Mesh(new PlaneGeometry(0.62, 0.4), new MeshLambertMaterial({ color: FLAG, side: DoubleSide }));
        this.flag.position.set(east * SIZE + 0.33, top + 1.08, z);
        this.scene.add(pole, this.flag);

        this.camera.position.set(0, SIZE * 1.15, SIZE * 1.05);
        this.camera.lookAt(0, 0, SIZE * 0.05);
        this.setFill(0, 0);
        this.raf = requestAnimationFrame(this.frame);
    }

    /** `banked` of the area dark, then pink up to `fill`, both 0..1. */
    setFill(banked: number, fill: number) {
        this.bankedShare = banked;
        this.fill = fill;
        const xb = edgeAt(this.strips, banked) * SIZE;
        const xf = edgeAt(this.strips, Math.max(banked, fill)) * SIZE;
        // A plane keeps `normal · p + constant >= 0`.
        this.banked.constant = xb;
        this.gainedFrom.constant = -xb;
        this.gainedTo.constant = xf;
        this.emptyFrom.constant = -xf;
    }

    dispose() {
        cancelAnimationFrame(this.raf);
        this.scene.traverse(o => {
            if (o instanceof Mesh) {
                o.geometry.dispose();
                (o.material as Material).dispose();
            }
        });
        this.renderer.dispose();
        // Every run ends here; let go of the context at once.
        this.renderer.forceContextLoss();
    }

    private frame = (now: number) => {
        this.raf = requestAnimationFrame(this.frame);
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.t += dt;
        this.resize();

        // The cube sits on the fill's edge, hopping as it goes.
        const share = Math.max(this.bankedShare, this.fill);
        const x = Math.min(edgeAt(this.strips, share), this.strips.x0 + (COLUMNS - 4) * this.strips.width);
        const c = column(this.strips, x);
        const z = (-(this.strips.north[c] + this.strips.south[c]) / 2) * SIZE;
        const top = DEPTH + BEVEL;
        const hop = Math.abs(Math.sin(this.t * 7)) * 0.12;
        this.cube.position.set(x * SIZE, top + CUBE / 2 + hop, z);
        this.cube.rotation.y = -0.5;
        this.shadow.position.set(x * SIZE, top + 0.005, z);
        this.flag.rotation.y = Math.sin(this.t * 3) * 0.25;

        this.renderer.render(this.scene, this.camera);

        // The label hangs under the slab's south edge at the fill edge.
        this.v.set(x * SIZE, 0, -this.strips.south[c] * SIZE + 0.35).project(this.camera);
        const r = this.canvas.getBoundingClientRect();
        this.onFrame({ x: ((this.v.x + 1) / 2) * r.width, y: ((1 - this.v.y) / 2) * r.height });
    };

    private resize() {
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        if (w === 0 || h === 0) return;
        const canvas = this.renderer.domElement;
        const ratio = this.renderer.getPixelRatio();
        if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
            this.renderer.setSize(w, h, false);
            this.camera.aspect = w / h;
            // Keep the whole slab in view on a narrow screen.
            this.camera.position.set(0, SIZE * 1.15, SIZE * 1.05).multiplyScalar(Math.max(1, 0.9 / this.camera.aspect));
            this.camera.lookAt(0, 0, SIZE * 0.05);
            this.camera.updateProjectionMatrix();
        }
    }
}

/** A disc or a square, for when no country outline is to hand. */
export function fallbackOutline(field: "circle" | "square"): number[] {
    if (field === "square") return [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5];
    return Array.from({ length: 32 }, (_, k) => [0.5 * Math.cos((k / 32) * Math.PI * 2), 0.5 * Math.sin((k / 32) * Math.PI * 2)]).flat();
}

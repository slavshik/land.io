import { BufferAttribute, Color, DirectionalLight, Group, HemisphereLight, LineBasicMaterial, LineSegments, Material, MathUtils, Mesh, MeshLambertMaterial, PerspectiveCamera, Quaternion, Raycaster, SRGBColorSpace, Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer } from "three";
import type { GlobeCountry } from "../../core/geo/countries";
import { buildCountryMesh, countryOfFace, LAND_RADIUS, toXYZ, type CountryMesh } from "./globe-mesh";

/**
 * The globe on its own canvas: ocean, countries and borders, turned by
 * dragging with a little inertia, zoomed by wheel or pinch, and turned by
 * code to face a country. Its own renderer, made and disposed with the
 * screen, so the game's shaders are untouched.
 */

const OCEAN = 0x19c3f0;
const BORDER = 0x111018;
const FOV = 35;
/** Camera distance from the centre: closest, farthest, and opening. */
const NEAR = 1.45;
const FAR = 4.2;
const OPEN = 3.2;
/** How fast a fling's spin dies away, per second. */
const SPIN_DECAY = 4;
/** Seconds a focus turn takes. */
const TURN_S = 0.9;
/** A tap moves less than this, in CSS pixels. */
const TAP_SLOP = 8;

const DEG = Math.PI / 180;

/** The turn that puts `lon, lat` facing the camera, north up. */
function facing(lon: number, lat: number): Quaternion {
    const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -lon * DEG);
    const pitch = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lat * DEG);
    return pitch.multiply(yaw);
}

function easeInOut(k: number): number {
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

export class GlobeScene {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera: PerspectiveCamera;
    private readonly globe = new Group();
    private readonly land: Mesh;
    private readonly mesh: CountryMesh;
    private readonly raycaster = new Raycaster();
    private distance = OPEN;
    private spin = new Vector2();
    private turn: { from: Quaternion; to: Quaternion; fromD: number; toD: number; t: number; s: number; done?: () => void } | null = null;
    private pointers = new Map<number, { x: number; y: number }>();
    private down: { x: number; y: number; t: number } | null = null;
    private pinch = 0;
    private last = performance.now();
    private raf = 0;
    private readonly v = new Vector3();

    /** Called with a country index (or -1 for sea) when the globe is tapped. */
    onTap: (country: number) => void = () => {};
    /** Called after each frame is drawn, to move overlays with it. */
    onFrame: () => void = () => {};

    constructor(
        private readonly canvas: HTMLCanvasElement,
        countries: GlobeCountry[]
    ) {
        this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.camera = new PerspectiveCamera(FOV, 1, 0.01, 20);
        this.scene.add(new HemisphereLight(0xffffff, 0x8890b0, 2.2));
        const sun = new DirectionalLight(0xffffff, 0.9);
        sun.position.set(-2, 3, 4);
        this.scene.add(sun);

        this.mesh = buildCountryMesh(countries);
        const ocean = new Mesh(new SphereGeometry(1, 64, 48), new MeshLambertMaterial({ color: OCEAN }));
        this.land = new Mesh(this.mesh.land, new MeshLambertMaterial({ vertexColors: true }));
        const borders = new LineSegments(this.mesh.borders, new LineBasicMaterial({ color: BORDER }));
        this.globe.add(ocean, this.land, borders);
        this.scene.add(this.globe);

        canvas.addEventListener("pointerdown", this.onDown);
        canvas.addEventListener("pointermove", this.onMove);
        canvas.addEventListener("pointerup", this.onUp);
        canvas.addEventListener("pointercancel", this.onUp);
        canvas.addEventListener("wheel", this.onWheel, { passive: false });
        this.raf = requestAnimationFrame(this.frame);
    }

    /** Paint each country: `colorOf(index)` as 0xRRGGBB. */
    paint(colorOf: (country: number) => number) {
        const colors = this.mesh.land.getAttribute("color") as BufferAttribute;
        const c = new Color();
        this.mesh.runs.forEach(([start, count], i) => {
            c.setHex(colorOf(i), SRGBColorSpace);
            for (let k = start; k < start + count; k++) colors.setXYZ(k, c.r, c.g, c.b);
        });
        colors.needsUpdate = true;
    }

    /** Turn to face country `index`, closer for a small one. */
    focus(index: number, instant = false) {
        const { lon, lat, span } = this.mesh.centres[index];
        const distance = MathUtils.clamp(1.7 + span / 25, 1.8, OPEN);
        this.turnTo(facing(lon, lat), distance, instant ? 0 : TURN_S);
    }

    /** Dive at the faced country; resolves when there. */
    diveIn(): Promise<void> {
        return new Promise(done => this.turnTo(this.globe.quaternion.clone(), NEAR - 0.25, 0.7, done));
    }

    /** Where country `index`'s centre is on screen, CSS px, and whether it
     *  faces the camera. */
    project(index: number): { x: number; y: number; facing: boolean } {
        const { lon, lat } = this.mesh.centres[index];
        const p = toXYZ(lon, lat, LAND_RADIUS, this.v).applyQuaternion(this.globe.quaternion);
        const facing = p.dot(this.camera.position) - LAND_RADIUS * LAND_RADIUS > 0.25;
        p.project(this.camera);
        const r = this.canvas.getBoundingClientRect();
        return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, facing };
    }

    dispose() {
        cancelAnimationFrame(this.raf);
        this.canvas.removeEventListener("pointerdown", this.onDown);
        this.canvas.removeEventListener("pointermove", this.onMove);
        this.canvas.removeEventListener("pointerup", this.onUp);
        this.canvas.removeEventListener("pointercancel", this.onUp);
        this.canvas.removeEventListener("wheel", this.onWheel);
        this.scene.traverse(o => {
            if (o instanceof Mesh || o instanceof LineSegments) {
                o.geometry.dispose();
                (o.material as Material).dispose();
            }
        });
        this.renderer.dispose();
    }

    private turnTo(to: Quaternion, distance: number, seconds: number, done?: () => void) {
        this.spin.set(0, 0);
        this.turn = { from: this.globe.quaternion.clone(), to, fromD: this.distance, toD: distance, t: 0, s: seconds, done };
    }

    private frame = (now: number) => {
        this.raf = requestAnimationFrame(this.frame);
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.resize();

        if (this.turn) {
            const tr = this.turn;
            tr.t += dt;
            const k = tr.s > 0 ? Math.min(1, tr.t / tr.s) : 1;
            const e = easeInOut(k);
            this.globe.quaternion.slerpQuaternions(tr.from, tr.to, e);
            this.distance = tr.fromD + (tr.toD - tr.fromD) * e;
            if (k >= 1) {
                this.turn = null;
                tr.done?.();
            }
        } else if (this.pointers.size === 0 && this.spin.lengthSq() > 1e-8) {
            this.rotate(this.spin.x * dt, this.spin.y * dt);
            this.spin.multiplyScalar(Math.exp(-SPIN_DECAY * dt));
        }

        this.camera.position.set(0, 0, this.distance);
        this.camera.lookAt(0, 0, 0);
        this.renderer.render(this.scene, this.camera);
        this.onFrame();
    };

    private resize() {
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        if (w === 0 || h === 0) return;
        const size = this.renderer.getSize(new Vector2());
        if (size.x !== w || size.y !== h) {
            this.renderer.setSize(w, h, false);
            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
        }
    }

    /** Turn by screen-space angles: `ax` round the vertical, `ay` round the
     *  horizontal, both radians. */
    private rotate(ax: number, ay: number) {
        const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ax);
        q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), ay));
        this.globe.quaternion.premultiply(q);
    }

    /** Radians per CSS pixel of drag: the globe's face keeps up with the finger. */
    private dragScale(): number {
        const h = this.canvas.clientHeight || 1;
        const visible = 2 * (this.distance - 1) * Math.tan((FOV / 2) * DEG);
        return visible / h;
    }

    private onDown = (e: PointerEvent) => {
        this.canvas.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.turn = null;
        this.spin.set(0, 0);
        if (this.pointers.size === 1) this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
        else {
            this.down = null;
            this.pinch = this.pinchSpan();
        }
    };

    private onMove = (e: PointerEvent) => {
        const prev = this.pointers.get(e.pointerId);
        if (!prev) return;
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pointers.size >= 2) {
            const span = this.pinchSpan();
            if (this.pinch > 0 && span > 0) this.zoomBy(this.pinch / span);
            this.pinch = span;
            return;
        }
        const s = this.dragScale();
        this.rotate(dx * s, dy * s);
        const dt = Math.max(1 / 120, (performance.now() - (this.down?.t ?? 0)) / 1000);
        this.spin.set((dx * s) / Math.min(dt, 1 / 30), (dy * s) / Math.min(dt, 1 / 30));
        if (this.down) this.down.t = performance.now();
    };

    private onUp = (e: PointerEvent) => {
        const start = this.down;
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.pinch = 0;
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < TAP_SLOP && e.type === "pointerup") {
            this.spin.set(0, 0);
            this.onTap(this.pick(e.clientX, e.clientY));
        }
        if (this.pointers.size === 0) this.down = null;
    };

    private onWheel = (e: WheelEvent) => {
        e.preventDefault();
        this.turn = null;
        this.zoomBy(Math.exp(e.deltaY * 0.0015));
    };

    private zoomBy(k: number) {
        this.distance = MathUtils.clamp(1 + (this.distance - 1) * k, NEAR, FAR);
    }

    private pinchSpan(): number {
        const [a, b] = [...this.pointers.values()];
        return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }

    /** The country under a screen point, or -1. */
    private pick(x: number, y: number): number {
        const r = this.canvas.getBoundingClientRect();
        const ndc = new Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
        this.raycaster.setFromCamera(ndc, this.camera);
        const hit = this.raycaster.intersectObject(this.land, false)[0];
        const face = hit?.faceIndex;
        return face === undefined || face === null ? -1 : countryOfFace(this.mesh.firstFace, face);
    }
}

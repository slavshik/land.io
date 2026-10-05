import { BufferAttribute, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Material, MathUtils, Mesh, MeshLambertMaterial, PerspectiveCamera, Quaternion, Raycaster, SRGBColorSpace, Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer } from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { GlobeCountry } from "../../core/geo/countries";
import { OVERVIEW_FILL } from "../../core/scene/camera";
import { createStarSphere } from "../../core/scene/sky";
import { buildCountryMesh, countryOfFace, LAND_RADIUS, OCEAN_RADIUS, toXYZ, type CountryMesh } from "./globe-mesh";

/**
 * The globe on its own canvas: ocean and country shapes, turned by
 * dragging with a little inertia, zoomed by wheel or pinch, and turned by
 * code to face a country. Its own renderer, made and disposed with the
 * screen, so the game's shaders are untouched.
 */

const OCEAN = 0x19c3f0;
/** Country borders and coasts: a dark line of a fixed width on screen
 *  (CSS pixels), so they read at every zoom. Opaque, so a border drawn
 *  once for each of its two countries looks the same as a coast. */
const BORDER = 0x4a3f33;
const BORDER_PX = 1.6;
/** Radius of the star sphere round the globe, and the camera's far plane:
 *  from the farthest the camera goes, the sphere stays inside it. */
const STARS = 25;
const FAR_PLANE = 40;
/** Seconds to turn a country to the front before diving in, at most, and
 *  how close to the front it must be to dive at once. */
const PRE_TURN_S = 0.55;
const FACING = 0.05;
/** A turn this big (radians) first backs out to the opening view, so the
 *  globe can be seen turning. */
const FAR_TURN = 0.6;
const FOV = 35;
/** Camera distance from the centre: closest, farthest, and opening. */
const NEAR = 1.45;
const FAR = 4.2;
const OPEN = 3.2;
/** How much room round the globe's edge the farthest view leaves, as a
 *  multiple of its radius, on a screen narrower than it is tall. */
const FAR_MARGIN = 1.3;
/** How fast a fling's spin dies away, per second. */
const SPIN_DECAY = 4;
/** Seconds a focus turn takes, and the zoom in from the whole globe. */
const TURN_S = 0.9;
const ARRIVE_S = 1.3;
/** The start screen's slow spin, radians per second. */
const IDLE_SPIN = 0.12;
/** Seconds of the dive's final close-in. */
const DIVE_S = 0.8;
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
    private readonly borderMaterial: LineMaterial;
    private readonly raycaster = new Raycaster();
    private distance = OPEN;
    /** Not yet sized: the first resize puts the camera at `far`. */
    private sized = false;
    /** The start screen: the whole globe turning slowly, no input. */
    private idle = false;
    /** The farthest the camera may go: further on a tall, narrow screen, so
     *  the whole globe fits across it. */
    private far = FAR;
    /** Diving into a country: nothing else may turn the globe until the
     *  level starts. */
    private diving = false;
    private settleDive: ((completed: boolean) => void) | null = null;
    private spin = new Vector2();
    private turn: { from: Quaternion; to: Quaternion; fromD: number; toD: number; t: number; s: number; done?: () => void } | null = null;
    private pointers = new Map<number, { x: number; y: number }>();
    private down: { x: number; y: number; t: number } | null = null;
    private pinch = 0;
    private last = performance.now();
    private raf = 0;
    private readonly v = new Vector3();
    /** The canvas's box, read once per frame before any overlay moves, so
     *  placing the pins never forces a layout per pin. */
    private rect: DOMRect | null = null;

    /** Called with a country index (or -1 for sea) when the globe is tapped. */
    onTap: (country: number) => void = () => {};
    /** Called after each frame is drawn, to move overlays with it. */
    onFrame: () => void = () => {};

    constructor(
        readonly canvas: HTMLCanvasElement,
        countries: GlobeCountry[]
    ) {
        this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.camera = new PerspectiveCamera(FOV, 1, 0.01, FAR_PLANE);
        this.scene.add(new HemisphereLight(0xffffff, 0x8890b0, 2.2));
        const sun = new DirectionalLight(0xffffff, 0.9);
        sun.position.set(-2, 3, 4);
        this.scene.add(sun);

        this.mesh = buildCountryMesh(countries);
        const ocean = new Mesh(new SphereGeometry(OCEAN_RADIUS, 64, 48), new MeshLambertMaterial({ color: OCEAN }));
        const sides = new Mesh(this.mesh.sides, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
        this.land = new Mesh(this.mesh.land, new MeshLambertMaterial({ vertexColors: true }));
        const borderGeometry = new LineSegmentsGeometry().setPositions(this.mesh.borders);
        this.borderMaterial = new LineMaterial({ color: BORDER, linewidth: BORDER_PX * this.renderer.getPixelRatio() });
        this.globe.add(ocean, sides, this.land, new LineSegments2(borderGeometry, this.borderMaterial));
        // The game's star map, inside a sphere that turns with the globe, as
        // if the camera flew round it. Until it loads (or if it fails) the
        // screen's own background shows through the clear canvas.
        this.globe.add(createStarSphere(STARS, this.renderer).mesh);
        this.scene.add(this.globe);

        canvas.addEventListener("pointerdown", this.onDown);
        canvas.addEventListener("pointermove", this.onMove);
        canvas.addEventListener("pointerup", this.onUp);
        canvas.addEventListener("pointercancel", this.onUp);
        canvas.addEventListener("wheel", this.onWheel, { passive: false });
    }

    /** Start drawing (again), from the whole globe; `suspend` stops it. The
     *  scene outlives each visit to the globe, so it is built only once. */
    resume() {
        if (this.raf) return;
        this.distance = this.far;
        this.last = performance.now();
        this.raf = requestAnimationFrame(this.frame);
    }

    /** Stop drawing and drop any dive, turn or touch in progress. */
    suspend() {
        this.cancelDive();
        this.diving = false;
        this.turn = null;
        this.spin.set(0, 0);
        this.pointers.clear();
        this.down = null;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.rect = null;
    }

    /** Paint each country: `colorOf(index)` as 0xRRGGBB. */
    paint(colorOf: (country: number) => number) {
        const colors = this.mesh.land.getAttribute("color") as BufferAttribute;
        const sideColors = this.mesh.sides.getAttribute("color") as BufferAttribute;
        const c = new Color();
        this.mesh.runs.forEach(([start, count], i) => {
            c.setHex(colorOf(i), SRGBColorSpace);
            for (let k = start; k < start + count; k++) colors.setXYZ(k, c.r, c.g, c.b);
        });
        this.mesh.sideRuns.forEach(([start, count], i) => {
            c.setHex(colorOf(i), SRGBColorSpace).multiplyScalar(0.68);
            for (let k = start; k < start + count; k++) sideColors.setXYZ(k, c.r, c.g, c.b);
        });
        colors.needsUpdate = true;
        sideColors.needsUpdate = true;
    }

    /** Face country `index` at once, keeping the camera's distance. */
    face(index: number) {
        const { lon, lat } = this.mesh.centres[index];
        this.turn = null;
        this.globe.quaternion.copy(facing(lon, lat));
    }

    /** The start screen's globe: the whole of it, turning slowly, deaf to
     *  input. Off hands it back for picking. */
    setIdle(on: boolean) {
        this.idle = on;
        if (on) {
            this.cancelDive();
            this.turn = null;
            this.spin.set(0, 0);
            this.distance = this.far;
        }
    }

    /** Turn to face country `index`, closer for a small one. From the whole
     *  globe (the start screen, or opening) it is the slower arrival zoom. */
    focus(index: number, instant = false) {
        if (this.diving) return;
        const { lon, lat, span } = this.mesh.centres[index];
        const distance = MathUtils.clamp(1.7 + span / 25, 1.8, OPEN);
        const fromAfar = this.distance > OPEN + 0.1;
        this.turnTo(facing(lon, lat), distance, instant ? 0 : fromAfar ? ARRIVE_S : TURN_S);
    }

    /**
     * Dive into country `index`: turn it to the front first if the globe was
     * spun away from it, quickly, then close in. False when cancelled by
     * returning to the menu or disposing this scene.
     */
    diveInto(index: number): Promise<boolean> {
        this.cancelDive();
        this.diving = true;
        const { lon, lat, span } = this.mesh.centres[index];
        const front = facing(lon, lat);
        // Close enough that the country fills the screen as the level's
        // opening view will frame its field.
        const across = 2 * Math.tan((FOV / 2) * DEG) * Math.min(1, this.camera.aspect);
        const end = 1 + (span * DEG) / (OVERVIEW_FILL * across);
        const dive = (done: () => void) => this.turnTo(front, end, DIVE_S, done);
        return new Promise(resolve => {
            this.settleDive = resolve;
            const done = () => {
                this.settleDive = null;
                resolve(true);
            };
            const off = this.globe.quaternion.angleTo(front);
            if (off < FACING) return dive(done);
            // A long way round backs out to the opening view while turning.
            const distance = off > FAR_TURN ? Math.max(this.distance, Math.min(OPEN, this.far)) : this.distance;
            this.turnTo(front, distance, Math.min(PRE_TURN_S, 0.2 + off * 0.2), () => dive(done));
        });
    }

    /** Where country `index`'s centre is on screen, CSS px, and whether it
     *  faces the camera. */
    project(index: number): { x: number; y: number; facing: boolean } {
        const { lon, lat } = this.mesh.centres[index];
        const p = toXYZ(lon, lat, LAND_RADIUS, this.v).applyQuaternion(this.globe.quaternion);
        const facing = p.dot(this.camera.position) - LAND_RADIUS * LAND_RADIUS > 0.25;
        p.project(this.camera);
        const r = (this.rect ??= this.canvas.getBoundingClientRect());
        return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, facing };
    }

    dispose() {
        this.suspend();
        this.canvas.removeEventListener("pointerdown", this.onDown);
        this.canvas.removeEventListener("pointermove", this.onMove);
        this.canvas.removeEventListener("pointerup", this.onUp);
        this.canvas.removeEventListener("pointercancel", this.onUp);
        this.canvas.removeEventListener("wheel", this.onWheel);
        this.scene.traverse(o => {
            if (o instanceof Mesh) {
                o.geometry.dispose();
                const material = o.material as Material & { map?: { dispose(): void } | null };
                material.map?.dispose();
                material.dispose();
            }
        });
        this.renderer.dispose();
    }

    private cancelDive() {
        if (!this.diving) return;
        this.diving = false;
        this.turn = null;
        this.settleDive?.(false);
        this.settleDive = null;
    }

    private turnTo(to: Quaternion, distance: number, seconds: number, done?: () => void) {
        // A turn cut short still settles whoever waits on it.
        this.turn?.done?.();
        this.spin.set(0, 0);
        this.turn = { from: this.globe.quaternion.clone(), to, fromD: this.distance, toD: distance, t: 0, s: seconds, done };
    }

    private frame = (now: number) => {
        this.raf = requestAnimationFrame(this.frame);
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.rect = this.canvas.getBoundingClientRect();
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
        } else if (this.idle) {
            this.rotate(IDLE_SPIN * dt, 0);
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
        const w = Math.round(this.rect?.width ?? this.canvas.clientWidth);
        const h = Math.round(this.rect?.height ?? this.canvas.clientHeight);
        if (w === 0 || h === 0) return;
        const size = this.renderer.getSize(new Vector2());
        if (size.x !== w || size.y !== h) {
            this.renderer.setSize(w, h, false);
            this.renderer.getDrawingBufferSize(this.borderMaterial.resolution);
            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
            // Far enough that the globe, with a margin, fits the narrower way.
            const across = Math.tan((FOV / 2) * DEG) * Math.min(1, this.camera.aspect);
            this.far = Math.max(FAR, 1 + FAR_MARGIN / across);
            this.distance = this.sized ? Math.min(this.distance, this.far) : this.far;
            this.sized = true;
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
        if (this.diving || this.idle) return;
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
        if (this.diving || this.idle) return;
        this.turn = null;
        this.zoomBy(Math.exp(e.deltaY * 0.0015));
    };

    private zoomBy(k: number) {
        this.distance = MathUtils.clamp(1 + (this.distance - 1) * k, NEAR, this.far);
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

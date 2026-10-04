import {
    BoxGeometry,
    Color,
    DirectionalLight,
    ExtrudeGeometry,
    HemisphereLight,
    Mesh,
    MeshLambertMaterial,
    PerspectiveCamera,
    Scene,
    Shape,
    ShapeGeometry,
    Vector2
} from "three";
import type { Job, JobTable } from "../../core/offscreen/job";

/** A look to show: what the start screen's slider turns. */
export interface TurntableParams {
    colour: number;
    /** Square frame side, device pixels. */
    size: number;
    frames: number;
}

const SLAB = 2.8;
const SLAB_HEIGHT = 0.32;
const CUBE = 1;
const TRAIL_HALF = CUBE * 0.5;
/** How far the view swings each way, radians. */
const SWING = 0.65;

function roundedSquare(side: number, r: number): Shape {
    const h = side / 2;
    const s = new Shape();
    s.moveTo(-h + r, -h);
    s.lineTo(h - r, -h);
    s.quadraticCurveTo(h, -h, h, -h + r);
    s.lineTo(h, h - r);
    s.quadraticCurveTo(h, h, h - r, h);
    s.lineTo(-h + r, h);
    s.quadraticCurveTo(-h, h, -h, h - r);
    s.lineTo(-h, -h + r);
    s.quadraticCurveTo(-h, -h, -h + r, -h);
    return s;
}

/** A flat band of the trail's width along a curve leaving the slab. */
function trailShape(): Shape {
    const pts: Vector2[] = [];
    const left: Vector2[] = [];
    const right: Vector2[] = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
        const t = i / n;
        // From under the cube out past the slab's corner, bending as it goes.
        pts.push(new Vector2(0.2 + t * 2.7, -0.1 - t * t * 1.6 + t * 0.5));
    }
    for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const d = b.clone().sub(a).normalize();
        const nrm = new Vector2(-d.y, d.x).multiplyScalar(TRAIL_HALF);
        left.push(pts[i].clone().add(nrm));
        right.push(pts[i].clone().sub(nrm));
    }
    return new Shape([...left, ...right.reverse()]);
}

/**
 * The player's look on a slab of its own ground with its trail running off:
 * the cube, zone and trail lit as in a game, against nothing (transparent),
 * swinging gently. Frames loop.
 */
export const turntable: Job<TurntableParams> = async (ctx, { colour, size, frames }) => {
    ctx.setSize(size, size);
    const scene = new Scene();
    scene.add(new HemisphereLight(0xffffff, 0x444466, 1.2));
    const sun = new DirectionalLight(0xffffff, 0.6);
    sun.position.set(10, 20, 10);
    scene.add(sun);

    const zoneColour = new Color(colour);
    const mats = [
        new MeshLambertMaterial({ color: zoneColour }),
        // The ground a shade lighter and the trail a shade darker than the
        // cube, so the three read apart at this size.
        new MeshLambertMaterial({ color: zoneColour.clone().lerp(new Color(0xffffff), 0.22) }),
        new MeshLambertMaterial({ color: zoneColour.clone().multiplyScalar(0.8) })
    ];
    const geos = [
        new ExtrudeGeometry(roundedSquare(SLAB, 0.5), { depth: SLAB_HEIGHT, bevelEnabled: false }),
        new BoxGeometry(CUBE, CUBE, CUBE),
        new ShapeGeometry(trailShape())
    ];
    const [slabGeo, cubeGeo, trailGeo] = geos;
    slabGeo.rotateX(-Math.PI / 2);
    trailGeo.rotateX(-Math.PI / 2);

    const slab = new Mesh(slabGeo, mats[1]);
    const cube = new Mesh(cubeGeo, mats[0]);
    cube.position.y = SLAB_HEIGHT + CUBE / 2;
    cube.rotation.y = -0.35;
    const trail = new Mesh(trailGeo, mats[2]);
    trail.position.y = 0.04;
    scene.add(trail, slab, cube);

    const camera = new PerspectiveCamera(30, 1, 0.1, 100);
    const out: ImageBitmap[] = [];
    try {
        for (let i = 0; i < frames; i++) {
            const a = 0.5 + SWING * Math.sin((i / frames) * Math.PI * 2);
            camera.position.set(0.7 + Math.sin(a) * 7.4, 5.6, Math.cos(a) * 7.4);
            camera.lookAt(0.7, 0.35, 0.2);
            ctx.renderer.render(scene, camera);
            out.push(await ctx.capture());
        }
    } finally {
        geos.forEach(g => g.dispose());
        mats.forEach(m => m.dispose());
    }
    return out;
};

export const PREVIEW_JOBS: JobTable = { turntable };

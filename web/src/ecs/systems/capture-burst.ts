import * as THREE from "three";

/**
 * Celebration when the human closes a loop: a fountain of small cubes in its
 * colour, thrown up and out from the player cube.
 *
 * The death burst's cousin, tuned to read as a reward rather than a loss:
 * more pieces, flung higher, popping in rather than starting whole, and
 * living a little longer. Unlike death the player cube stays; the burst goes
 * off around it. Bigger captures throw more cubes.
 */

const PIECE_SIZE = 0.28;
/** Pieces for the smallest capture, and the most any capture gets. */
const MIN_PIECES = 10;
const MAX_PIECES = 22;
/** Extra pieces per percent of the field won. */
const PIECES_PER_PERCENT = 8;

const LIFE = 1.1;
/** Fraction of the life at full opacity before the fade. */
const SOLID = 0.55;
/** Seconds a piece takes to pop from nothing to full size (with overshoot). */
const POP = 0.12;

const GRAVITY = -22;
/** Outward speed range, and the upward throw on top of it. */
const SPEED_MIN = 3;
const SPEED_MAX = 7.5;
const LIFT_MIN = 6;
const LIFT_MAX = 10;
const SPIN = 14;
const BOUNCE = 0.45;
const FRICTION = 0.75;
/** Where pieces start: the player cube's upper half. */
const START_Y = 0.8;
const FLOOR_Y = PIECE_SIZE * 0.5;

interface Piece {
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    sx: number;
    sy: number;
    sz: number;
    /** Stagger: seconds after the burst this piece appears. */
    delay: number;
}

interface Burst {
    /** One material per burst, so all its pieces fade together. */
    mat: THREE.MeshLambertMaterial;
    pieces: Piece[];
    t: number;
}

const bursts: Burst[] = [];
const meshPool: THREE.Mesh[] = [];
let geo: THREE.BoxGeometry | null = null;

function takeMesh(scene: THREE.Scene, mat: THREE.Material): THREE.Mesh {
    const mesh = meshPool.pop() ?? new THREE.Mesh((geo ??= new THREE.BoxGeometry(1, 1, 1)), mat);
    mesh.material = mat;
    mesh.frustumCulled = false;
    mesh.visible = true;
    scene.add(mesh);
    return mesh;
}

/** Throw a capture burst at world point `x, y`. `gain` is the field fraction won. */
export function spawnCaptureBurst(scene: THREE.Scene, x: number, y: number, color: number, gain: number) {
    const count = Math.min(MAX_PIECES, MIN_PIECES + Math.round(gain * 100 * PIECES_PER_PERCENT));
    const mat = new THREE.MeshLambertMaterial({ color, transparent: true });
    const pieces: Piece[] = [];

    for (let i = 0; i < count; i++) {
        // Even spread round the circle with jitter, so no side is bare.
        const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.6;
        const speed = SPEED_MIN + Math.random() * (SPEED_MAX - SPEED_MIN);
        const mesh = takeMesh(scene, mat);
        mesh.position.set(x + Math.cos(a) * 0.3, START_Y, y + Math.sin(a) * 0.3);
        mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        mesh.scale.setScalar(0);
        pieces.push({
            mesh,
            vx: Math.cos(a) * speed,
            vy: LIFT_MIN + Math.random() * (LIFT_MAX - LIFT_MIN),
            vz: Math.sin(a) * speed,
            sx: (Math.random() * 2 - 1) * SPIN,
            sy: (Math.random() * 2 - 1) * SPIN,
            sz: (Math.random() * 2 - 1) * SPIN,
            delay: Math.random() * 0.08
        });
    }
    bursts.push({ mat, pieces, t: 0 });
}

/** Overshooting ease: 0 → ~1.15 → 1, for the pop-in. */
function popScale(t: number): number {
    if (t >= 1) return 1;
    const s = 1.7;
    const u = t - 1;
    return 1 + (s + 1) * u * u * u + s * u * u;
}

/** Advance every burst. Driven by the loop's `dt`, so it pauses with the game. */
export function captureBurstSystem(scene: THREE.Scene, dt: number) {
    for (let b = bursts.length - 1; b >= 0; b--) {
        const burst = bursts[b];
        burst.t += dt;

        if (burst.t >= LIFE) {
            for (const piece of burst.pieces) {
                scene.remove(piece.mesh);
                meshPool.push(piece.mesh);
            }
            burst.mat.dispose();
            bursts.splice(b, 1);
            continue;
        }

        const life = burst.t / LIFE;
        const fade = life <= SOLID ? 0 : (life - SOLID) / (1 - SOLID);
        burst.mat.opacity = 1 - fade;

        for (const piece of burst.pieces) {
            const age = burst.t - piece.delay;
            if (age <= 0) continue;
            piece.vy += GRAVITY * dt;
            const p = piece.mesh.position;
            p.x += piece.vx * dt;
            p.y += piece.vy * dt;
            p.z += piece.vz * dt;
            if (p.y < FLOOR_Y) {
                p.y = FLOOR_Y;
                piece.vy = -piece.vy * BOUNCE;
                piece.vx *= FRICTION;
                piece.vz *= FRICTION;
            }
            piece.mesh.rotation.x += piece.sx * dt;
            piece.mesh.rotation.y += piece.sy * dt;
            piece.mesh.rotation.z += piece.sz * dt;
            piece.mesh.scale.setScalar(PIECE_SIZE * popScale(age / POP) * (1 - fade * 0.6));
        }
    }
}

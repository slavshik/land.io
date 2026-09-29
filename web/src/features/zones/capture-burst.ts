import * as THREE from "three";
import { playerColor } from "../../core/identity/colors";
import { P } from "../../core/engine/frame-layout";
import { ownerAt } from "../../core/engine/owner-grid";
import { returnFadeMaterial, takeFadeMaterial } from "../../core/scene/fade-materials";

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
    const mat = takeFadeMaterial(color);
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
            returnFadeMaterial(burst.mat);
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

/*
 * Cut sparks: while the human drives across someone else's zone, it throws a
 * steady trickle of small cubes in that zone's colour, as if chipping it.
 * Much smaller than a capture burst: four tiny pieces every `SPARK_EVERY`
 * seconds, short-lived, shrinking out rather than fading, so every spark of
 * one colour shares one cached material and nothing is allocated per spark
 * once the pool is warm.
 */
const SPARK_EVERY = 0.08;
const SPARK_PIECES = 4;
const SPARK_SIZE = 0.25;
/** Mixed toward white, or a spark vanishes against the zone it came from. */
const SPARK_LIGHTEN = 0.35;
const SPARK_LIFE = 0.55;
const SPARK_SPEED_MIN = 1.5;
const SPARK_SPEED_MAX = 3.2;
const SPARK_LIFT_MIN = 3.5;
const SPARK_LIFT_MAX = 5.5;
/** Zone slabs stand 0.75 tall; sparks leave from, and land on, their top. */
const SPARK_START_Y = 0.85;
const SPARK_FLOOR_Y = 0.75 + SPARK_SIZE * 0.5;

interface Spark {
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    sx: number;
    sz: number;
    t: number;
}

const sparks: Spark[] = [];
const sparkMats = new Map<number, THREE.MeshLambertMaterial>();
let sparkTimer = 0;
let lastX = NaN;
let lastY = NaN;

function sparkMaterial(color: number): THREE.MeshLambertMaterial {
    let mat = sparkMats.get(color);
    if (!mat) {
        const c = new THREE.Color(color).lerp(new THREE.Color(0xffffff), SPARK_LIGHTEN);
        mat = new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.25 });
        sparkMats.set(color, mat);
    }
    return mat;
}

function spawnCutSpark(scene: THREE.Scene, x: number, y: number, color: number) {
    const mat = sparkMaterial(color);
    for (let i = 0; i < SPARK_PIECES; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = SPARK_SPEED_MIN + Math.random() * (SPARK_SPEED_MAX - SPARK_SPEED_MIN);
        const mesh = takeMesh(scene, mat);
        mesh.position.set(x, SPARK_START_Y, y);
        mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        mesh.scale.setScalar(SPARK_SIZE);
        sparks.push({
            mesh,
            vx: Math.cos(a) * speed,
            vy: SPARK_LIFT_MIN + Math.random() * (SPARK_LIFT_MAX - SPARK_LIFT_MIN),
            vz: Math.sin(a) * speed,
            sx: (Math.random() * 2 - 1) * SPIN,
            sz: (Math.random() * 2 - 1) * SPIN,
            t: 0
        });
    }
}

/**
 * Throw sparks while the human (header index 0) is moving over another
 * player's zone, and advance the live ones. Runs every render frame.
 */
export function cutSparkSystem(scene: THREE.Scene, headers: Float32Array, dt: number) {
    if (headers.length > P.alive && headers[P.alive] > 0) {
        const x = headers[P.x];
        const y = headers[P.y];
        const moved = x !== lastX || y !== lastY;
        lastX = x;
        lastY = y;
        const owner = ownerAt(x, y);
        sparkTimer -= dt;
        if (moved && owner !== 0 && owner !== headers[P.id] && sparkTimer <= 0) {
            spawnCutSpark(scene, x, y, playerColor(owner));
            sparkTimer = SPARK_EVERY;
        }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
        const spark = sparks[i];
        spark.t += dt;
        if (spark.t >= SPARK_LIFE) {
            scene.remove(spark.mesh);
            meshPool.push(spark.mesh);
            // Swap-remove: order does not matter.
            sparks[i] = sparks[sparks.length - 1];
            sparks.pop();
            continue;
        }
        spark.vy += GRAVITY * dt;
        const p = spark.mesh.position;
        p.x += spark.vx * dt;
        p.y += spark.vy * dt;
        p.z += spark.vz * dt;
        if (p.y < SPARK_FLOOR_Y) {
            p.y = SPARK_FLOOR_Y;
            spark.vy = -spark.vy * BOUNCE;
            spark.vx *= FRICTION;
            spark.vz *= FRICTION;
        }
        spark.mesh.rotation.x += spark.sx * dt;
        spark.mesh.rotation.z += spark.sz * dt;
        spark.mesh.scale.setScalar(SPARK_SIZE * (1 - spark.t / SPARK_LIFE));
    }
}

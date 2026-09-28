import * as THREE from "three";
import { returnFadeMaterial, takeFadeMaterial } from "../../core/scene/fade-materials";

const CUBE_SIZE = 1.0;
const CUBE_Y = 0.5;

/** 2x2x2 split of the player cube. */
const SHARDS_PER_AXIS = 2;
const SHARD_SIZE = CUBE_SIZE / SHARDS_PER_AXIS;
const SHARD_COUNT = SHARDS_PER_AXIS ** 3;

/** Seconds a burst lives. Kept under the 1.0s respawn delay so the human's
 *  own shards are gone, or nearly, by the time the new cube appears. */
const BURST_LIFE = 0.75;
/** Fraction of the life spent at full opacity before the fade starts. */
const BURST_SOLID = 0.45;

const GRAVITY = -20;
/** Outward speed, scaled by how far the shard sits from the cube's centre. */
const BURST_SPEED = 6.5;
/** Added to every shard so the cube bursts up as well as apart. */
const BURST_LIFT = 3.5;
/** Peak tumble rate, rad/s. */
const SPIN = 10.0;
/** Energy kept across a floor bounce, vertical and horizontal. */
const BOUNCE = 0.35;
const FRICTION = 0.7;

const FLOOR_Y = SHARD_SIZE * 0.5;

interface Shard {
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    /** Tumble rate per axis, rad/s. */
    sx: number;
    sy: number;
    sz: number;
}

interface Burst {
    /** One material per burst, so the whole cube fades as one piece. */
    mat: THREE.MeshLambertMaterial;
    shards: Shard[];
    /** Seconds since the player died. */
    t: number;
}

const bursts: Burst[] = [];
/** Meshes returned by finished bursts, ready to be flown again. */
const meshPool: THREE.Mesh[] = [];

let shardGeo: THREE.BoxGeometry | null = null;

function takeMesh(scene: THREE.Scene, mat: THREE.Material): THREE.Mesh {
    const pooled = meshPool.pop();
    if (pooled) {
        pooled.material = mat;
        pooled.visible = true;
        scene.add(pooled);
        return pooled;
    }
    if (!shardGeo) shardGeo = new THREE.BoxGeometry(SHARD_SIZE, SHARD_SIZE, SHARD_SIZE);
    const mesh = new THREE.Mesh(shardGeo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
}

/**
 * Break a player cube into shards at the spot it died.
 *
 * `cubeRenderSystem` hides the cube on the same frame (`cube.visible = alive`),
 * so the shards stand in for it rather than sitting on top of it.
 *
 * `worldX`/`worldY` are game-space 2D; the cube lives at `(x, CUBE_Y, y)`.
 * `angle` is the steering angle, converted to the cube's yaw the same way
 * `cubeRenderSystem` does it, so the pieces start out lined up with the cube
 * the player was actually looking at.
 */
export function spawnDeathBurst(
    scene: THREE.Scene,
    worldX: number,
    worldY: number,
    angle: number,
    color: number
) {
    const yaw = Math.atan2(-Math.cos(angle), -Math.sin(angle));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    const mat = takeFadeMaterial(color);
    const shards: Shard[] = [];
    const half = SHARD_SIZE * 0.5;

    for (let i = 0; i < SHARD_COUNT; i++) {
        // Local offsets of a 2x2x2 split: -half or +half on each axis.
        const ox = (i & 1 ? 1 : -1) * half;
        const oy = (i & 2 ? 1 : -1) * half;
        const oz = (i & 4 ? 1 : -1) * half;

        // Yaw is about Y, so only x/z rotate.
        const wx = ox * cos + oz * sin;
        const wz = -ox * sin + oz * cos;

        const mesh = takeMesh(scene, mat);
        mesh.position.set(worldX + wx, CUBE_Y + oy, worldY + wz);
        mesh.rotation.set(0, yaw, 0);
        mesh.scale.setScalar(1);

        // Fly apart along the offset — that is the direction the piece was
        // already sitting in — with a little jitter so eight cubes do not
        // scatter in a perfectly symmetric star every single time.
        const jitter = 0.7 + Math.random() * 0.6;
        shards.push({
            mesh,
            vx: (wx / half) * BURST_SPEED * jitter * 0.5,
            vy: (oy / half) * BURST_SPEED * 0.3 + BURST_LIFT * jitter,
            vz: (wz / half) * BURST_SPEED * jitter * 0.5,
            sx: (Math.random() * 2 - 1) * SPIN,
            sy: (Math.random() * 2 - 1) * SPIN,
            sz: (Math.random() * 2 - 1) * SPIN
        });
    }

    bursts.push({ mat, shards, t: 0 });
}

/**
 * Advance every live burst. Driven by the loop's `dt`, not the wall clock, so
 * the pieces freeze with the rest of the game while it is paused.
 */
export function deathEffectsSystem(scene: THREE.Scene, dt: number) {
    for (let b = bursts.length - 1; b >= 0; b--) {
        const burst = bursts[b];
        burst.t += dt;

        if (burst.t >= BURST_LIFE) {
            for (const shard of burst.shards) {
                scene.remove(shard.mesh);
                meshPool.push(shard.mesh);
            }
            returnFadeMaterial(burst.mat);
            bursts.splice(b, 1);
            continue;
        }

        const life = burst.t / BURST_LIFE;
        const fade = life <= BURST_SOLID ? 0 : (life - BURST_SOLID) / (1 - BURST_SOLID);
        burst.mat.opacity = 1 - fade;
        const scale = 1 - fade * 0.55;

        for (const shard of burst.shards) {
            shard.vy += GRAVITY * dt;
            const p = shard.mesh.position;
            p.x += shard.vx * dt;
            p.y += shard.vy * dt;
            p.z += shard.vz * dt;

            if (p.y < FLOOR_Y) {
                p.y = FLOOR_Y;
                shard.vy = -shard.vy * BOUNCE;
                shard.vx *= FRICTION;
                shard.vz *= FRICTION;
            }

            shard.mesh.rotation.x += shard.sx * dt;
            shard.mesh.rotation.y += shard.sy * dt;
            shard.mesh.rotation.z += shard.sz * dt;
            shard.mesh.scale.setScalar(scale);
        }
    }
}

import * as THREE from "three";
import { defineQuery } from "bitecs";
import { PlayerData, Trail } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";
import { TrailVisual } from "../../core/ecs/types/TrailVisual";
import { playerDepthBias, MAX_BIAS } from "../../core/scene/depth-bias";
import { buildGrooveRibbon } from "./groove-ribbon";
import { arcLengths, ERASE_MIN, ERASE_TAPER, erasedSpan, eraseGroove, sliceByArc, taperEaten } from "./trail-erase";
import { deathFadeProgress } from "../death";
import { uploadPrefix } from "../../core/scene/upload";

const CUBE_SIZE = 1.0;
const TRAIL_HEIGHT = 0.05;
const ZONE_HEIGHT = 0.75;
const MAX_TRAIL_VERTS = 4096;
const MAX_TRAIL_SEGMENTS = 128;
/** Checker cell size in world units. World-space, so it does not swim when the camera moves. */
const WEAVE_CELL = 0.22;
/**
 * How far short of the player the trail ribbon stops, in world units.
 *
 * The head point is the player's position, which is also the cube's centre, so
 * without this the ribbon runs half a cube deep into the cube's own volume —
 * exactly the cube's width, at `TRAIL_HEIGHT` just above its floor. Every one
 * of those is a depth comparison too close to call. Half the cube puts the end
 * at the cube's trailing face, where the cube hides it.
 */
const TRAIL_HEAD_INSET = CUBE_SIZE * 0.5;
/** Darkness of the groove shadow at its core. */
const GROOVE_OPACITY = 0.42;
/** Fraction of the half-width the shadow fades out over. */
const GROOVE_SOFT = 0.3;
/**
 * Groove half-width. Wider than the trail's own half-width so that, once the
 * soft edge has eaten into it, the shadow reads as the same width as the trail
 * that casts it.
 */
const GROOVE_HALF_WIDTH = (CUBE_SIZE * 0.5) / (1 - GROOVE_SOFT * 0.5);

const trailQuery = defineQuery([PlayerData, Trail]);

/**
 * Opt-in for now: see docs/RENDER-ZFIGHT.md. Costs one extra draw call per
 * trail while on, which is why shipping it would want gating to the trails
 * that actually overlap someone.
 */
let weaveEnabled = false;
export function setTrailWeaveEnabled(on: boolean) {
    weaveEnabled = on;
}

function createTrailVisual(color: number, playerId: number, scene: THREE.Scene): TrailVisual {
    // Trail mesh
    const trailGeo = new THREE.BufferGeometry();
    const trailPositions = new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_VERTS * 3), 3);
    trailPositions.setUsage(THREE.DynamicDrawUsage);
    trailGeo.setAttribute("position", trailPositions);

    const trailIndex = new THREE.BufferAttribute(new Uint16Array((MAX_TRAIL_VERTS / 2) * 6), 1);
    trailIndex.setUsage(THREE.DynamicDrawUsage);
    trailGeo.setIndex(trailIndex);

    // Every trail ribbon is drawn at exactly TRAIL_HEIGHT, so two players'
    // trails crossing — or running alongside each other — are coplanar with
    // nothing to break the depth tie.
    //
    // The sign matters here in a way it does not for zones. A trail clears the
    // ground by TRAIL_HEIGHT (0.05), and the largest bias is worth roughly
    // 0.045 world units at the usual camera distance — so biasing *away* like
    // the zones do sinks high-slot players' trails into the field, which is
    // what the groove screenshots caught. Biasing toward the viewer instead is
    // safe: the nearest thing above a trail is a zone top 0.7 away.
    //
    // `forceSinglePass` on every see-through double-sided ribbon here: three
    // otherwise draws one in two passes, back faces then front, flagging the
    // material for recompile before each, so every trail cost two draw calls
    // and two program look-ups a frame. A flat ribbon has nothing to sort
    // between its faces (ADR 117).
    const trailMat = new THREE.MeshLambertMaterial({
        color,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -(MAX_BIAS + 1 - playerDepthBias(playerId))
    });
    const trailMesh = new THREE.Mesh(trailGeo, trailMat);
    trailMesh.frustumCulled = false;
    trailMesh.renderOrder = 3;
    scene.add(trailMesh);

    // PROTOTYPE weave pass. Shares `trailGeo` with the pass above — no extra
    // geometry, no extra buffer updates, one extra draw call. A strong negative
    // depth bias puts it in front of any other trail, and the checker discard
    // means it only claims half the pixels, so wherever two trails cover the
    // same ground the two colours interleave. Where a trail is alone it simply
    // repaints its own colour, which changes nothing.
    // Same material as the pass above, so a trail that overlaps nobody is
    // repainted in its own colour with its own lighting and looks unchanged.
    // Only the discard and the reversed depth ordering differ.
    const weaveMat = new THREE.MeshLambertMaterial({
        color,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        // In front of every normal trail pass, and ordered the opposite way
        // round, so the checker's other half goes to the other trail.
        polygonOffsetUnits: -(100 + playerDepthBias(playerId))
    });
    weaveMat.onBeforeCompile = shader => {
        shader.uniforms.uCell = { value: WEAVE_CELL };
        shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vWeaveWorld;")
            .replace(
                "#include <begin_vertex>",
                "#include <begin_vertex>\nvWeaveWorld = (modelMatrix * vec4(position, 1.0)).xyz;"
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                "#include <common>\nuniform float uCell;\nvarying vec3 vWeaveWorld;"
            )
            .replace(
                "#include <clipping_planes_fragment>",
                "#include <clipping_planes_fragment>\n" +
                    "vec2 weaveCell = floor(vWeaveWorld.xz / uCell);\n" +
                    "if (mod(weaveCell.x + weaveCell.y, 2.0) < 0.5) discard;"
            );
    };

    const weaveMesh = new THREE.Mesh(trailGeo, weaveMat);
    weaveMesh.frustumCulled = false;
    weaveMesh.renderOrder = 4;
    weaveMesh.visible = weaveEnabled;
    scene.add(weaveMesh);

    // Groove overlay: the shadow a trail casts on the zone top it is crossing.
    const grooveGeo = new THREE.BufferGeometry();
    const groovePositions = new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_VERTS * 3), 3);
    groovePositions.setUsage(THREE.DynamicDrawUsage);
    grooveGeo.setAttribute("position", groovePositions);
    // Signed position across the ribbon, -1 on one rail and +1 on the other.
    const grooveEdge = new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_VERTS), 1);
    grooveEdge.setUsage(THREE.DynamicDrawUsage);
    grooveGeo.setAttribute("aEdge", grooveEdge);
    const grooveIndex = new THREE.BufferAttribute(new Uint16Array((MAX_TRAIL_VERTS / 2) * 6), 1);
    grooveIndex.setUsage(THREE.DynamicDrawUsage);
    grooveGeo.setIndex(grooveIndex);
    // A flat black quad reads as paint. Fading the long sides out turns it into
    // a shadow, and incidentally hides the stair-stepping a hard-edged diagonal
    // band shows against the flat zone top. The ends stay hard: that is where
    // the trail leaves the zone, and a soft end would look like the groove
    // faded out rather than ran off the edge.
    // ShaderMaterial defaults to FrontSide while the ribbon is built DoubleSide
    // — leave the explicit `side` alone or the overlay silently draws nothing.
    const grooveMat = new THREE.ShaderMaterial({
        uniforms: {
            uOpacity: { value: GROOVE_OPACITY },
            uSoft: { value: GROOVE_SOFT }
        },
        vertexShader: `
            attribute float aEdge;
            varying float vEdge;
            void main() {
                vEdge = aEdge;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uOpacity;
            uniform float uSoft;
            varying float vEdge;
            void main() {
                // Ascending edges, then inverted. smoothstep is undefined when
                // edge0 >= edge1 (GLSL spec), so the reversed-argument spelling
                // this replaced only worked by the grace of one driver.
                float a = uOpacity * (1.0 - smoothstep(1.0 - uSoft, 1.0, abs(vEdge)));
                gl_FragColor = vec4(0.0, 0.0, 0.0, a);
            }
        `,
        transparent: true,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        depthWrite: false
    });
    const grooveMesh = new THREE.Mesh(grooveGeo, grooveMat);
    grooveMesh.frustumCulled = false;
    grooveMesh.renderOrder = 2;
    scene.add(grooveMesh);

    // Trail data texture for zone cutout shader
    const trailTexData = new Float32Array(MAX_TRAIL_SEGMENTS * 4);
    const trailDataTex = new THREE.DataTexture(
        trailTexData,
        MAX_TRAIL_SEGMENTS,
        1,
        THREE.RGBAFormat,
        THREE.FloatType
    );
    trailDataTex.minFilter = THREE.NearestFilter;
    trailDataTex.magFilter = THREE.NearestFilter;
    trailDataTex.needsUpdate = true;

    // Slack for the points the shaping adds: the tail taper, the re-planted
    // head, and while dying a second run and the tapers at both eaten ends.
    const taperScratch = new Float32Array((MAX_TRAIL_VERTS / 2 + 16) * 3);

    return {
        trailMesh,
        weaveMesh,
        trailPositions,
        trailIndex,
        grooveMesh,
        groovePositions,
        grooveEdge,
        grooveIndex,
        taperScratch,
        arcScratch: new Float32Array(MAX_TRAIL_VERTS / 2),
        runScratch: new Float32Array(MAX_TRAIL_VERTS + 4),
        grooveScratch: new Float32Array(2048),
        erasing: false,
        builtData: null,
        builtGroove: null,
        builtCount: -1,
        builtCut: 0,
        builtErase: 0,
        trailDataTex,
        rawTrailData: null,
        rawTrailCount: 0
    };
}

/**
 * Trail render system: creates trail + groove meshes, updates geometry each frame.
 */
export function trailRenderSystem(world: GameWorld, scene: THREE.Scene) {
    const entities = trailQuery(world.ecs);

    for (const eid of entities) {
        let vis = world.trails.get(eid);

        // Lazy init
        if (!vis) {
            const color = PlayerData.color[eid];
            vis = createTrailVisual(color, PlayerData.id[eid], scene);
            world.trails.set(eid, vis);
        }

        // Update color
        const color = PlayerData.color[eid];
        const trailMat = vis.trailMesh.material as THREE.MeshLambertMaterial;
        if (trailMat.color.getHex() !== color) {
            trailMat.color.set(color);
        }
        // Entities are recycled, so a mesh can outlive the player it was built
        // for; keep the bias with the id the way the colour is kept.
        const bias = -(MAX_BIAS + 1 - playerDepthBias(PlayerData.id[eid]));
        if (trailMat.polygonOffsetUnits !== bias) {
            trailMat.polygonOffsetUnits = bias;
        }

        // Death fade. During the dying grace period the trail is not faded
        // but eaten away from the cut (see `updateTrailGeometry`), so by the
        // death there is nothing left of it to fade.
        const fade = deathFadeProgress(eid);
        const alpha = fade === null ? 1.0 : 1.0 - fade;
        trailMat.opacity = alpha;

        // The shadow has to fade with the trail that casts it, or a dead player
        // leaves a dark stripe lying on the zone.
        const grooveMat = vis.grooveMesh.material as THREE.ShaderMaterial;
        grooveMat.uniforms.uOpacity.value = GROOVE_OPACITY * alpha;

        // The weave repaints the same geometry a second time, which is free at
        // full opacity and is not free once the trail starts fading: on the
        // checker's lit half the two passes composite to 1-(1-a)^2, so at a=0.5
        // half the squares sit at 0.75 and half at 0.5 and a trail overlapping
        // nobody dissolves into a checkerboard. Compositing the passes before
        // applying opacity would need a render target; a prototype behind a flag
        // does not, so it simply stands down for the length of the fade.
        vis.weaveMesh.visible = weaveEnabled && fade === null;
        const weaveMat = vis.weaveMesh.material as THREE.MeshLambertMaterial;
        if (weaveMat.color.getHex() !== color) weaveMat.color.set(color);
        weaveMat.opacity = alpha;

        // Freeze the ribbon while it fades — the engine has already dropped the
        // points, so rebuilding would empty the draw range on the first frame.
        // A trail that was being erased when its owner died is all but gone:
        // clear the last scraps instead of fading them.
        if (fade !== null) {
            vis.builtCount = -1;
            if (vis.erasing) {
                vis.erasing = false;
                vis.trailMesh.geometry.setDrawRange(0, 0);
                vis.grooveMesh.geometry.setDrawRange(0, 0);
            }
            continue;
        }

        const data = world.trailData.get(eid) ?? null;
        const count = Trail.pointCount[eid];
        const grooveData = world.grooveData.get(eid) ?? null;
        const cut = PlayerData.cutAt[eid];
        const progress = PlayerData.dyingProgress[eid];
        const erase = PlayerData.alive[eid] > 0 && cut >= 0 && progress > 0 ? progress : 0;

        updateTrailGeometry(vis, data, count, grooveData, cut, erase);
    }
}

/**
 * Taper the ribbon's head into the cube instead of stopping it at the cube's
 * face.
 *
 * Squaring the ribbon off at the cube's trailing face keeps it out of the cube,
 * but only lines up while the cube faces the way the ribbon runs. During a turn
 * it does not: the end cap is square to the *ribbon*, the cube's trailing face
 * is square to the *facing*, and between the two a wedge of background opens at
 * the seam. It is plainly visible by 30 degrees of mismatch.
 *
 * So the ribbon reaches the player's position after all — the one point that is
 * inside the cube no matter how the cube is turned — but arrives there at zero
 * width, widening to full width by the trailing face. The wedge it sweeps is
 * far narrower than the cube everywhere except at that face, so it stays hidden
 * where the square end could not, and there is nothing left for a gap to open
 * between.
 *
 * Points are `(x, y, halfWidth)` triples in `buf`; returns the new count.
 * Returns 0 when the whole line is shorter than `distance` — a trail that has
 * only just left the zone is entirely under the cube, and drawing nothing is
 * the right answer.
 */
function taperHeadIntoCube(buf: Float32Array, count: number, distance: number): number {
    const head = count - 1;
    const headX = buf[head * 3];
    const headY = buf[head * 3 + 1];

    const trimmed = trimHead(buf, count, distance);
    if (trimmed === 0) return 0;

    // Re-plant the head at zero width, in front of the trimmed end.
    buf[trimmed * 3] = headX;
    buf[trimmed * 3 + 1] = headY;
    buf[trimmed * 3 + 2] = 0;
    return trimmed + 1;
}

/**
 * Pull the last `distance` world units off the end of a ribbon centre-line.
 *
 * Points are `(x, y, halfWidth)` triples in `buf`; returns the new count. Walks
 * back from the head consuming whole segments, then lands the new end part-way
 * along the segment that runs out.
 */
function trimHead(buf: Float32Array, count: number, distance: number): number {
    let remaining = distance;
    let i = count - 1;
    while (i > 0) {
        const cur = i * 3;
        const prev = (i - 1) * 3;
        const dx = buf[cur] - buf[prev];
        const dy = buf[cur + 1] - buf[prev + 1];
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len >= remaining) {
            const t = len > 1e-6 ? (len - remaining) / len : 0;
            buf[cur] = buf[prev] + dx * t;
            buf[cur + 1] = buf[prev + 1] + dy * t;
            return i + 1;
        }
        remaining -= len;
        i--;
    }
    return 0;
}

/**
 * Shape one run of trail centre-line for the ribbon: `m` points of `src` as
 * (x, y) pairs in, `(x, y, halfWidth)` triples out at `out`; returns how many.
 *
 * `base`: the run starts at the zone. It gets a zero-width point a cube back,
 * inside the zone, and full width a cube in, so it grows out of the
 * territory. `head`: the run ends at the player, tapering into the cube (see
 * `taperHeadIntoCube`). A run with neither is a middle piece.
 */
function shapeRun(src: Float32Array, m: number, out: Float32Array, hw: number, base: boolean, head: boolean): number {
    let n = 0;
    const push = (x: number, y: number, w: number) => {
        out[n * 3] = x;
        out[n * 3 + 1] = y;
        out[n * 3 + 2] = w;
        n++;
    };
    if (m >= 2 && base) {
        const x0 = src[0];
        const y0 = src[1];
        const dx = src[2] - x0;
        const dy = src[3] - y0;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0.001) push(x0 - (dx / len) * CUBE_SIZE, y0 - (dy / len) * CUBE_SIZE, 0);
        push(x0, y0, hw);
        if (len > CUBE_SIZE) push(x0 + dx * (CUBE_SIZE / len), y0 + dy * (CUBE_SIZE / len), hw);
        for (let i = 1; i < m; i++) push(src[i * 2], src[i * 2 + 1], hw);
    } else if (m >= 2) {
        for (let i = 0; i < m; i++) push(src[i * 2], src[i * 2 + 1], hw);
    } else if (m === 1) {
        push(src[0], src[1], 0);
    }
    // Narrow the ribbon to a point at the player, full width by the cube's
    // trailing face. See `taperHeadIntoCube`.
    return head ? taperHeadIntoCube(out, n, TRAIL_HEAD_INSET) : n;
}

/**
 * Rebuild one trail's ribbon and groove.
 *
 * While its owner is dying (`erase` > 0, the grace period's progress 0..1),
 * the trail is eaten away from `cut` (an arc length along the drawn trail)
 * in both directions: back towards the zone and on towards the player, both
 * at the pace of the grace period. At progress `p` what is left is the run
 * from the zone to `cut·(1 − p)` and the run from `cut + (L − cut)·p` to the
 * player, `L` being the trail's length. The second run reaches the player as
 * the grace period ends, which is when the engine kills it and drops its
 * skull. A player who gets home in time keeps what is left, and the engine
 * clears the trail anyway. See docs/adr/0078.
 */
function updateTrailGeometry(
    vis: TrailVisual,
    data: Float32Array | null,
    count: number,
    grooveData: Float32Array | null,
    cut: number,
    erase: number
) {
    // Between ticks every input is the same object or value as last frame:
    // the ribbon already drawn is the one this would build.
    if (
        data === vis.builtData &&
        count === vis.builtCount &&
        grooveData === vis.builtGroove &&
        cut === vis.builtCut &&
        erase === vis.builtErase
    ) {
        return;
    }
    vis.builtData = data;
    vis.builtCount = count;
    vis.builtGroove = grooveData;
    vis.builtCut = cut;
    vis.builtErase = erase;
    vis.erasing = erase > 0;
    if (!data || count < 2) {
        vis.trailMesh.geometry.setDrawRange(0, 0);
        vis.grooveMesh.geometry.setDrawRange(0, 0);
        vis.rawTrailData = null;
        vis.rawTrailCount = 0;
        return;
    }

    const hw = CUBE_SIZE * 0.5;
    const pos = vis.trailPositions.array as Float32Array;
    const idx = vis.trailIndex.array as Uint16Array;
    const pts = Math.min(count, MAX_TRAIL_VERTS / 2);
    const taperBuf = vis.taperScratch;

    /** No quad joins point `breakAt − 1` to `breakAt`: that is the cut. */
    let breakAt = -1;
    let taperCount: number;
    let groove = grooveData;
    if (erase <= 0) {
        taperCount = shapeRun(data, pts, taperBuf, hw, true, true);
    } else {
        const arcs = vis.arcScratch;
        const total = arcLengths(data, pts, arcs);
        const [a, b] = erasedSpan(total, cut, erase);
        const run = vis.runScratch;
        taperCount = 0;
        if (a > ERASE_MIN) {
            const m = sliceByArc(data, pts, arcs, 0, a, run);
            taperCount = taperEaten(taperBuf, shapeRun(run, m, taperBuf, hw, true, false), ERASE_TAPER, false);
        }
        breakAt = taperCount;
        if (total - b > ERASE_MIN) {
            const m = sliceByArc(data, pts, arcs, b, total, run);
            const tail = taperBuf.subarray(taperCount * 3);
            const shaped = shapeRun(run, m, tail, hw, false, false);
            const tapered = taperEaten(tail, shaped, ERASE_TAPER, true);
            taperCount += taperHeadIntoCube(tail, tapered, TRAIL_HEAD_INSET);
        }
        if (grooveData) groove = eraseGroove(grooveData, data, pts, arcs, a, b, vis.grooveScratch);
    }

    const totalPts = Math.min(taperCount, MAX_TRAIL_VERTS / 2);
    let quads = 0;

    for (let i = 0; i < totalPts; i++) {
        const bi = i * 3;
        const x = taperBuf[bi],
            y = taperBuf[bi + 1];
        // The two runs either side of a cut are separate ribbons: each end
        // takes its direction from its own run.
        const runEnd = i === totalPts - 1 || i === breakAt - 1;

        let pnx = 0,
            pnz = 0;
        if (!runEnd) {
            const ni = (i + 1) * 3;
            const dx = taperBuf[ni] - x;
            const dy = taperBuf[ni + 1] - y;
            const len = Math.sqrt(dx * dx + dy * dy);
            if (len > 0.001) {
                pnx = -dy / len;
                pnz = dx / len;
            }
        } else if (i > 0 && i !== breakAt) {
            const pi = (i - 1) * 3;
            const dx = x - taperBuf[pi];
            const dy = y - taperBuf[pi + 1];
            const len = Math.sqrt(dx * dx + dy * dy);
            if (len > 0.001) {
                pnx = -dy / len;
                pnz = dx / len;
            }
        }

        const w = taperBuf[bi + 2];

        const vi = i * 2 * 3;
        pos[vi] = x + pnx * w;
        pos[vi + 1] = TRAIL_HEIGHT;
        pos[vi + 2] = y + pnz * w;
        pos[vi + 3] = x - pnx * w;
        pos[vi + 4] = TRAIL_HEIGHT;
        pos[vi + 5] = y - pnz * w;

        if (!runEnd) {
            const ii = quads * 6;
            const v = i * 2;
            idx[ii] = v;
            idx[ii + 1] = v + 1;
            idx[ii + 2] = v + 2;
            idx[ii + 3] = v + 1;
            idx[ii + 4] = v + 3;
            idx[ii + 5] = v + 2;
            quads++;
        }
    }

    uploadPrefix(vis.trailPositions, totalPts * 6);
    uploadPrefix(vis.trailIndex, quads * 6);
    vis.trailMesh.geometry.setDrawRange(0, quads * 6);

    // Groove overlay: the shadow the trail casts on a zone top it crosses.
    // The rule lives in ./groove-ribbon so it can be tested without WebGL —
    // it is where the flicker was.
    const grooveIdxCount = buildGrooveRibbon(
        groove,
        {
            positions: vis.groovePositions.array as Float32Array,
            edges: vis.grooveEdge.array as Float32Array,
            indices: vis.grooveIndex.array as Uint16Array,
            maxPoints: MAX_TRAIL_VERTS / 2
        },
        GROOVE_HALF_WIDTH,
        ZONE_HEIGHT + 0.005
    );

    // Vertices are appended in order, so the highest index used bounds them.
    const grooveIdx = vis.grooveIndex.array as Uint16Array;
    let grooveVerts = 0;
    for (let i = 0; i < grooveIdxCount; i++) grooveVerts = Math.max(grooveVerts, grooveIdx[i] + 1);
    uploadPrefix(vis.groovePositions, grooveVerts * 3);
    uploadPrefix(vis.grooveEdge, grooveVerts);
    uploadPrefix(vis.grooveIndex, grooveIdxCount);
    vis.grooveMesh.geometry.setDrawRange(0, grooveIdxCount);

    vis.rawTrailData = data;
    vis.rawTrailCount = count;
}

/**
 * Dispose trail + groove meshes for an entity.
 */
export function disposeTrail(world: GameWorld, eid: number, scene: THREE.Scene) {
    const vis = world.trails.get(eid);
    if (!vis) return;
    scene.remove(vis.trailMesh);
    vis.trailMesh.geometry.dispose();
    (vis.trailMesh.material as THREE.Material).dispose();
    scene.remove(vis.weaveMesh);
    (vis.weaveMesh.material as THREE.Material).dispose();
    scene.remove(vis.grooveMesh);
    vis.grooveMesh.geometry.dispose();
    (vis.grooveMesh.material as THREE.Material).dispose();
    world.trails.delete(eid);
}

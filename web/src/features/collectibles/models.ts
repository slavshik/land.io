import * as THREE from "three";
import { SKULL_PATH, SKULL_VIEWBOX } from "./skull-path";

/**
 * The collectibles' 3D models: the 2D pictures given body. Both are one unit
 * across, centred on the origin, facing ±Z; the renderer scales, spins and
 * places them.
 *
 * The skull is the icon's silhouette inflated like a cushion: round all over,
 * with no flat face or bevelled edge, so it reads as a skull and not as a
 * coin stamped with one. The coin is a thick disc whose faces are drawn unlit
 * (`MeshBasicMaterial`) to keep the icon's exact colours, with a lit rim.
 */

/** Half the skull's thickness at its fullest, and how far in from its
 *  outline the surface takes to get there: a quarter circle, so the edge is
 *  round and the middle only gently domed. As fractions of its width. */
const SKULL_PUFF = 0.12;
const SKULL_ROUNDING = 0.14;
/** Spacing of the points filled in across the silhouette, so there is
 *  surface to curve. */
const SKULL_MESH = 0.03;
/** Bone white, and enough glow that the shadowed side stays bone. */
const BONE = 0xffffff;
const BONE_GLOW = 0xa8a8b0;

const COIN_DEPTH = 0.26;
const COIN_SEGMENTS = 24;
const COIN_RIM = 0xe39b00;

/** One SVG subpath (`x y L x y L ... Z`) as points, in unit-width model space. */
function points(subpath: string): THREE.Vector2[] {
    return subpath
        .replace("Z", "")
        .split("L")
        .map(p => {
            const [x, y] = p.trim().split(/\s+/).map(Number);
            // Centred, one unit wide, and y up instead of SVG's y down.
            return new THREE.Vector2((x - SKULL_VIEWBOX.w / 2) / SKULL_VIEWBOX.w, (SKULL_VIEWBOX.h / 2 - y) / SKULL_VIEWBOX.w);
        });
}

/** The skull's outline and its eye and nose holes, as loops of points. */
function skullLoops(): THREE.Vector2[][] {
    return SKULL_PATH.split("M")
        .map(sub => sub.trim())
        .filter(Boolean)
        .map(points);
}

/** Distance from `p` to the nearest edge of any of `loops`. */
function distanceToEdge(p: THREE.Vector2, loops: THREE.Vector2[][]): number {
    let best = Infinity;
    for (const loop of loops) {
        for (let i = 0; i < loop.length; i++) {
            const a = loop[i];
            const b = loop[(i + 1) % loop.length];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len2 = dx * dx + dy * dy;
            const t = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
            best = Math.min(best, Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y));
        }
    }
    return best;
}

/** Even-odd: inside the outline and outside every hole. */
function insideSkull(p: THREE.Vector2, loops: THREE.Vector2[][]): boolean {
    let inside = false;
    for (const loop of loops) {
        for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
            const a = loop[i];
            const b = loop[j];
            if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
        }
    }
    return inside;
}

/**
 * The skull as a cushion. The silhouette is filled with a lattice of points,
 * triangulated with its outline and holes (earcut takes each lone point as a
 * one-point hole, which is to say a point to triangulate through), and every
 * point is raised by its distance in from the nearest edge: a quarter circle
 * that is vertical at the outline, so front and back meet in a round rim,
 * and the eye and nose holes curve in the same way. The back mirrors the
 * front.
 */
function inflatedSkull(): THREE.BufferGeometry {
    const loops = skullLoops();
    const [outline, ...holes] = loops;
    const fill: THREE.Vector2[] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of outline) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
    }
    for (let row = 0, y = minY; y <= maxY; row++, y += SKULL_MESH * 0.866) {
        // Staggered rows make near-equilateral triangles.
        for (let x = minX + (row % 2) * SKULL_MESH * 0.5; x <= maxX; x += SKULL_MESH) {
            const p = new THREE.Vector2(x, y);
            if (insideSkull(p, loops) && distanceToEdge(p, loops) > SKULL_MESH * 0.5) fill.push(p);
        }
    }
    const faces = THREE.ShapeUtils.triangulateShape(outline, [...holes, ...fill.map(p => [p])]);
    const all = [...outline, ...holes.flat(), ...fill];

    const height = (p: THREE.Vector2) => {
        const t = Math.min(1, distanceToEdge(p, loops) / SKULL_ROUNDING);
        return SKULL_PUFF * Math.sqrt(1 - (1 - t) * (1 - t));
    };
    const n = all.length;
    const positions = new Float32Array(n * 2 * 3);
    all.forEach((p, i) => {
        const z = height(p);
        positions.set([p.x, p.y, z], i * 3);
        positions.set([p.x, p.y, -z], (n + i) * 3);
    });
    // Front faces must wind anticlockwise seen from +Z; the back, the other way.
    const [i0, i1, i2] = faces[0];
    const cross = (all[i1].x - all[i0].x) * (all[i2].y - all[i0].y) - (all[i1].y - all[i0].y) * (all[i2].x - all[i0].x);
    const index: number[] = [];
    for (const [a, b, c] of faces) {
        if (cross > 0) index.push(a, b, c, n + a, n + c, n + b);
        else index.push(a, c, b, n + a, n + b, n + c);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    geometry.center();
    return geometry;
}

/** The skull: a round white cushion, lit so its curves show. */
export function skullModel(): { geometry: THREE.BufferGeometry; material: THREE.Material } {
    return {
        geometry: inflatedSkull(),
        material: new THREE.MeshLambertMaterial({ color: BONE, emissive: BONE_GLOW })
    };
}

/** Points of a five-pointed star round `(cx, cy)`, point up. */
function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.closePath();
}

/** The coin's face, filling its texture: a darker rim, the Pop Print yellow
 *  face, a highlight, and a star stamped in it. */
function coinFace(): THREE.Texture {
    const size = 128;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    if (ctx) {
        const mid = size / 2;
        const r = mid;
        ctx.fillStyle = "#e39b00";
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = "#ffd400";
        ctx.beginPath();
        ctx.arc(mid, mid, r * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 246, 196, 0.9)";
        ctx.lineWidth = r * 0.07;
        ctx.beginPath();
        ctx.arc(mid, mid, r * 0.9, Math.PI * 0.95, Math.PI * 1.55);
        ctx.stroke();
        ctx.fillStyle = "#e39b00";
        star(ctx, mid, mid + r * 0.03, r * 0.5, r * 0.21);
        ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

/** The coin: a short disc, both faces stamped, a lit gold rim. */
export function coinModel(): { geometry: THREE.BufferGeometry; material: THREE.Material[] } {
    const geometry = new THREE.CylinderGeometry(0.5, 0.5, COIN_DEPTH, COIN_SEGMENTS, 1);
    // Upright like a wheel: the faces look along ±Z.
    geometry.rotateX(Math.PI / 2);
    const face = new THREE.MeshBasicMaterial({ map: coinFace() });
    // CylinderGeometry's groups: 0 the side, 1 and 2 the two caps.
    return { geometry, material: [new THREE.MeshLambertMaterial({ color: COIN_RIM }), face, face] };
}

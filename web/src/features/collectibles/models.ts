import * as THREE from "three";
import { SKULL_PATH, SKULL_VIEWBOX } from "./skull-path";

/**
 * The collectibles' 3D models: the flat 2D pictures given thickness.
 *
 * Each face is drawn unlit (`MeshBasicMaterial`) so it keeps the icon's exact
 * colours, and each rim is lit (`MeshLambertMaterial`) so the thickness reads
 * as the model turns. Both models are one unit across, centred on the origin,
 * facing ±Z; the renderer scales, spins and places them.
 */

/** Thickness, as a fraction of the width. */
const SKULL_DEPTH = 0.2;
/** Rounded edge round each face. */
const SKULL_BEVEL = 0.025;
const COIN_DEPTH = 0.16;
const COIN_SEGMENTS = 20;

const BONE_RIM = 0xd9d6e2;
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

/** The skull outline with its eyes and nose as holes. */
function skullShape(): THREE.Shape {
    const [outline, ...holes] = SKULL_PATH.split("M")
        .map(s => s.trim())
        .filter(Boolean);
    const shape = new THREE.Shape(points(outline));
    for (const hole of holes) shape.holes.push(new THREE.Path(points(hole)));
    return shape;
}

/** The skull, extruded: white faces with the holes through, a pale rim. */
export function skullModel(): { geometry: THREE.BufferGeometry; material: THREE.Material[] } {
    const geometry = new THREE.ExtrudeGeometry(skullShape(), {
        depth: SKULL_DEPTH - 2 * SKULL_BEVEL,
        bevelEnabled: true,
        bevelThickness: SKULL_BEVEL,
        bevelSize: SKULL_BEVEL,
        bevelSegments: 2,
        curveSegments: 1
    });
    geometry.center();
    // ExtrudeGeometry's groups: 0 is the two faces, 1 the sides and bevels.
    return {
        geometry,
        material: [new THREE.MeshBasicMaterial({ color: 0xffffff }), new THREE.MeshLambertMaterial({ color: BONE_RIM })]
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

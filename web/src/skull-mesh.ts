import * as THREE from "three";

/**
 * A low-poly skull, one geometry with the colour in its vertices, so every
 * skull on the field is one instanced draw call with one Lambert material.
 *
 * Local frame: +Y up, +Z out of the face, about 0.55 wide before scaling.
 * Built from primitives rather than loaded, so there is no asset to fetch and
 * nothing to decode on a budget phone.
 */

const BONE = 0xf4ecd6;
const TEETH = 0xfffaf0;
const HOLE = 0x1c1622;
/**
 * Bone is lit past white on purpose. Under the scene's lights a Lambert white
 * comes out mid-grey, which reads as a stone, not a skull. Scaling only the
 * bone's vertex colour brightens it without lifting the dark holes, which an
 * emissive term would.
 */
const BONE_BOOST = 1.45;

/** Parts to merge: a primitive, its colour and where it goes. */
function part(
    geo: THREE.BufferGeometry,
    color: number,
    boost: number,
    pos: [number, number, number],
    scale: [number, number, number] = [1, 1, 1],
    rot: [number, number, number] = [0, 0, 0]
): THREE.BufferGeometry {
    const m = new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
        new THREE.Vector3(...scale)
    );
    geo.applyMatrix4(m);
    geo.deleteAttribute("uv");
    // Linear, which is what a vertex colour attribute holds.
    const c = new THREE.Color(color).multiplyScalar(boost);
    const n = geo.getAttribute("position").count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo.index ? geo.toNonIndexed() : geo;
}

/** Concatenate non-indexed geometries with position, normal and colour. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const names = ["position", "normal", "color"] as const;
    let count = 0;
    for (const p of parts) count += p.getAttribute("position").count;
    const out = new THREE.BufferGeometry();
    for (const name of names) {
        const data = new Float32Array(count * 3);
        let o = 0;
        for (const p of parts) {
            const src = p.getAttribute(name).array as Float32Array;
            data.set(src, o);
            o += src.length;
        }
        out.setAttribute(name, new THREE.BufferAttribute(data, 3));
    }
    for (const p of parts) p.dispose();
    return out;
}

export function buildSkullGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [
        // Cranium, a little longer front to back than wide.
        part(new THREE.SphereGeometry(0.3, 16, 12), BONE, BONE_BOOST, [0, 0.08, -0.02], [0.92, 0.9, 1.05]),
        // Cheekbones and upper jaw, under the front of the cranium.
        part(new THREE.SphereGeometry(0.22, 14, 10), BONE, BONE_BOOST, [0, -0.08, 0.14], [1.1, 0.8, 0.8]),
        // Lower jaw.
        part(new THREE.SphereGeometry(0.17, 12, 8), BONE, BONE_BOOST, [0, -0.215, 0.15], [0.95, 0.45, 0.95]),
        // Eye sockets: big dark ovals breaking the surface of the face, the
        // part that has to read at the game's zoom.
        part(new THREE.SphereGeometry(0.1, 12, 8), HOLE, 1, [-0.11, 0.03, 0.245], [1, 0.95, 0.6]),
        part(new THREE.SphereGeometry(0.1, 12, 8), HOLE, 1, [0.11, 0.03, 0.245], [1, 0.95, 0.6]),
        // Nose: an upside-down triangle, apex up.
        part(new THREE.ConeGeometry(0.055, 0.03, 3), HOLE, 1, [0, -0.085, 0.305], [1, 1, 1], [Math.PI / 2, 0, 0]),
        // Dark behind the teeth, showing through the gaps between them.
        part(new THREE.BoxGeometry(0.26, 0.06, 0.05), HOLE, 1, [0, -0.175, 0.278])
    ];
    // Teeth along a shallow arc over that line.
    for (let i = -2; i <= 2; i++) {
        const a = i * 0.28;
        parts.push(
            part(
                new THREE.BoxGeometry(0.04, 0.06, 0.03),
                TEETH,
                BONE_BOOST,
                [Math.sin(a) * 0.2, -0.175, 0.1 + Math.cos(a) * 0.2],
                [1, 1, 1],
                [0, a, 0]
            )
        );
    }
    return merge(parts);
}

import * as THREE from "three";
import { BASE_FOLLOW_OFFSET } from "./camera";

/**
 * The sphere the whole game sits inside, drawn as a wireframe of meridians
 * and parallels so its shape and size read clearly through the see-through
 * field.
 */

const MERIDIANS = 24;
const PARALLELS = 12;
/** Points per full circle; enough that the lines read as round. */
const CIRCLE_STEPS = 96;
const LINE_COLOR = 0x6f7ad8;
/** Faint: the star map is the sky; the lines only hint at the sphere's shape. */
const LINE_OPACITY = 0.15;
/** Clearance between the farthest camera position and the sphere wall. */
const MARGIN = 1.25;

/**
 * A radius that holds the whole field and the camera wherever it follows: a
 * player in the field's far corner puts the camera at the corner plus the
 * follow offset, and that point must still be inside, with room to spare.
 */
export function skyRadius(worldHalf: number): number {
    const o = BASE_FOLLOW_OFFSET;
    const farthest = Math.hypot(worldHalf + Math.abs(o.x), o.y, worldHalf + Math.abs(o.z));
    return farthest * MARGIN;
}

/**
 * The star map on the sphere's inner face: one equirectangular image (2:1,
 * x round the sphere, y pole to pole) from `web/public/textures/`. Relative
 * to the page, like Vite's `base: "./"`, so it works under the site's sub-path.
 */
const STAR_TEXTURE_URL = "./textures/stars.jpg";
/**
 * Multiplies the star map. The Solar System Scope map is photographically
 * dark and is seen through the tinted field, so it is lifted to read.
 */
const STAR_BRIGHTNESS = 1.8;

/**
 * A sphere of `radius` round the origin with the star map inside it. Hidden
 * until the image arrives, and stays hidden if it cannot be loaded.
 */
export function createStarSphere(radius: number, renderer: THREE.WebGLRenderer): THREE.Mesh {
    const material = new THREE.MeshBasicMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        color: new THREE.Color(STAR_BRIGHTNESS, STAR_BRIGHTNESS, STAR_BRIGHTNESS)
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), material);
    // Drawn first, behind everything, whatever the depth says.
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    mesh.visible = false;

    new THREE.TextureLoader().load(
        STAR_TEXTURE_URL,
        texture => {
            texture.colorSpace = THREE.SRGBColorSpace;
            // Sharp when seen at a glancing angle near the horizon.
            texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
            material.map = texture;
            material.needsUpdate = true;
            mesh.visible = true;
        },
        undefined,
        () => console.warn(`[sky] star texture not found at ${STAR_TEXTURE_URL}`)
    );
    return mesh;
}

/** A wireframe sphere of `radius` round the origin. */
export function createSky(radius: number): THREE.LineSegments {
    const pts: number[] = [];
    const push = (theta: number, phi: number) => {
        // phi from the +y pole, theta round the y axis.
        pts.push(
            radius * Math.sin(phi) * Math.cos(theta),
            radius * Math.cos(phi),
            radius * Math.sin(phi) * Math.sin(theta)
        );
    };

    // Meridians: pole to pole.
    for (let m = 0; m < MERIDIANS; m++) {
        const theta = (m / MERIDIANS) * Math.PI * 2;
        for (let s = 0; s < CIRCLE_STEPS / 2; s++) {
            push(theta, (s / (CIRCLE_STEPS / 2)) * Math.PI);
            push(theta, ((s + 1) / (CIRCLE_STEPS / 2)) * Math.PI);
        }
    }
    // Parallels: circles of latitude, poles excluded.
    for (let p = 1; p < PARALLELS; p++) {
        const phi = (p / PARALLELS) * Math.PI;
        for (let s = 0; s < CIRCLE_STEPS; s++) {
            push((s / CIRCLE_STEPS) * Math.PI * 2, phi);
            push(((s + 1) / CIRCLE_STEPS) * Math.PI * 2, phi);
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({
            color: LINE_COLOR,
            transparent: true,
            opacity: LINE_OPACITY,
            depthWrite: false
        })
    );
    lines.frustumCulled = false;
    return lines;
}

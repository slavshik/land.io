import * as THREE from "three";
import { signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { getCamera } from "../../core/scene/camera";
import { P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { minimapZones } from "./minimap-data";
import { hex } from "../../shared/lib/hex-color";
import styles from "./minimap.module.css";

/**
 * A plan of the field on a cream card: every zone in its owner's colour with
 * an ink outline, every trail out as a dashed line in its owner's colour, the
 * ground the camera sees as a dashed cream frame, and a flickering yellow dot
 * for the human. Canvas 2D, redrawn on its own slow clock rather than every
 * frame; the flicker is CSS.
 *
 * Orientation matches the main camera, which looks along +z from -z: screen
 * up is +y in game space and screen right is -x.
 */

export const minimapVisible = signal(true);

const REDRAW_MS = 100;
const INK = "#111018";

let canvas: HTMLCanvasElement | null = null;
/** The canvas's CSS size, kept by a ResizeObserver: reading `clientWidth`
 *  in the render loop, right after the name tags move, forces a layout. */
let cw = 0;
let ch = 0;
let youDot: HTMLDivElement | null = null;
let worldHalf = 1;
let fieldOutline: ArrayLike<number> = [];
let lastDraw = -Infinity;

const raycaster = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();
const hit = new THREE.Vector3();
const CORNERS: readonly [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

/** Map game space onto the panel using the engine's actual wall outline. */
export function setMinimapWorld(half: number, field: ArrayLike<number>) {
    worldHalf = half;
    fieldOutline = field;
}

/** Game-space point to 0..1 across the panel. */
function u(x: number): number {
    return (worldHalf - x) / (2 * worldHalf);
}
function v(y: number): number {
    return (worldHalf - y) / (2 * worldHalf);
}

/** Redraw if due. Call from the render loop. `trailOf(i)` is player `i`'s
 *  trail as drawn (game-space `x, y` pairs, ending where it stands), if out. */
export function updateMinimap(
    headers: Float32Array,
    pCount: number,
    trailOf: (index: number) => Float32Array | undefined
) {
    if (!canvas || !minimapVisible.value) return;
    const now = performance.now();
    if (now - lastDraw < REDRAW_MS) return;
    lastDraw = now;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cw === 0 || ch === 0) return;
    const pw = Math.round(cw * dpr);
    const ph = Math.round(ch * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const boundary = new Path2D();
    for (let i = 0; i < fieldOutline.length; i += 2) {
        const x = u(fieldOutline[i]) * cw;
        const y = v(fieldOutline[i + 1]) * ch;
        if (i === 0) boundary.moveTo(x, y);
        else boundary.lineTo(x, y);
    }
    boundary.closePath();
    ctx.fillStyle = "#30304a";
    ctx.fill(boundary);
    ctx.save();
    ctx.clip(boundary);

    // Territories.
    ctx.lineJoin = "round";
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK;
    for (const { poly, color } of minimapZones.values()) {
        if (poly.length < 6) continue;
        ctx.beginPath();
        ctx.moveTo(u(poly[0]) * cw, v(poly[1]) * ch);
        for (let i = 2; i < poly.length; i += 2) ctx.lineTo(u(poly[i]) * cw, v(poly[i + 1]) * ch);
        ctx.closePath();
        ctx.fillStyle = hex(color);
        ctx.fill();
        ctx.stroke();
    }

    // Trails out: thin dashes in their owner's colour, over the zones.
    ctx.lineWidth = 1.4;
    ctx.lineCap = "round";
    ctx.setLineDash([3, 2]);
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        if (headers[h + P.alive] <= 0) continue;
        const trail = trailOf(i);
        if (!trail || trail.length < 4) continue;
        ctx.beginPath();
        ctx.moveTo(u(trail[0]) * cw, v(trail[1]) * ch);
        for (let k = 2; k < trail.length; k += 2) ctx.lineTo(u(trail[k]) * cw, v(trail[k + 1]) * ch);
        ctx.strokeStyle = hex(headers[h + P.color]);
        ctx.stroke();
    }
    ctx.setLineDash([]);

    // What the camera sees: its screen corners cast onto the ground.
    const cam = getCamera();
    if (cam) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        let n = 0;
        for (const [cx, cy] of CORNERS) {
            raycaster.setFromCamera(ndc.set(cx, cy), cam);
            if (!raycaster.ray.intersectPlane(ground, hit)) continue;
            // World z is game y.
            const px = u(hit.x) * cw;
            const py = v(hit.z) * ch;
            x0 = Math.min(x0, px); x1 = Math.max(x1, px);
            y0 = Math.min(y0, py); y1 = Math.max(y1, py);
            n++;
        }
        if (n === 4) {
            // A soft lit window with a solid rim, so it never reads as one of
            // the dashed trails.
            ctx.beginPath();
            ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 3);
            ctx.fillStyle = "rgba(255, 244, 220, 0.12)";
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = "rgba(25, 195, 240, 0.85)";
            ctx.stroke();
        }
    }

    ctx.restore();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#fff4dc";
    ctx.stroke(boundary);

    // The human, while it is on the field.
    if (youDot) {
        if (headers.length > P.alive && headers[P.alive] > 0) {
            youDot.style.left = `${u(headers[P.x]) * 100}%`;
            youDot.style.top = `${v(headers[P.y]) * 100}%`;
            youDot.style.display = "";
        } else {
            youDot.style.display = "none";
        }
    }
}

export function Minimap() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dotRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        canvas = canvasRef.current;
        youDot = dotRef.current;
        lastDraw = -Infinity;
        cw = ch = 0;
        const observer = new ResizeObserver(([entry]) => {
            cw = entry.contentRect.width;
            ch = entry.contentRect.height;
            lastDraw = -Infinity;
        });
        if (canvas) observer.observe(canvas);
        return () => {
            observer.disconnect();
            canvas = null;
            youDot = null;
        };
    }, [minimapVisible.value]);
    if (!minimapVisible.value) return null;
    return (
        <div className={styles.minimap} data-testid="minimap">
            <span className={styles.tab}>MAP</span>
            <div className={styles.field}>
                <canvas ref={canvasRef} className={styles.canvas} />
                <div ref={dotRef} className={styles.you} style="display: none" />
            </div>
        </div>
    );
}

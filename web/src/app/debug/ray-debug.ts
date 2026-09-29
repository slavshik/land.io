import * as THREE from "three";
import { defineQuery } from "bitecs";
import { Position, Steering, PlayerData } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";
import { CUBE_SIZE } from "../../features/players";

const RAY_Y = 0.4;
const RAY_FORWARD_LENGTH = 5 * CUBE_SIZE;
const RAY_SIDE_LENGTH = 6 * CUBE_SIZE;
const RAY_FORWARD_COLOR = 0xff4444;
const RAY_LEFT_COLOR = 0x44ff44;
const RAY_RIGHT_COLOR = 0x4444ff;

const playerQuery = defineQuery([Position, Steering, PlayerData]);

let rayGroup: THREE.Group | null = null;
let visible = false;
const rayLines = new Map<number, [THREE.Line, THREE.Line, THREE.Line]>();

function makeLine(color: number, group: THREE.Group): THREE.Line {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(6);
    const attr = new THREE.BufferAttribute(pos, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", attr);
    const mat = new THREE.LineBasicMaterial({ color, depthTest: false });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.renderOrder = 999;
    group.add(line);
    return line;
}

function setRayLine(line: THREE.Line, ox: number, oy: number, ex: number, ey: number) {
    const arr = (line.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
    arr[0] = ox; arr[1] = RAY_Y; arr[2] = oy;
    arr[3] = ex; arr[4] = RAY_Y; arr[5] = ey;
    (line.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
}

export function initRayDebug(scene: THREE.Scene) {
    rayGroup = new THREE.Group();
    rayGroup.visible = false;
    scene.add(rayGroup);
}

export function setRaysVisible(v: boolean) {
    visible = v;
    if (rayGroup) rayGroup.visible = v;
}

export function isRaysVisible(): boolean {
    return visible;
}

/**
 * Ray debug system: draw forward/left/right rays per bot, including autoplay.
 * Guarded by visibility flag — no-op when hidden.
 */
export function rayDebugSystem(world: GameWorld, autoplay = false) {
    if (!rayGroup || !visible) return;

    const entities = playerQuery(world.ecs);

    for (const eid of entities) {
        const id = PlayerData.id[eid];
        if (id === 1 && !autoplay) continue;

        let lines = rayLines.get(eid);
        if (!lines) {
            lines = [
                makeLine(RAY_FORWARD_COLOR, rayGroup),
                makeLine(RAY_LEFT_COLOR, rayGroup),
                makeLine(RAY_RIGHT_COLOR, rayGroup)
            ];
            rayLines.set(eid, lines);
        }

        const alive = PlayerData.alive[eid] > 0;
        if (!alive) {
            for (const l of lines) l.visible = false;
            continue;
        }

        const x = Position.x[eid];
        const y = Position.y[eid];
        const angle = Steering.angle[eid];

        // Forward ray
        const fwdLen = RAY_FORWARD_LENGTH;
        setRayLine(lines[0], x, y, x + Math.cos(angle) * fwdLen, y + Math.sin(angle) * fwdLen);

        // Left ray
        const sideLen = RAY_SIDE_LENGTH;
        const leftAngle = angle + Math.PI / 2;
        setRayLine(lines[1], x, y, x + Math.cos(leftAngle) * sideLen, y + Math.sin(leftAngle) * sideLen);

        // Right ray
        const rightAngle = angle - Math.PI / 2;
        setRayLine(lines[2], x, y, x + Math.cos(rightAngle) * sideLen, y + Math.sin(rightAngle) * sideLen);

        for (const l of lines) l.visible = true;
    }
}

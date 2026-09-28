import * as THREE from "three";
import { getCameraTargetPosition } from "../core/ecs/camera-target";
import { loadSnapshot, type GameSnapshot } from "../core/ecs/snapshot-loader";
import { GameWorld } from "../core/ecs/world";
import { FollowCamera } from "../core/scene/camera";
import { Renderer } from "../core/scene/renderer";
import type { GameParams } from "../shared/config/url-params";
import { cubeRenderSystem } from "../features/players";
import { setTrailWeaveEnabled, trailRenderSystem } from "../features/trails";
import { zoneRenderSystem } from "../features/zones";

/**
 * Snapshot mode (`?snapshot`): no worker and no simulation. A saved game
 * state is loaded through `window.__loadSnapshot` and drawn once; the render
 * tests drive this, as the one deterministic way to put pixels on screen.
 */
export async function startSnapshotMode(
    canvas: HTMLCanvasElement,
    gameParams: GameParams
) {
    setTrailWeaveEnabled(!!gameParams.weave);
    const world = new GameWorld();

    let gridSize = gameParams.gridSize ?? 100;
    let cellSize = gameParams.cellSize ?? 2.0;
    let renderer: Renderer | null = null;
    let followCam: FollowCamera | null = null;

    function renderOnce() {
        if (!renderer || !followCam) return;
        const scene = renderer.scene;

        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);

        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }
        renderer.render(followCam.camera);
    }

    (window as any).__loadSnapshot = async (snapshot: GameSnapshot) => {
        gridSize = snapshot.grid.size;
        cellSize = snapshot.grid.cell_size;

        if (!renderer) {
            renderer = new Renderer(
                canvas,
                gridSize,
                cellSize,
                gameParams.preserveBuffer,
                !!gameParams.cells,
                snapshot.field?.points.flat()
            );
            followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);
        }

        loadSnapshot(world, snapshot);

        const gridData = new Uint8Array(snapshot.grid.cells);
        renderer.updateZoneGrid(gridData);

        await renderer.fieldTextureReady;
        renderOnce();
    };

    // Snapshot mode is the deterministic surface the render tests drive, so let
    // them read what was actually loaded rather than infer it from pixels.
    (window as any).__world = world;
    (window as any).__snapshotReady = true;
}

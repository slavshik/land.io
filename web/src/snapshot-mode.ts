/**
 * Snapshot mode — renders a game state from a JSON snapshot.
 * Used for debugging and visual testing (no worker, no game loop).
 */

import * as THREE from "three";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import {
    GameWorld,
    cubeRenderSystem,
    trailRenderSystem,
    zoneRenderSystem,
    getCameraTargetPosition,
    loadSnapshot,
    setTrailWeaveEnabled,
} from "./ecs";
import type { GameSnapshot } from "./ecs";
import type { GameParams } from "./url-params";

export async function startSnapshotMode(canvas: HTMLCanvasElement, gameParams: GameParams) {
    setTrailWeaveEnabled(!!gameParams.weave);
    const world = new GameWorld();

    let gridSize = gameParams.gridSize ?? 30;
    let cellSize = gameParams.cellSize ?? 5.0;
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

    (window as any).__loadSnapshot = (snapshot: GameSnapshot) => {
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
            renderer.setMinimapVisible(true);
        }

        loadSnapshot(world, snapshot);

        const gridData = new Uint8Array(snapshot.grid.cells);
        renderer.updateZoneGrid(gridData);

        renderOnce();
    };

    // Snapshot mode is the deterministic surface the render tests drive, so let
    // them read what was actually loaded rather than infer it from pixels.
    (window as any).__world = world;
    (window as any).__snapshotReady = true;
}

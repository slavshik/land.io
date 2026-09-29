import * as THREE from "three";
import { defineQuery, IWorld } from "bitecs";
import { Position, Steering, PlayerData } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";

export const CUBE_SIZE = 1.0;
const CUBE_Y = 0.5;

const playerQuery = defineQuery([Position, Steering, PlayerData]);

/**
 * Creates cube meshes on first encounter, updates position/rotation/visibility.
 */
export function cubeRenderSystem(world: GameWorld, scene: THREE.Scene) {
    const entities = playerQuery(world.ecs);

    for (const eid of entities) {
        let cube = world.cubes.get(eid);

        // Lazy init
        if (!cube) {
            const color = PlayerData.color[eid];
            const geo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
            const mat = new THREE.MeshLambertMaterial({ color });
            cube = new THREE.Mesh(geo, mat);
            cube.position.y = CUBE_Y;
            scene.add(cube);
            world.cubes.set(eid, cube);
        }

        // Update color if changed
        const color = PlayerData.color[eid];
        const mat = cube.material as THREE.MeshLambertMaterial;
        if (mat.color.getHex() !== color) {
            mat.color.set(color);
        }

        // Update transform
        const alive = PlayerData.alive[eid] > 0;
        const angle = Steering.angle[eid];
        cube.position.x = Position.x[eid];
        cube.position.z = Position.y[eid];
        cube.visible = alive;
        cube.rotation.y = Math.atan2(-Math.cos(angle), -Math.sin(angle));
    }
}

/**
 * Dispose cube mesh for an entity.
 */
export function disposeCube(world: GameWorld, eid: number, scene: THREE.Scene) {
    const cube = world.cubes.get(eid);
    if (!cube) return;
    scene.remove(cube);
    cube.geometry.dispose();
    (cube.material as THREE.Material).dispose();
    world.cubes.delete(eid);
}

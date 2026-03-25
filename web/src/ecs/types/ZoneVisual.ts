import type * as THREE from "three";

export interface ZoneVisual {
    mesh: THREE.Mesh;
    positions: THREE.BufferAttribute;
    normals: THREE.BufferAttribute;
    index: THREE.BufferAttribute;
}
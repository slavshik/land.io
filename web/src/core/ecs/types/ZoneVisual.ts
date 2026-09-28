import type * as THREE from "three";

export interface ZoneVisual {
    mesh: THREE.Mesh;
    positions: THREE.BufferAttribute;
    normals: THREE.BufferAttribute;
    index: THREE.BufferAttribute;
    /**
     * Contour points the buffers were sized for. `updateZoneGeometry` writes
     * straight into the typed arrays without bounds checks — and an
     * out-of-range write on a typed array is silently dropped, so overrunning
     * this produces a mangled polygon rather than an error.
     */
    maxPoints: number;
}

import type * as THREE from "three";

export interface TrailVisual {
    trailMesh: THREE.Mesh;
    weaveMesh: THREE.Mesh;
    trailPositions: THREE.BufferAttribute;
    trailIndex: THREE.BufferAttribute;
    grooveMesh: THREE.Mesh;
    groovePositions: THREE.BufferAttribute;
    grooveEdge: THREE.BufferAttribute;
    grooveIndex: THREE.BufferAttribute;
    taperScratch: Float32Array;
    trailDataTex: THREE.DataTexture;
    rawTrailData: Float32Array | null;
    rawTrailCount: number;
}

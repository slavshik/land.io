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
    /** Arc length at each trail point, while its owner is dying. */
    arcScratch: Float32Array;
    /** One run of the trail (x, y pairs), cut out before it is shaped. */
    runScratch: Float32Array;
    /** The groove buffer with what the erasure has eaten blanked out. */
    grooveScratch: Float32Array;
    /** Its owner was dying on the last frame drawn: its trail was being
     *  erased from the cut, so a death has nothing left to fade. */
    erasing: boolean;
    /** What the ribbon was last built from. Between ticks it is built from
     *  the same again, which is skipped; `builtCount` -1 forces a rebuild. */
    builtData: Float32Array | null;
    builtGroove: Float32Array | null;
    builtCount: number;
    builtCut: number;
    builtErase: number;
    trailDataTex: THREE.DataTexture;
    rawTrailData: Float32Array | null;
    rawTrailCount: number;
}

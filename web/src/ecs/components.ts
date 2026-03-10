import { defineComponent, Types } from "bitecs";

/** 2D position (mirrored from WASM Transform) */
export const Position = defineComponent({
    x: Types.f32,
    y: Types.f32
});

/** Facing angle */
export const Rotation = defineComponent({
    angle: Types.f32
});

/** Player identity and state */
export const PlayerData = defineComponent({
    id: Types.ui8,
    alive: Types.ui8,
    color: Types.ui32,
    /** 0.0 = normal, 0→1 = fading out (dying grace period) */
    dyingProgress: Types.f32
});

/** Trail render state */
export const TrailState = defineComponent({
    pointCount: Types.ui16
});

/** Zone render state */
export const ZoneState = defineComponent({
    dirty: Types.ui8,
    pointCount: Types.ui16
});

/** Marker: camera follows this entity */
export const CameraTarget = defineComponent();

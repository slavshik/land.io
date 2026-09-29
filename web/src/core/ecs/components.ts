import { defineComponent, Types } from "bitecs";

/** 2D position (mirrored from WASM Transform) */
export const Position = defineComponent({
    x: Types.f32,
    y: Types.f32
});

/** Steering: facing angle (mirrored from WASM Steering) */
export const Steering = defineComponent({
    angle: Types.f32
});

/** Player identity and state */
export const PlayerData = defineComponent({
    id: Types.ui8,
    alive: Types.ui8,
    color: Types.ui32,
    /** 0 = normal; 0→1 over the dying grace period */
    dyingProgress: Types.f32,
    /** Where the cut that started the grace period landed, as an arc length
     *  along the drawn trail; -1 when not dying. */
    cutAt: Types.f32
});

/** Trail render state */
export const Trail = defineComponent({
    pointCount: Types.ui16
});

/** Zone render state */
export const Zone = defineComponent({
    dirty: Types.ui8,
    pointCount: Types.ui16
});

/** Marker: camera follows this entity */
export const CameraTarget = defineComponent();

import { OffscreenRenderer } from "../../core/offscreen";
import { PREVIEW_JOBS, type TurntableParams } from "./preview-job";

/** Frames per loop of a look's turntable; the slider plays them at 18 fps. */
export const TURNTABLE_FRAMES = 36;
/** Frame side cap, device pixels: 36 frames of 256² are ~9 MB a look. */
export const TURNTABLE_MAX_PX = 256;

const renderer = new OffscreenRenderer(
    () => new Worker(new URL("./preview-worker.ts", import.meta.url), { type: "module" }),
    // Static, not `import()`: the job is tiny next to three.js, already here,
    // and a dynamic import makes the top-level-await plugin leave this chunk
    // unminified.
    () => Promise.resolve(PREVIEW_JOBS),
    // The look shown and its neighbours either side.
    3
);

/** A look's turntable frames, drawn off the page's thread and cached. */
export function turntable(colour: number, size: number): Promise<ImageBitmap[]> {
    const params: TurntableParams = { colour, size, frames: TURNTABLE_FRAMES };
    return renderer.run("turntable", params);
}

/** Free the cached frames; the start screen is gone. */
export function releasePreviews() {
    renderer.clear();
}

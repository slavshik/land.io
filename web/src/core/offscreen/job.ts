import { WebGLRenderer } from "three";

/** Where a job draws: one renderer on a canvas no page shows. */
export interface JobContext {
    renderer: WebGLRenderer;
    /** Resize the drawing buffer, in device pixels. */
    setSize(width: number, height: number): void;
    /** What was just drawn, as a bitmap the page can paint. */
    capture(): Promise<ImageBitmap>;
}

/**
 * A heavy drawing done off the page's canvas: data in, bitmaps out. A job
 * touches no DOM and no game state, so it runs in the render worker, or on
 * the main thread where a worker can't get WebGL; it can't tell which.
 */
export type Job<P> = (ctx: JobContext, params: P) => Promise<ImageBitmap[]>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a table of jobs with their own params
export type JobTable = Record<string, Job<any>>;

/** A renderer on an `OffscreenCanvas` (worker or page), or on a detached
 *  `<canvas>` on the page where there is none. Throws without WebGL. */
export function createJobContext(): JobContext {
    const canvas: OffscreenCanvas | HTMLCanvasElement =
        typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    return {
        renderer,
        setSize(width, height) {
            if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
        },
        capture() {
            return "transferToImageBitmap" in canvas
                ? Promise.resolve(canvas.transferToImageBitmap())
                : createImageBitmap(canvas);
        }
    };
}

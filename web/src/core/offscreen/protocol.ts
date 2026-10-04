/** Page → render worker. */
export interface JobRequest {
    id: number;
    job: string;
    params: unknown;
}

/** Render worker → page: a job's frames or its error, or that this worker
 *  can't draw at all (no WebGL on an `OffscreenCanvas`). */
export type JobReply =
    | { id: number; frames: ImageBitmap[] }
    | { id: number; error: string }
    | { unsupported: true; reason: string };

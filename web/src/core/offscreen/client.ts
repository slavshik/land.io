import { createJobContext, type JobContext, type JobTable } from "./job";
import type { JobReply, JobRequest } from "./protocol";

interface Pending {
    resolve: (frames: ImageBitmap[]) => void;
    reject: (error: Error) => void;
    job: string;
    params: unknown;
}

/**
 * Runs heavy drawings off the page's canvas. Jobs go to a render worker that
 * draws on an `OffscreenCanvas`; if that worker can't get WebGL (older
 * Safari) or fails to start, the same jobs run on the page's thread instead,
 * loaded only then. Results are cached by key, the oldest dropped (and their
 * bitmaps closed) beyond `keep`.
 */
export class OffscreenRenderer {
    private worker: Worker | null = null;
    private local: Promise<{ ctx: JobContext; jobs: JobTable }> | null = null;
    private readonly pending = new Map<number, Pending>();
    private nextId = 1;
    private readonly cache = new Map<string, Promise<ImageBitmap[]>>();

    constructor(
        private readonly startWorker: () => Worker,
        private readonly loadJobs: () => Promise<JobTable>,
        private readonly keep = 4
    ) {}

    /** The frames of `job` for `params`, drawn once per `key`. */
    run<P>(job: string, params: P, key = `${job}:${JSON.stringify(params)}`): Promise<ImageBitmap[]> {
        const hit = this.cache.get(key);
        if (hit) {
            // Most recent last.
            this.cache.delete(key);
            this.cache.set(key, hit);
            return hit;
        }
        const frames = this.draw(job, params);
        // A failed drawing isn't kept, so a later call tries again.
        frames.catch(() => this.cache.delete(key));
        this.cache.set(key, frames);
        while (this.cache.size > this.keep) {
            const [oldest, dropped] = this.cache.entries().next().value!;
            this.cache.delete(oldest);
            void dropped.then(fs => fs.forEach(f => f.close()), () => {});
        }
        return frames;
    }

    /** Drop every cached drawing and close its bitmaps, e.g. when the screen
     *  showing them goes. */
    clear() {
        for (const frames of this.cache.values()) void frames.then(fs => fs.forEach(f => f.close()), () => {});
        this.cache.clear();
    }

    /** Whether jobs run on the page's own thread. */
    get onPage(): boolean {
        return this.local !== null;
    }

    private draw(job: string, params: unknown): Promise<ImageBitmap[]> {
        if (this.local) return this.drawHere(job, params);
        if (!this.worker) {
            try {
                this.worker = this.startWorker();
                this.worker.onmessage = (e: MessageEvent<JobReply>) => this.answer(e.data);
                this.worker.onerror = () => this.fallBack("render worker failed");
            } catch {
                this.fallBack("no render worker");
                return this.drawHere(job, params);
            }
        }
        return new Promise((resolve, reject) => {
            const id = this.nextId++;
            this.pending.set(id, { resolve, reject, job, params });
            this.worker!.postMessage({ id, job, params } satisfies JobRequest);
        });
    }

    private answer(msg: JobReply) {
        if ("unsupported" in msg) return this.fallBack(msg.reason);
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if ("frames" in msg) p.resolve(msg.frames);
        else p.reject(new Error(msg.error));
    }

    /** Stop the worker and send every job still waiting to the page's thread. */
    private fallBack(reason: string) {
        if (this.local) return;
        if (__DEBUG__) console.info(`[offscreen] drawing on the page: ${reason}`);
        this.worker?.terminate();
        this.worker = null;
        this.local = this.loadJobs().then(jobs => ({ ctx: createJobContext(), jobs }));
        const waiting = [...this.pending.values()];
        this.pending.clear();
        for (const p of waiting) this.drawHere(p.job, p.params).then(p.resolve, p.reject);
    }

    private async drawHere(job: string, params: unknown): Promise<ImageBitmap[]> {
        const { ctx, jobs } = await this.local!;
        const run = jobs[job];
        if (!run) throw new Error(`no job "${job}"`);
        // Off the input that asked for it.
        await new Promise(r => setTimeout(r, 0));
        return run(ctx, params);
    }
}

import { createJobContext, type JobContext, type JobTable } from "./job";
import type { JobReply, JobRequest } from "./protocol";

/**
 * The render worker's side: run each request's job and send its frames back,
 * transferred. Jobs run one at a time, on one renderer made on first use; if
 * none can be made, every request is answered `unsupported` and the page
 * falls back to drawing on its own thread.
 */
export function serveJobs(jobs: JobTable) {
    // The worker's own scope; the DOM lib types `self` as a window.
    const scope = self as unknown as {
        postMessage(msg: JobReply, transfer: Transferable[]): void;
        onmessage: ((e: MessageEvent<JobRequest>) => void) | null;
    };
    let ctx: JobContext | null = null;
    let queue = Promise.resolve();
    const reply = (msg: JobReply, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

    scope.onmessage = (e: MessageEvent<JobRequest>) => {
        const { id, job, params } = e.data;
        queue = queue.then(async () => {
            try {
                ctx ??= createJobContext();
            } catch (error) {
                reply({ unsupported: true, reason: String(error) });
                return;
            }
            const run = jobs[job];
            if (!run) return reply({ id, error: `no job "${job}"` });
            try {
                const frames = await run(ctx, params);
                reply({ id, frames }, frames);
            } catch (error) {
                reply({ id, error: String(error) });
            }
        });
    };
}

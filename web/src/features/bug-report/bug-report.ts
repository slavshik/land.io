import * as Sentry from "@sentry/browser";
import { requestSnapshot } from "../../core/engine/worker-bridge";

export interface BugReportDeps {
    canvas: HTMLCanvasElement;
    worker: Worker;
    getDebugInfo: () => Record<string, unknown>;
    /** Force a render so the canvas buffer has current frame content. */
    forceRender: () => void;
}

export interface CapturedReport {
    screenshotDataUrl: string;
    snapshot: string;
    debugInfo: Record<string, unknown>;
}

let deps: BugReportDeps | null = null;

export function initBugReport(d: BugReportDeps) {
    deps = d;
}

/** Capture screenshot + snapshot + debug info without sending. */
export async function captureReport(): Promise<CapturedReport> {
    if (!deps) throw new Error("Bug report not initialized");

    const { canvas, worker, getDebugInfo, forceRender } = deps;

    forceRender();

    // Composite debug info onto screenshot via a temporary 2D canvas
    const debugInfo = getDebugInfo();
    const tmp = document.createElement("canvas");
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const ctx = tmp.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0);

    const lines = [
        `FPS: ${debugInfo.fps}`,
        `Players: ${debugInfo.playerCount}`,
        `Alive: ${debugInfo.alive}`,
    ];
    const fontSize = Math.max(14, Math.round(canvas.height / 40));
    ctx.font = `bold ${fontSize}px monospace`;
    ctx.textBaseline = "top";
    const padding = 8;
    const lineHeight = fontSize + 4;
    const boxH = lines.length * lineHeight + padding * 2;
    const boxW = Math.max(...lines.map(l => ctx.measureText(l).width)) + padding * 2;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, 0, boxW, boxH);
    ctx.fillStyle = "#fff";
    for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], padding, padding + i * lineHeight);
    }

    const screenshotDataUrl = tmp.toDataURL("image/jpeg", 0.7);
    const snapshot = await requestSnapshot(worker);

    return { screenshotDataUrl, snapshot, debugInfo };
}

/** Send a previously captured report to Sentry with user notes. */
export function sendBugReport(report: CapturedReport, notes: string): void {
    const { screenshotDataUrl, snapshot, debugInfo } = report;

    // Convert base64 data URL to Uint8Array
    const base64 = screenshotDataUrl.split(",")[1];
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    Sentry.withScope((scope) => {
        scope.setContext("game", { ...debugInfo, notes });
        scope.addAttachment({
            filename: "screenshot.jpg",
            data: bytes,
            contentType: "image/jpeg",
        });
        scope.addAttachment({
            filename: "snapshot.json",
            data: snapshot,
            contentType: "application/json",
        });
        Sentry.captureMessage("Bug Report", "info");
    });
}

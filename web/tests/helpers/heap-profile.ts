import { Page, CDPSession } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

const REPORT_DIR = path.resolve("test-results");

/**
 * Collect a V8 heap snapshot via CDP and save it to disk.
 * Returns the file path of the saved .heapsnapshot file.
 */
export async function takeHeapSnapshot(page: Page, label: string): Promise<string> {
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    const filePath = path.join(REPORT_DIR, `${label}.heapsnapshot`);

    const client = await page.context().newCDPSession(page);

    // Force GC before snapshot for accurate results
    await client.send("HeapProfiler.collectGarbage");
    await new Promise(r => setTimeout(r, 500));
    await client.send("HeapProfiler.collectGarbage");

    const chunks: string[] = [];
    client.on("HeapProfiler.addHeapSnapshotChunk", (params) => {
        chunks.push(params.chunk);
    });

    await client.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
    await client.detach();

    fs.writeFileSync(filePath, chunks.join(""));
    return filePath;
}

/** Parsed heap snapshot node for analysis */
interface HeapNode {
    type: string;
    name: string;
    selfSize: number;
    retainedSize: number;
}

/**
 * Parse a .heapsnapshot file and return aggregated stats by constructor name.
 */
function parseHeapSnapshot(filePath: string): Map<string, { count: number; selfSize: number }> {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const nodeFields = raw.snapshot.meta.node_fields as string[];
    const nodes = raw.nodes as number[];
    const strings = raw.strings as string[];

    const typeIdx = nodeFields.indexOf("type");
    const nameIdx = nodeFields.indexOf("name");
    const selfSizeIdx = nodeFields.indexOf("self_size");
    const nodeFieldCount = nodeFields.length;

    const nodeTypes = raw.snapshot.meta.node_types[0] as string[];

    const stats = new Map<string, { count: number; selfSize: number }>();

    for (let i = 0; i < nodes.length; i += nodeFieldCount) {
        const type = nodeTypes[nodes[i + typeIdx]];
        const name = strings[nodes[i + nameIdx]];
        const selfSize = nodes[i + selfSizeIdx];

        // Use constructor name for objects, type for others
        const key = type === "object" || type === "closure" ? name : `(${type})`;

        const entry = stats.get(key);
        if (entry) {
            entry.count++;
            entry.selfSize += selfSize;
        } else {
            stats.set(key, { count: 1, selfSize });
        }
    }

    return stats;
}

export interface HeapDiffEntry {
    name: string;
    countBefore: number;
    countAfter: number;
    countDelta: number;
    sizeBefore: number;
    sizeAfter: number;
    sizeDelta: number;
}

/**
 * Diff two heap snapshots and return entries sorted by size growth.
 */
export function diffHeapSnapshots(beforePath: string, afterPath: string): HeapDiffEntry[] {
    const before = parseHeapSnapshot(beforePath);
    const after = parseHeapSnapshot(afterPath);

    const allKeys = new Set([...before.keys(), ...after.keys()]);
    const entries: HeapDiffEntry[] = [];

    for (const name of allKeys) {
        const b = before.get(name) ?? { count: 0, selfSize: 0 };
        const a = after.get(name) ?? { count: 0, selfSize: 0 };
        const sizeDelta = a.selfSize - b.selfSize;
        const countDelta = a.count - b.count;

        if (sizeDelta > 0 || countDelta > 100) {
            entries.push({
                name,
                countBefore: b.count,
                countAfter: a.count,
                countDelta,
                sizeBefore: b.selfSize,
                sizeAfter: a.selfSize,
                sizeDelta
            });
        }
    }

    entries.sort((a, b) => b.sizeDelta - a.sizeDelta);
    return entries;
}

/**
 * Format diff entries as a readable report string.
 */
export function formatHeapReport(entries: HeapDiffEntry[], topN = 30): string {
    const fmt = (bytes: number) => {
        if (Math.abs(bytes) > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
        if (Math.abs(bytes) > 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${bytes} B`;
    };

    const lines = [
        "╔══════════════════════════════════════════════════════════════════╗",
        "║                    HEAP GROWTH REPORT                          ║",
        "╠══════════════════════════════════════════════════════════════════╣",
        ""
    ];

    const totalGrowth = entries.reduce((s, e) => s + e.sizeDelta, 0);
    lines.push(`  Total tracked growth: ${fmt(totalGrowth)}`);
    lines.push(`  Top ${Math.min(topN, entries.length)} growing types:`);
    lines.push("");
    lines.push(
        "  " +
            "Constructor/Type".padEnd(40) +
            "Size Δ".padStart(10) +
            "Count Δ".padStart(10) +
            "  After"
    );
    lines.push("  " + "─".repeat(72));

    for (const e of entries.slice(0, topN)) {
        lines.push(
            "  " +
                e.name.slice(0, 39).padEnd(40) +
                `+${fmt(e.sizeDelta)}`.padStart(10) +
                `+${e.countDelta}`.padStart(10) +
                `  ${fmt(e.sizeAfter)} (${e.countAfter})`
        );
    }

    lines.push("");
    return lines.join("\n");
}

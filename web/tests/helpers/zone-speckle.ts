import type { Page } from "@playwright/test";

export interface SpeckleReport {
    aPixels: number;
    bPixels: number;
    /** Count of 4-neighbour pixel pairs where one is zone A and the other zone B. */
    mixedEdges: number;
    aComponents: number;
    bComponents: number;
    /** Connected components per 1000 classified pixels. Clean geometry is O(0.01). */
    speckleIndex: number;
}

export interface FlipReport {
    /** Pixels classified as a zone in every frame of the sweep. */
    stablyClassified: number;
    /** Of those, how many changed which zone they belong to at least once. */
    flipped: number;
    /** flipped / stablyClassified, as a percentage. */
    flipRatio: number;
    /** Largest single frame-to-frame flip count. */
    worstFrameFlips: number;
}

/**
 * Classify every pixel of the rendered canvas as zone A, zone B, or neither.
 *
 * Player 1 is red-pink (0xe94560, R >> G) and player 2 is teal (0x4ecdc4,
 * G >> R), and both zone top faces sit at the same height with the same normal,
 * so they take identical lighting — the only thing separating them in the frame
 * buffer is base colour. That makes a channel comparison enough to classify a
 * pixel. Earth is redder than green too, but its blue is lowest, where the
 * reds and purples of zone A have blue at least green; and teal is far bluer
 * than red, which earth is not. So the floor falls into neither class.
 */
interface ClassMap {
    w: number;
    h: number;
    cls: number[];
}

async function classify(page: Page): Promise<ClassMap> {
    return page.evaluate(() => {
        const canvas = document.getElementById("game") as HTMLCanvasElement;
        const w = canvas.width;
        const h = canvas.height;
        const scratch = document.createElement("canvas");
        scratch.width = w;
        scratch.height = h;
        const ctx = scratch.getContext("2d")!;
        ctx.drawImage(canvas, 0, 0);
        const px = ctx.getImageData(0, 0, w, h).data;

        // Analysis window: inset from the edges to skip the HUD, and stopping
        // short of the bottom-right corner where the minimap viewport is drawn.
        const x0 = Math.floor(w * 0.1);
        const x1 = Math.floor(w * 0.9);
        const y0 = Math.floor(h * 0.12);
        const y1 = Math.floor(h * 0.72);
        const rw = x1 - x0;
        const rh = y1 - y0;
        const cls: number[] = new Array(rw * rh);
        for (let y = 0; y < rh; y++) {
            for (let x = 0; x < rw; x++) {
                const i = ((y + y0) * w + (x + x0)) * 4;
                const r = px[i];
                const g = px[i + 1];
                const b = px[i + 2];
                cls[y * rw + x] = r - g > 20 && b >= g ? 1 : g - r > 20 && b - r > 20 ? 2 : 0;
            }
        }
        return { w: rw, h: rh, cls };
    });
}

/**
 * Two surfaces at equal depth do not blend; they interleave, and which one wins
 * varies per pixel with interpolation rounding. So the signal is not "both
 * colours are present" but "both colours are present *shredded together*":
 * clean geometry yields a couple of large connected regions and a boundary
 * whose length is O(perimeter), while z-fighting yields thousands of islands
 * and a boundary that is O(area).
 */
export async function analyzeZoneSpeckle(page: Page): Promise<SpeckleReport> {
    const { w: rw, h: rh, cls } = await classify(page);

    let aPixels = 0;
    let bPixels = 0;
    for (const c of cls) {
        if (c === 1) aPixels++;
        else if (c === 2) bPixels++;
    }

    let mixedEdges = 0;
    for (let y = 0; y < rh; y++) {
        for (let x = 0; x < rw; x++) {
            const c = cls[y * rw + x];
            if (c === 0) continue;
            if (x + 1 < rw) {
                const n = cls[y * rw + x + 1];
                if (n !== 0 && n !== c) mixedEdges++;
            }
            if (y + 1 < rh) {
                const n = cls[(y + 1) * rw + x];
                if (n !== 0 && n !== c) mixedEdges++;
            }
        }
    }

    const seen = new Uint8Array(rw * rh);
    const stack: number[] = [];
    let aComponents = 0;
    let bComponents = 0;
    for (let start = 0; start < cls.length; start++) {
        const c = cls[start];
        if (c === 0 || seen[start]) continue;
        if (c === 1) aComponents++;
        else bComponents++;
        stack.push(start);
        seen[start] = 1;
        while (stack.length) {
            const p = stack.pop()!;
            const py = (p / rw) | 0;
            const pxi = p - py * rw;
            if (pxi > 0 && !seen[p - 1] && cls[p - 1] === c) {
                seen[p - 1] = 1;
                stack.push(p - 1);
            }
            if (pxi + 1 < rw && !seen[p + 1] && cls[p + 1] === c) {
                seen[p + 1] = 1;
                stack.push(p + 1);
            }
            if (py > 0 && !seen[p - rw] && cls[p - rw] === c) {
                seen[p - rw] = 1;
                stack.push(p - rw);
            }
            if (py + 1 < rh && !seen[p + rw] && cls[p + rw] === c) {
                seen[p + rw] = 1;
                stack.push(p + rw);
            }
        }
    }

    const classified = aPixels + bPixels;
    return {
        aPixels,
        bPixels,
        mixedEdges,
        aComponents,
        bComponents,
        speckleIndex: classified > 0 ? (1000 * (aComponents + bComponents)) / classified : 0
    };
}

/**
 * How much of the contested surface each side owns, as the camera travels a
 * real distance rather than a fraction of a pixel.
 *
 * `measureDepthFlicker` compares frames pixel by pixel, which only works while
 * the image is essentially still. Some ties do not break per-pixel at all —
 * one side wins the whole overlap, and it is the *winner* that changes as the
 * camera moves. That reads as the entire strip changing colour, and a
 * pixel-wise comparison of two nearly identical frames cannot see it coming.
 *
 * So sample ownership share instead: of the pixels belonging to either side,
 * what fraction is side A? A stable render holds that roughly constant; a
 * render whose winner flips swings it between 0 and 1.
 */
export async function measureOwnershipSwing(
    page: Page,
    snapshot: unknown,
    steps = 16,
    stepWorldUnits = 1.5
): Promise<{ shares: number[]; min: number; max: number; swing: number }> {
    const shares: number[] = [];
    for (let i = 0; i < steps; i++) {
        await page.evaluate(
            ([snap, dx]: [any, number]) => {
                const s = JSON.parse(JSON.stringify(snap));
                for (const p of s.players) {
                    if (p.state.id === 1) {
                        p.transform.x += dx;
                        p.transform.prev_x += dx;
                    }
                }
                return (window as any).__loadSnapshot(s);
            },
            [snapshot, (i - steps / 2) * stepWorldUnits] as [unknown, number]
        );
        const { cls } = await classify(page);
        let a = 0;
        let b = 0;
        for (const c of cls) {
            if (c === 1) a++;
            else if (c === 2) b++;
        }
        shares.push(a + b > 0 ? a / (a + b) : 0);
    }
    const min = Math.min(...shares);
    const max = Math.max(...shares);
    return { shares, min, max, swing: max - min };
}

/**
 * The visible defect is temporal: the camera follows the player every frame, so
 * a depth tie that resolves one way at one camera position and the other way a
 * fraction of a pixel later reads as flicker. A single screenshot cannot show
 * that — it shows one arbitrary winner.
 *
 * So nudge the camera target by a fraction of a pixel per step (the follow cam
 * tracks player 1) and count pixels that change which zone they belong to.
 * Sub-pixel steps keep the image essentially still, so a stable renderer flips
 * almost nothing; an unstable one repaints whole regions.
 */
export async function measureDepthFlicker(
    page: Page,
    snapshot: unknown,
    steps = 8,
    stepWorldUnits = 0.01
): Promise<FlipReport> {
    const maps: ClassMap[] = [];
    for (let i = 0; i < steps; i++) {
        await page.evaluate(
            ([snap, dx]: [any, number]) => {
                const s = JSON.parse(JSON.stringify(snap));
                for (const p of s.players) {
                    if (p.state.id === 1) {
                        p.transform.x += dx;
                        p.transform.prev_x += dx;
                    }
                }
                return (window as any).__loadSnapshot(s);
            },
            [snapshot, i * stepWorldUnits] as [unknown, number]
        );
        maps.push(await classify(page));
    }

    const n = maps[0].cls.length;
    let stablyClassified = 0;
    let flipped = 0;
    const everFlipped = new Uint8Array(n);
    let worstFrameFlips = 0;

    for (let f = 1; f < maps.length; f++) {
        let frameFlips = 0;
        for (let i = 0; i < n; i++) {
            const a = maps[f - 1].cls[i];
            const b = maps[f].cls[i];
            if (a !== 0 && b !== 0 && a !== b) {
                frameFlips++;
                everFlipped[i] = 1;
            }
        }
        worstFrameFlips = Math.max(worstFrameFlips, frameFlips);
    }

    for (let i = 0; i < n; i++) {
        let alwaysClassified = true;
        for (const m of maps) {
            if (m.cls[i] === 0) {
                alwaysClassified = false;
                break;
            }
        }
        if (!alwaysClassified) continue;
        stablyClassified++;
        if (everFlipped[i]) flipped++;
    }

    return {
        stablyClassified,
        flipped,
        flipRatio: stablyClassified > 0 ? (100 * flipped) / stablyClassified : 0,
        worstFrameFlips
    };
}

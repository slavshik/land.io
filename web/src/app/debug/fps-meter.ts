/**
 * Lightweight FPS meter for dev mode.
 * Shows FPS, frame time (ms), and a mini graph.
 * Stripped from prod builds: only imported behind `__DEBUG__`.
 */
export class FpsMeter {
    private el: HTMLDivElement;
    private canvas: HTMLCanvasElement;
    private ctx: CanvasRenderingContext2D;
    private frames: number[] = [];
    private lastTime = performance.now();
    private frameCount = 0;
    private fps = 0;
    private frameTime = 0;

    // Per-frame timing
    private marks: Map<string, number> = new Map();
    private timings: Map<string, number[]> = new Map();

    /**
     * Worker-side simulation cost, sampled per frame.
     *
     * The FPS number cannot show a stall in the simulation: while the worker is
     * late, rAF keeps firing at 60 and the meter keeps reading 60 — it just
     * draws the same positions twice. Tracking the WASM tick separately makes
     * that visible, which is the whole point of showing it here.
     */
    private wasmSum = 0;
    private wasmCount = 0;
    private wasmPeak = 0;
    private wasmBytes = 0;
    /** Per-window peak, for the second graph line. */
    private wasmHistory: number[] = [];
    private wasmAvgShown = 0;
    private wasmPeakShown = 0;

    constructor() {
        this.el = document.createElement('div');
        this.el.style.cssText = `
            position: fixed; top: 8px; left: 8px; z-index: 9999;
            background: rgba(0,0,0,0.75); color: #0f0; font: bold 13px monospace;
            padding: 4px 8px; border-radius: 4px; pointer-events: none;
            display: flex; flex-direction: column; gap: 2px;
        `;

        this.canvas = document.createElement('canvas');
        this.canvas.width = 120;
        this.canvas.height = 30;
        this.canvas.style.cssText = 'display: block;';
        this.ctx = this.canvas.getContext('2d')!;

        this.el.innerHTML = '<span id="fps-text">-- FPS</span>';
        this.el.appendChild(this.canvas);
        document.body.appendChild(this.el);
    }

    tick() {
        const now = performance.now();
        this.frameCount++;

        if (now - this.lastTime >= 500) {
            this.fps = Math.round(this.frameCount / ((now - this.lastTime) / 1000));
            this.frameTime = Math.round((now - this.lastTime) / this.frameCount * 10) / 10;
            this.frameCount = 0;
            this.lastTime = now;

            this.frames.push(this.fps);
            if (this.frames.length > 120) this.frames.shift();

            const text = this.el.querySelector('#fps-text')!;
            const color = this.fps >= 55 ? '#0f0' : this.fps >= 30 ? '#ff0' : '#f00';
            let timingStr = '';
            for (const [name] of this.timings) {
                const avg = this.getAvgTiming(name);
                if (avg > 0.05) timingStr += `<br><span style="color:#888">${name}:</span> ${avg.toFixed(1)}ms`;
            }
            if (this.wasmCount > 0) {
                this.wasmAvgShown = this.wasmSum / this.wasmCount;
                this.wasmPeakShown = this.wasmPeak;
                this.wasmHistory.push(this.wasmPeak);
                if (this.wasmHistory.length > 120) this.wasmHistory.shift();
                this.wasmSum = 0;
                this.wasmCount = 0;
                this.wasmPeak = 0;
            }
            // Against a 16.7ms frame budget: comfortable, tight, over.
            const wasmColor =
                this.wasmPeakShown < 4 ? '#0f0' : this.wasmPeakShown < 10 ? '#ff0' : '#f00';
            const kb = (this.wasmBytes / 1024).toFixed(1);
            const wasmStr =
                `<br><span style="color:#888">wasm:</span> ` +
                `<span style="color:${wasmColor}">${this.wasmAvgShown.toFixed(2)}ms</span>` +
                ` <span style="color:#888">peak</span> ${this.wasmPeakShown.toFixed(1)}ms` +
                ` <span style="color:#888">·</span> ${kb}KB`;

            text.innerHTML = `<span style="color:${color}">${this.fps}</span> FPS <span style="color:#aaa">${this.frameTime}ms</span>${timingStr}${wasmStr}`;

            this.drawGraph();
        }
    }

    private drawGraph() {
        const { ctx, canvas, frames } = this;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const max = Math.max(65, ...frames);
        const w = canvas.width / Math.max(frames.length - 1, 1);

        ctx.beginPath();
        for (let i = 0; i < frames.length; i++) {
            const x = i * w;
            const y = canvas.height - (frames[i] / max) * canvas.height;
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.strokeStyle = '#0f0';
        ctx.lineWidth = 1;
        ctx.stroke();

        // WASM tick peak, on its own scale: full height = the 16.7ms frame
        // budget, so any visible rise means the simulation is eating the frame.
        const { wasmHistory } = this;
        if (wasmHistory.length > 1) {
            const ww = canvas.width / Math.max(wasmHistory.length - 1, 1);
            ctx.beginPath();
            for (let i = 0; i < wasmHistory.length; i++) {
                const x = i * ww;
                const y = canvas.height * (1 - Math.min(wasmHistory[i] / 16.7, 1));
                if (i === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.lineTo(x, y);
                }
            }
            ctx.strokeStyle = '#f90';
            ctx.lineWidth = 1;
            ctx.stroke();
        }

        // 60fps line
        const y60 = canvas.height - (60 / max) * canvas.height;
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(0, y60);
        ctx.lineTo(canvas.width, y60);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    /**
     * Feed one frame's worker cost and payload size.
     *
     * Note on resolution: Safari clamps `performance.now()` to 1ms, so an
     * individual sample there reads 0 or 1 rather than 0.3. The average over
     * the window is still meaningful; a single sample is not.
     */
    sampleWasm(tickMs: number, bytes: number) {
        this.wasmSum += tickMs;
        this.wasmCount++;
        if (tickMs > this.wasmPeak) this.wasmPeak = tickMs;
        this.wasmBytes = bytes;
    }

    /** Start timing a named section */
    mark(name: string) {
        this.marks.set(name, performance.now());
    }

    /** End timing a named section */
    measure(name: string) {
        const start = this.marks.get(name);
        if (start === undefined) return;
        const elapsed = performance.now() - start;
        let arr = this.timings.get(name);
        if (!arr) { arr = []; this.timings.set(name, arr); }
        arr.push(elapsed);
        if (arr.length > 60) arr.shift();
    }

    private getAvgTiming(name: string): number {
        const arr = this.timings.get(name);
        if (!arr || arr.length === 0) return 0;
        return arr.reduce((a, b) => a + b, 0) / arr.length;
    }

    setVisible(visible: boolean) {
        this.el.style.display = visible ? '' : 'none';
    }

    destroy() {
        this.el.remove();
    }
}

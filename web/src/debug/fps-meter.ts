/**
 * Lightweight FPS meter for dev mode.
 * Shows FPS, frame time (ms), and a mini graph.
 * Auto-removed from prod builds via import.meta.env.DEV guard.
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

    public tick() {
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
            text.innerHTML = `<span style="color:${color}">${this.fps}</span> FPS <span style="color:#aaa">${this.frameTime}ms</span>${timingStr}`;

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

    /** Start timing a named section */
    public mark(name: string) {
        this.marks.set(name, performance.now());
    }

    /** End timing a named section */
    public measure(name: string) {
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

    public setVisible(visible: boolean) {
        this.el.style.display = visible ? '' : 'none';
    }

    public destroy() {
        this.el.remove();
    }
}

export class GridDebugOverlay {
    private readonly canvas: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D;
    private readonly gridSize: number;
    private readonly ownerColorHex: Map<number, string> = new Map();
    private readonly trailColorHexByOwner: Map<number, string> = new Map();
    private visible = true;

    constructor(gridSize: number) {
        this.gridSize = gridSize;

        const canvas = document.createElement("canvas");
        canvas.width = gridSize;
        canvas.height = gridSize;
        canvas.style.position = "fixed";
        canvas.style.bottom = "12px";
        canvas.style.left = "12px";
        canvas.style.width = "120px";
        canvas.style.height = "120px";
        canvas.style.zIndex = "3";
        canvas.style.opacity = "0.7";
        canvas.style.pointerEvents = "none";
        canvas.style.border = "1px solid rgba(255,255,255,0.35)";
        canvas.style.background = "rgba(9, 11, 20, 0.75)";
        (canvas.style as CSSStyleDeclaration & {imageRendering?: string}).imageRendering = "pixelated";

        const ctx = canvas.getContext("2d", {alpha: false});
        if (!ctx) {
            throw new Error("2D context unavailable for grid debug overlay");
        }
        ctx.imageSmoothingEnabled = false;

        document.body.appendChild(canvas);
        this.canvas = canvas;
        this.ctx = ctx;
    }

    isVisible() {
        return this.visible;
    }

    setVisible(visible: boolean) {
        this.visible = visible;
        this.canvas.style.display = visible ? "block" : "none";
    }

    update(
        gridData: Uint8Array,
        trailData: Uint8Array,
        colorForOwner: (ownerId: number) => number
    ) {
        if (!this.visible) return;
        const {ctx, gridSize} = this;

        for (let row = 0; row < gridSize; row++) {
            for (let col = 0; col < gridSize; col++) {
                const idx = row * gridSize + col;
                const owner = gridData[idx];
                const trailOwner = trailData[idx];
                ctx.fillStyle = owner === 0 ? "#111827" : this.colorHex(owner, colorForOwner);
                // Match current in-game orientation in screen space.
                const sx = gridSize - 1 - col;
                const sy = gridSize - 1 - row;
                ctx.fillRect(sx, sy, 1, 1);

                if (trailOwner !== 0) {
                    ctx.fillStyle =
                        trailOwner === 255
                            ? "#f8fafc"
                            : this.trailColorHex(trailOwner, colorForOwner);
                    ctx.fillRect(sx, sy, 1, 1);
                }
            }
        }
    }

    private colorHex(ownerId: number, colorForOwner: (ownerId: number) => number) {
        let hex = this.ownerColorHex.get(ownerId);
        if (hex) return hex;
        const color = colorForOwner(ownerId);
        hex = `#${color.toString(16).padStart(6, "0")}`;
        this.ownerColorHex.set(ownerId, hex);
        return hex;
    }

    private trailColorHex(ownerId: number, colorForOwner: (ownerId: number) => number) {
        let hex = this.trailColorHexByOwner.get(ownerId);
        if (hex) return hex;

        const color = colorForOwner(ownerId);
        const r = (color >> 16) & 0xff;
        const g = (color >> 8) & 0xff;
        const b = color & 0xff;
        // Keep owner hue but make trail cells much brighter than territory cells.
        const tr = Math.min(255, Math.round(r * 0.35 + 255 * 0.65));
        const tg = Math.min(255, Math.round(g * 0.35 + 255 * 0.65));
        const tb = Math.min(255, Math.round(b * 0.35 + 255 * 0.65));

        hex = `#${((tr << 16) | (tg << 8) | tb).toString(16).padStart(6, "0")}`;
        this.trailColorHexByOwner.set(ownerId, hex);
        return hex;
    }
}

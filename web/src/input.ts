const SENS_MIN_DISTANCE = 5;
const JOYSTICK_RADIUS = 60;
const JOYSTICK_KNOB_RADIUS = 25;

interface Vec2 {
    x: number;
    y: number;
}

export class Joystick {
    /** Normalized direction (-1..1 each axis). Zero when idle. */
    readonly direction: Vec2 = { x: 0, y: 0 };

    private pointerId = -1;
    private startPos: Vec2 = { x: 0, y: 0 };
    private active = false;

    // Visual elements
    private readonly container: HTMLDivElement;
    private readonly base: HTMLDivElement;
    private readonly knob: HTMLDivElement;

    constructor() {
        // Create visual joystick elements
        this.container = document.createElement("div");
        this.container.style.cssText = "position:fixed;inset:0;z-index:10;touch-action:none;";

        this.base = document.createElement("div");
        this.base.style.cssText = `position:absolute;width:${JOYSTICK_RADIUS * 2}px;height:${JOYSTICK_RADIUS * 2}px;border-radius:50%;background:rgba(255,255,255,0.1);border:2px solid rgba(255,255,255,0.2);display:none;transform:translate(-50%,-50%);pointer-events:none;`;

        this.knob = document.createElement("div");
        this.knob.style.cssText = `position:absolute;width:${JOYSTICK_KNOB_RADIUS * 2}px;height:${JOYSTICK_KNOB_RADIUS * 2}px;border-radius:50%;background:rgba(255,255,255,0.3);left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;`;

        this.base.appendChild(this.knob);
        this.container.appendChild(this.base);
        document.body.appendChild(this.container);

        // Pointer events on the full-screen overlay
        this.container.addEventListener("pointerdown", e => this.onPointerDown(e));
        document.addEventListener("pointermove", e => this.onPointerMove(e));
        document.addEventListener("pointerup", e => this.onPointerUp(e));
        document.addEventListener("pointercancel", e => this.onPointerUp(e));

        // Keyboard support (WASD + arrows)
        this.keys = new Set();
        document.addEventListener("keydown", e => {
            this.keys.add(e.code);
            this.updateKeyboard();
        });
        document.addEventListener("keyup", e => {
            this.keys.delete(e.code);
            this.updateKeyboard();
        });
    }

    private keys: Set<string>;
    private usingKeyboard = false;

    private updateKeyboard() {
        let x = 0;
        let y = 0;

        if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y -= 1;
        if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y += 1;
        if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
        if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;

        if (x !== 0 || y !== 0) {
            const len = Math.sqrt(x * x + y * y);
            this.direction.x = x / len;
            this.direction.y = y / len;
            this.usingKeyboard = true;
        } else if (this.usingKeyboard) {
            this.direction.x = 0;
            this.direction.y = 0;
            this.usingKeyboard = false;
        }
    }

    private onPointerDown(e: PointerEvent) {
        if (this.pointerId !== -1) return;
        this.pointerId = e.pointerId;
        this.startPos = { x: e.clientX, y: e.clientY };
        this.active = true;

        // Show joystick at touch position
        this.base.style.display = "block";
        this.base.style.left = e.clientX + "px";
        this.base.style.top = e.clientY + "px";
        this.knob.style.transform = "translate(-50%, -50%)";
    }

    private onPointerMove(e: PointerEvent) {
        if (e.pointerId !== this.pointerId || !this.active) return;

        const dx = e.clientX - this.startPos.x;
        const dy = e.clientY - this.startPos.y;
        const dist = Math.sqrt(dx ** 2 + dy ** 2);

        if (dist >= SENS_MIN_DISTANCE) {
            const clampedDist = Math.min(dist, JOYSTICK_RADIUS);
            const nx = dx / dist;
            const ny = dy / dist;

            this.direction.x = nx;
            this.direction.y = ny;

            // Update knob visual
            const knobX = nx * clampedDist;
            const knobY = ny * clampedDist;
            this.knob.style.transform = `translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`;
        }
    }

    private onPointerUp(e: PointerEvent) {
        if (e.pointerId !== this.pointerId) return;
        this.pointerId = -1;
        this.active = false;

        if (!this.usingKeyboard) {
            this.direction.x = 0;
            this.direction.y = 0;
        }

        this.base.style.display = "none";
    }
}

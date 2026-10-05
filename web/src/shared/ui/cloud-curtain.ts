import styles from "./cloud-curtain.module.css";

/** How the screen is covered and comes back, e.g. around an ad. */
export interface Curtain {
    /** Settles once the screen is fully covered. */
    close(): Promise<void>;
    /** Settles once the screen is clear again. */
    open(): Promise<void>;
}

/** Cloud colours of a puff's top, white to soft sky blue, as `r g b`. */
const LIGHTS = ["255 255 255", "250 252 255", "242 246 252", "236 244 253", "224 236 250", "214 230 248"];
/** Colours of a puff's underside: soft greys, blues and slate, for depth. */
const SHADOWS = ["222 228 236", "206 214 226", "190 200 214", "196 216 240", "176 202 234", "168 182 204", "214 220 230"];
/** Every third puff is a small one, so the clouds come in many sizes. */
const PUFFS = 27;
/** The longest a puff takes to close in; each is randomly a bit quicker. */
const CLOSE_MS = 1500;
const OPEN_MS = 1650;

/** One puff's path for this show, from off-screen to the middle. */
interface Path {
    angle: number;
    /** Degrees it swirls round the middle on the way in. */
    swirl: number;
    /** Its own turn, start distance (vmax), end offset (vmax) and size. */
    spin: number;
    from: number;
    to: number;
    size: number;
    delay: number;
    duration: number;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(list: readonly T[]) => list[Math.floor(rand(0, list.length))];

/**
 * Puffs of white and pale blue cloud that drift in from beyond every edge,
 * fading up as they come, and swell until the screen is cloud, then drift
 * back out the way they came, fading away. Each show draws
 * new paths, sizes, shapes and shades. Only `transform` and `opacity`
 * animate, through the Web Animations API, so the compositor runs it even
 * while the main thread is busy (an ad network's script loading): no
 * shader, no canvas, no per-frame script. The elements are built once,
 * hidden, and swallow input while shown.
 */
export class CloudCurtain implements Curtain {
    private readonly root = document.createElement("div");
    private readonly backdrop = document.createElement("div");
    private readonly puffs: HTMLElement[] = [];
    private paths: Path[] = [];
    private running: Animation[] = [];
    /** Set from a close until the next open. */
    private closing: Promise<void> | null = null;
    private readonly still = matchMedia("(prefers-reduced-motion: reduce)");

    constructor(parent: HTMLElement = document.body) {
        this.root.className = styles.curtain;
        this.root.dataset.testid = "cloud-curtain";
        this.root.hidden = true;
        this.backdrop.className = styles.backdrop;
        for (let i = 0; i < PUFFS; i++) {
            const el = document.createElement("div");
            el.className = styles.puff;
            this.root.append(el);
            this.puffs.push(el);
        }
        // Over the puffs: the clouds end in plain cloud, and clear from it.
        this.root.append(this.backdrop);
        const stop = (e: Event) => e.stopPropagation();
        for (const type of ["pointerdown", "pointerup", "touchstart", "click"]) this.root.addEventListener(type, stop);
        parent.append(this.root);
    }

    close(): Promise<void> {
        // Already covered, or on its way: never start over from clear.
        if (this.closing) return this.closing;
        this.closing = this.cover();
        return this.closing;
    }

    private cover(): Promise<void> {
        this.stop();
        this.shuffle();
        this.root.hidden = false;
        this.root.dataset.state = "closing";
        // "both": through a delay each layer holds its first keyframe.
        const fill = "both" as const;
        const still = this.still.matches;
        this.running = [
            this.backdrop.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: still ? 300 : 380,
                delay: still ? 0 : CLOSE_MS - 380,
                easing: "ease-in",
                fill
            })
        ];
        if (!still) {
            this.puffs.forEach((el, i) => {
                const p = this.paths[i];
                // A slow drift in, gathering speed as it swirls to the middle.
                this.running.push(
                    el.animate([far(p, 0), enter(p), mid(p), near(p)], {
                        duration: p.duration,
                        delay: p.delay,
                        easing: "cubic-bezier(.4,0,.65,.6)",
                        fill
                    })
                );
            });
        }
        return this.settle("closed");
    }

    open(): Promise<void> {
        this.closing = null;
        this.stop();
        if (!this.paths.length) this.shuffle();
        this.root.hidden = false;
        this.root.dataset.state = "opening";
        // "both": through a delay each layer holds its first keyframe.
        const fill = "both" as const;
        const still = this.still.matches;
        this.running = [
            this.backdrop.animate([{ opacity: 1 }, { opacity: 0 }], {
                duration: still ? 300 : 480,
                delay: still ? 0 : 120,
                easing: "ease-in-out",
                fill
            })
        ];
        if (!still) {
            this.puffs.forEach((el, i) => {
                const p = this.paths[i];
                // The close played back: unwinding out the way it came in.
                this.running.push(
                    el.animate([near(p), mid(p), far(p, 1)], {
                        duration: (p.duration * OPEN_MS) / CLOSE_MS,
                        delay: (CLOSE_MS - p.duration - p.delay) / 2,
                        easing: "cubic-bezier(.45,0,.55,1)",
                        fill
                    })
                );
            });
        }
        return this.settle("open").then(() => {
            if (this.root.dataset.state !== "open") return;
            this.stop();
            this.root.hidden = true;
        });
    }

    /** New paths, shapes and shades for this show. Angles are spread round
     *  the screen with jitter, so clouds come from every side, unevenly. */
    private shuffle() {
        const turn = rand(0, 360);
        this.paths = this.puffs.map((el, i) => {
            el.style.setProperty("--c", pick(LIGHTS));
            el.style.setProperty("--s", pick(SHADOWS));
            el.style.setProperty("--ax", `${rand(25, 45)}%`);
            el.style.setProperty("--ay", `${rand(25, 50)}%`);
            el.style.setProperty("--bx", `${rand(55, 75)}%`);
            el.style.setProperty("--by", `${rand(50, 75)}%`);
            el.style.setProperty("--dx", `${rand(28, 72)}%`);
            el.style.setProperty("--dy", `${rand(60, 72)}%`);
            const small = i % 3 === 2;
            const delay = rand(0, small ? 600 : 400);
            return {
                angle: turn + (i / PUFFS) * 360 + rand(-14, 14),
                swirl: (Math.random() < 0.7 ? 1 : -1) * rand(25, 70),
                spin: (Math.random() < 0.5 ? 1 : -1) * rand(60, 200),
                // Near the edge, but unseen until it fades up on the way in.
                from: rand(60, 74),
                to: rand(0, 9),
                size: small ? rand(0.35, 0.6) : rand(0.7, 1.35),
                delay,
                duration: (CLOSE_MS - delay) * rand(0.85, 1)
            };
        });
    }

    /** Once every running animation ends; a cancelled one (another call took
     *  over) still settles, so no caller waits forever. */
    private settle(state: "closed" | "open"): Promise<void> {
        const mine = this.running;
        return Promise.all(mine.map(a => a.finished.catch(() => {}))).then(() => {
            if (this.running === mine) this.root.dataset.state = state;
        });
    }

    private stop() {
        for (const a of this.running) a.cancel();
        this.running = [];
    }
}

/** Off-screen along the puff's path and unseen; `out` leaves it turned. */
function far(p: Path, out: 0 | 1): Keyframe {
    return {
        transform: `rotate(${p.angle}deg) translateX(${p.from}vmax) rotate(${out * p.spin}deg) scale(${2 * p.size})`,
        opacity: 0
    };
}

/** Faded up by the time it nears the edge. */
function enter(p: Path): Keyframe {
    return {
        transform: `rotate(${p.angle + p.swirl * 0.15}deg) translateX(${p.from * 0.75}vmax) rotate(${p.spin * 0.15}deg) scale(${2.6 * p.size})`,
        opacity: 0.85,
        offset: 0.25
    };
}

function mid(p: Path): Keyframe {
    return {
        transform: `rotate(${p.angle + p.swirl * 0.4}deg) translateX(${p.from * 0.45}vmax) rotate(${p.spin * 0.4}deg) scale(${3.6 * p.size})`,
        opacity: 0.95,
        offset: 0.55
    };
}

function near(p: Path): Keyframe {
    return {
        transform: `rotate(${p.angle + p.swirl}deg) translateX(${p.to}vmax) rotate(${p.spin}deg) scale(${10 * p.size})`,
        opacity: 1
    };
}

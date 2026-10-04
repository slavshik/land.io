import { useEffect, useRef, useState } from "preact/hooks";
import { CoinIcon, SkullIcon } from "../collectibles";
import { CATALOGUE, type Skin } from "./catalogue";
import { buy, equip, owns, profile } from "./profile";
import { releasePreviews, TURNTABLE_FRAMES, TURNTABLE_MAX_PX, turntable } from "./previews";
import { wallet } from "./wallet";
import styles from "./skin-slider.module.css";
import buttons from "../../shared/ui/buttons.module.css";

const LOOKS = CATALOGUE.filter(s => s.slot === "colour");
const FPS = 18;
/** A drag this far across the preview steps to the next look. */
const SWIPE_PX = 36;

const wrap = (i: number) => (i + LOOKS.length) % LOOKS.length;

/** The preview's frame side in device pixels, for this screen. */
function framePx(canvas: HTMLCanvasElement): number {
    return Math.min(TURNTABLE_MAX_PX, Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)));
}

/**
 * The start screen's look picker: the player's cube on its own ground,
 * turning, with arrows (or a swipe) through every colour. An owned look is
 * worn as soon as it is shown; another shows its price and a Buy button.
 * The 3D is drawn off the page (`core/offscreen`) as bitmaps, painted here
 * on a 2D canvas, so the start screen keeps a single WebGL canvas.
 */
export function SkinSlider() {
    const equipped = profile.value.equipped.colour;
    const [index, setIndex] = useState(() => Math.max(0, LOOKS.findIndex(s => s.id === equipped)));
    const canvas = useRef<HTMLCanvasElement>(null);
    const drag = useRef<number | null>(null);
    const skin = LOOKS[index];
    const owned = owns(skin);
    const w = wallet.value;
    const short = owned ? 0 : skin.price - w[skin.currency];

    // Play takes the whole screen: the frames' memory goes with this one.
    useEffect(() => releasePreviews, []);

    // Shown and owned: wear it.
    useEffect(() => {
        if (owns(skin) && profile.peek().equipped.colour !== skin.id) equip(skin);
    }, [skin, profile.value]);

    // Draw this look's frames, then its neighbours' for the next step; play
    // them while shown. The last look's frames stay up until these land.
    useEffect(() => {
        const el = canvas.current;
        const ctx = el?.getContext("2d");
        if (!el || !ctx) return;
        const px = framePx(el);
        let frames: ImageBitmap[] | null = null;
        let raf = 0;
        let live = true;
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const paint = (t: number) => {
            if (!frames?.length) return;
            const f = frames[still ? 0 : Math.floor((t / 1000) * FPS) % frames.length];
            if (el.width !== f.width) el.width = el.height = f.width;
            ctx.clearRect(0, 0, el.width, el.height);
            ctx.drawImage(f, 0, 0);
            if (!still) raf = requestAnimationFrame(paint);
        };
        turntable(skin.colour, px).then(
            fs => {
                if (!live) return;
                frames = fs;
                el.dataset.frames = String(fs.length);
                raf = requestAnimationFrame(paint);
                void turntable(LOOKS[wrap(index + 1)].colour, px).catch(() => {});
                void turntable(LOOKS[wrap(index - 1)].colour, px).catch(() => {});
            },
            () => {}
        );
        return () => {
            live = false;
            cancelAnimationFrame(raf);
        };
    }, [index]);

    const step = (d: number) => setIndex(i => wrap(i + d));

    return (
        <div className={styles.slider} data-testid="skin-slider" data-skin={skin.id}>
            <button className={styles.arrow} type="button" aria-label="Previous look" onClick={() => step(-1)} data-testid="skin-prev">
                ◀
            </button>
            <div
                className={styles.stage}
                onPointerDown={e => (drag.current = e.clientX)}
                onPointerUp={e => {
                    const from = drag.current;
                    drag.current = null;
                    if (from === null) return;
                    const dx = e.clientX - from;
                    if (Math.abs(dx) >= SWIPE_PX) step(dx < 0 ? 1 : -1);
                }}
                onPointerCancel={() => (drag.current = null)}
            >
                <canvas
                    ref={canvas}
                    className={`${styles.preview} ${owned ? "" : styles.locked}`}
                    data-testid="skin-preview"
                    data-frames-expected={TURNTABLE_FRAMES}
                />
                <div className={styles.label}>
                    <span className={styles.name}>{skin.name.toUpperCase()}</span>
                    <span className={styles.count}>
                        {index + 1}/{LOOKS.length}
                    </span>
                </div>
            </div>
            <button className={styles.arrow} type="button" aria-label="Next look" onClick={() => step(1)} data-testid="skin-next">
                ▶
            </button>
            <div className={styles.action}>
                {owned ? (
                    <span className={styles.wearing} data-testid="skin-wearing">
                        ✓ WEARING
                    </span>
                ) : (
                    <BuyButton skin={skin} short={short} />
                )}
            </div>
        </div>
    );
}

function BuyButton({ skin, short }: { skin: Skin; short: number }) {
    const Icon = skin.currency === "coins" ? CoinIcon : SkullIcon;
    return (
        <button
            className={`${buttons.btn} ${buttons.primary} ${styles.buy}`}
            type="button"
            disabled={short > 0}
            onClick={() => buy(skin) && equip(skin)}
            data-testid="skin-buy"
        >
            <span className={buttons.text}>{short > 0 ? `NEED ${short}` : "BUY"}</span>
            <span className={styles.price}>
                <Icon className={styles.icon} />
                {skin.price}
            </span>
        </button>
    );
}

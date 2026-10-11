import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { CoinIcon, SkullIcon } from "../collectibles";
import { flightShares } from "./haul";
import { wallet } from "./wallet";
import styles from "./haul-collect.module.css";

/** Seconds into the end of run screen before the haul flies: once the
 *  country has filled. */
const START_MS = 2100;
const GAP_MS = 75;
const FLIGHT_MS = 650;
/** How far above the straight line a flight arcs, px. */
const ARC = 90;
const POP: Keyframe[] = [
    { transform: "scale(1)" },
    { transform: "scale(1.6) rotate(-8deg)", offset: 0.35 },
    { transform: "scale(0.9) rotate(4deg)", offset: 0.7 },
    { transform: "scale(1)" }
];

type Kind = "skulls" | "coins";
const KINDS: readonly Kind[] = ["skulls", "coins"];

function centre(el: Element): { x: number; y: number } {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** One icon from `from` to `to` on an arc, spinning; resolves on landing. */
function fly(icon: Element, from: Element, to: Element, delay: number): Promise<void> {
    const a = centre(from);
    const b = centre(to);
    const sprite = document.createElement("div");
    sprite.className = styles.sprite;
    sprite.appendChild(icon.cloneNode(true));
    document.body.appendChild(sprite);
    const mid = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - ARC };
    const at = (p: { x: number; y: number }, extra: string) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) ${extra}`;
    const anim = sprite.animate(
        [
            { transform: at(a, "scale(1.2) rotateY(0deg)"), opacity: 1 },
            { transform: at(mid, "scale(1.5) rotateY(360deg)"), opacity: 1, offset: 0.45 },
            { transform: at(b, "scale(1) rotateY(720deg)"), opacity: 1 }
        ],
        // Hidden (by its class) until its turn, so waiting ones don't pile up on the haul.
        { duration: FLIGHT_MS, delay, easing: "ease-in-out", fill: "forwards" }
    );
    return anim.finished.then(
        () => sprite.remove(),
        () => sprite.remove()
    );
}

function Tally({ icon, value, id, target }: { icon: ComponentChildren; value: number; id: string; target: (el: HTMLElement | null) => void }) {
    return (
        <span className={styles.tally}>
            <span className={styles.target} ref={target}>
                {icon}
            </span>
            <span className={styles.value} data-testid={id}>
                {value}
            </span>
        </span>
    );
}

const ICONS: Record<Kind, (className: string) => ComponentChildren> = {
    skulls: className => <SkullIcon className={className} />,
    coins: className => <CoinIcon className={className} />
};

/**
 * The end of a run's collecting step: what the run picked up, on the card,
 * flies icon by icon into the wallet panel top-left, the haul counting down
 * as the wallet counts up. The wallet already holds it (`bank`); this only
 * shows it arriving.
 */
export function HaulCollect({ haul }: { haul: { coins: number; skulls: number } }) {
    const banked = wallet.peek();
    const [left, setLeft] = useState(haul);
    const [shown, setShown] = useState({ coins: banked.coins - haul.coins, skulls: banked.skulls - haul.skulls });
    const from = useRef<Partial<Record<Kind, HTMLElement>>>({});
    const to = useRef<Partial<Record<Kind, HTMLElement>>>({});

    useEffect(() => {
        let gone = false;
        const finish = () => {
            setLeft({ coins: 0, skulls: 0 });
            setShown({ coins: banked.coins, skulls: banked.skulls });
        };
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
            const t = setTimeout(finish, START_MS);
            return () => clearTimeout(t);
        }
        const timer = setTimeout(() => {
            let delay = 0;
            for (const kind of KINDS) {
                const source = from.current[kind];
                const target = to.current[kind];
                const icon = source?.firstElementChild;
                if (!source || !target || !icon) continue;
                for (const share of flightShares(haul[kind])) {
                    void fly(icon, source, target, delay).then(() => {
                        if (gone) return;
                        setLeft(l => ({ ...l, [kind]: l[kind] - share }));
                        setShown(s => ({ ...s, [kind]: s[kind] + share }));
                        for (const a of target.getAnimations()) a.cancel();
                        target.animate(POP, { duration: 360, easing: "ease-out" });
                    });
                    delay += GAP_MS;
                }
            }
        }, START_MS);
        return () => {
            gone = true;
            clearTimeout(timer);
        };
    }, []);

    return (
        <>
            <div className={styles.haul} data-testid="haul">
                <span className={styles.label}>PICKED UP</span>
                {KINDS.map(kind => (
                    <Tally
                        key={kind}
                        id={`haul-${kind}`}
                        value={left[kind]}
                        icon={ICONS[kind](styles.icon)}
                        target={el => el && (from.current[kind] = el)}
                    />
                ))}
            </div>
            <div className={styles.wallet} data-testid="haul-wallet">
                {KINDS.map(kind => (
                    <Tally
                        key={kind}
                        id={`haul-wallet-${kind}`}
                        value={shown[kind]}
                        icon={ICONS[kind](styles.icon)}
                        target={el => el && (to.current[kind] = el)}
                    />
                ))}
            </div>
        </>
    );
}

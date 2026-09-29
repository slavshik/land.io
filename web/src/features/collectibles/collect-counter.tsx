import type { ComponentChildren } from "preact";
import type { Signal } from "@preact/signals";
import { humanCoins, humanSkulls, inFlight } from "./collect-events";
import { setCounterTarget } from "./counter-flight";
import { SKULL_PATH } from "./skull-path";
import styles from "./collect-counter.module.css";

/** A five-pointed star in a 32 × 32 box, for the coin icon. */
const STAR = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? 8 : 3.4;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(16 + Math.cos(a) * r).toFixed(2)},${(16.5 + Math.sin(a) * r).toFixed(2)}`;
}).join(" ");

/** The coin as the HUD draws it: the 3D coin's face. */
function CoinIcon() {
    return (
        <svg className={styles.icon} viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="16" fill="#e39b00" />
            <circle cx="16" cy="16" r="12.8" fill="#ffd400" />
            <polygon points={STAR} fill="#e39b00" />
        </svg>
    );
}

/** `Kind` values, as `collectible::Kind`. */
const SKULL = 0;
const COIN = 1;

/**
 * One tally: its icon, where that kind's pickups fly to, and a number that
 * counts each when it lands and bumps as it does.
 */
function Tally({ icon, total, kind, id }: { icon: ComponentChildren; total: Signal<number>; kind: number; id: string }) {
    const count = Math.max(0, total.value - (inFlight[kind]?.value ?? 0));
    return (
        <span className={styles.tally} data-testid={id}>
            <span className={styles.target} ref={el => setCounterTarget(kind, el)}>
                {icon}
            </span>
            <span key={count} className={count > 0 ? styles.bump : styles.value}>
                {count}
            </span>
        </span>
    );
}

/**
 * Top-left: the skulls and coins this life has picked up. Rerenders only
 * when a tally or a flight changes; each number is keyed on its count, so
 * every landing replays its bump.
 */
export function CollectCounter() {
    return (
        <div className={styles.chip}>
            <Tally
                id="skulls"
                kind={SKULL}
                total={humanSkulls}
                icon={
                    <svg className={styles.icon} viewBox="0 0 263 245" aria-hidden="true">
                        <path d={SKULL_PATH} fill-rule="evenodd" />
                    </svg>
                }
            />
            <Tally id="coins" kind={COIN} total={humanCoins} icon={<CoinIcon />} />
        </div>
    );
}

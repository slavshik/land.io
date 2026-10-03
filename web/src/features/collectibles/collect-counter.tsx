import type { ComponentChildren } from "preact";
import type { Signal } from "@preact/signals";
import { humanCoins, humanSkulls, inFlight } from "./collect-events";
import { setCounterTarget } from "./counter-flight";
import { CoinIcon, SkullIcon } from "./icons";
import styles from "./collect-counter.module.css";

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
                icon={<SkullIcon className={styles.icon} />}
            />
            <Tally id="coins" kind={COIN} total={humanCoins} icon={<CoinIcon className={styles.icon} />} />
        </div>
    );
}

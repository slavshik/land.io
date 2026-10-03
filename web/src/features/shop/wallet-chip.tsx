import { CoinIcon, SkullIcon } from "../collectibles";
import { wallet } from "./wallet";
import styles from "./wallet-chip.module.css";

/** Top-left on the start screen: the coins and skulls banked so far. */
export function WalletChip() {
    const w = wallet.value;
    return (
        <div className={styles.chip} data-testid="wallet">
            <span className={styles.tally}>
                <SkullIcon className={styles.icon} />
                <span className={styles.value} data-testid="wallet-skulls">
                    {w.skulls}
                </span>
            </span>
            <span className={styles.tally}>
                <CoinIcon className={styles.icon} />
                <span className={styles.value} data-testid="wallet-coins">
                    {w.coins}
                </span>
            </span>
        </div>
    );
}

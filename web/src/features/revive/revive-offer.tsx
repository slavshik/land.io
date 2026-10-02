import { chooseRevive, REVIVE_OFFER_S, reviveOffer } from "./state";
import styles from "./revive-offer.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** Cut down with land still held: watch an ad to carry on, or let the run end. */
export function ReviveOffer() {
    const offer = reviveOffer.value;
    if (!offer) return null;
    return (
        <div className={styles.backdrop} data-testid="revive-offer">
            <div className={styles.column}>
                <div className={styles.title}>CUT!</div>
                <div className={styles.ring} style={{ "--secs": `${REVIVE_OFFER_S}s` } as Record<string, string>} data-testid="revive-countdown">
                    {offer.left}
                </div>
                <button
                    className={`${buttons.btn} ${buttons.primary}`}
                    type="button"
                    onClick={() => chooseRevive("watch")}
                    data-testid="revive-watch"
                >
                    <span className={buttons.text}>▶ REVIVE</span>
                </button>
                <button className={styles.skip} type="button" onClick={() => chooseRevive("decline")} data-testid="revive-decline">
                    No thanks
                </button>
                <div className={styles.note}>Watch an ad: back to your land, your trail safe for 2 seconds.</div>
            </div>
        </div>
    );
}

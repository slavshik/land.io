import { useEffect } from "preact/hooks";
import { grades, netRtt, netStatus, online, onlineHref, xpGained } from "./state";
import { levelProgress } from "./grades";
import styles from "./online-hud.module.css";
import buttons from "../../shared/ui/buttons.module.css";

const XP_TOAST_MS = 2500;

function leave() {
    location.assign(onlineHref(false, location));
}

/** Online play's corner card: the connection, the player's level and
 *  league, a Leave button, and a banner while the connection is down. */
export function OnlineHud() {
    const gained = xpGained.value;
    useEffect(() => {
        if (gained <= 0) return;
        const t = setTimeout(() => (xpGained.value = 0), XP_TOAST_MS);
        return () => clearTimeout(t);
    }, [gained]);
    if (!online.value) return null;

    const status = netStatus.value;
    const g = grades.value;
    const rtt = Math.round(netRtt.value);
    return (
        <>
            <div className={styles.chip} data-testid="online-hud">
                <span className={styles.dot} data-status={status} />
                <span className={styles.ping}>{status === "live" && rtt > 0 ? `${rtt} ms` : status.toUpperCase()}</span>
                {g && (
                    <span className={styles.grade} data-testid="online-grade">
                        <span className={styles.level}>LV {g.level}</span>
                        <span className={styles.bar}>
                            <i style={{ width: `${Math.round(levelProgress(g.xp) * 100)}%` }} />
                        </span>
                        <span className={styles.league} data-league={g.league}>
                            {g.league.toUpperCase()}
                        </span>
                    </span>
                )}
                <button className={styles.leave} type="button" onClick={leave} data-testid="online-leave">
                    LEAVE
                </button>
            </div>
            {gained > 0 && <div className={styles.xp}>+{gained} XP</div>}
            {(status === "reconnecting" || status === "lost") && (
                <div className={styles.banner} role="alert" data-testid="online-banner">
                    {status === "reconnecting" ? (
                        <p>RECONNECTING…</p>
                    ) : (
                        <>
                            <p>CONNECTION LOST</p>
                            <button className={`${buttons.btn} ${buttons.primary}`} type="button" onClick={leave}>
                                <span className={buttons.text}>MENU</span>
                            </button>
                        </>
                    )}
                </div>
            )}
        </>
    );
}

/** The start screen's way into online play. */
export function PlayOnlineButton({ beforeLeave }: { beforeLeave?: () => void }) {
    return (
        <button
            className={`${buttons.btn} ${buttons.secondary} ${styles.playOnline}`}
            type="button"
            data-testid="lobby-online"
            onClick={() => {
                beforeLeave?.();
                location.assign(onlineHref(true, location));
            }}
        >
            <span className={buttons.text}>PLAY ONLINE</span>
        </button>
    );
}

import { useEffect } from "preact/hooks";
import { clearKillBanner, killBanner, type KillBanner as Banner } from "../kill-events";
import styles from "./kill-banner.module.css";

const BANNER_MS = 3600; // matches the CSS animation

function Card({ banner }: { banner: Banner }) {
    useEffect(() => {
        const t = setTimeout(() => clearKillBanner(banner.id), BANNER_MS);
        return () => clearTimeout(t);
    }, [banner.id]);
    return (
        <div className={styles.banner} data-testid="kill-banner">
            <div className={styles.icon}>KO</div>
            <div>
                <div className={styles.title}>SLICED!</div>
                <div className={styles.sub}>You cut {banner.victim}</div>
            </div>
            {banner.combo >= 2 && (
                <div className={styles.combo} data-testid="kill-combo">
                    x{banner.combo}
                    <span className={styles.comboWord}> COMBO</span>
                </div>
            )}
        </div>
    );
}

/**
 * "SLICED! You cut {name}" at the top when the human kills someone, with a
 * combo chip from the second kill in a row. Keyed by kill, so a new kill
 * replaces the banner and restarts its animation rather than queueing.
 */
export function KillBanner() {
    const banner = killBanner.value;
    return banner ? <Card key={banner.id} banner={banner} /> : null;
}

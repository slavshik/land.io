import { useEffect } from "preact/hooks";
import { clearKillBanner, killBanner, type KillBanner as Banner } from "./kill-events";
import { Star } from "../../shared/ui/star";
import styles from "./kill-banner.module.css";

const BANNER_MS = 3600; // matches the CSS animation

function Card({ banner }: { banner: Banner }) {
    useEffect(() => {
        const t = setTimeout(() => clearKillBanner(banner.id), BANNER_MS);
        return () => clearTimeout(t);
    }, [banner.id]);
    return (
        <div className={styles.banner} data-testid="kill-banner">
            <div className={styles.inner}>
                <Star points={14} color="var(--red)" className={styles.ko} labelClass={styles.koLabel}>
                    KO
                </Star>
                <div className={styles.box}>
                    <span className={styles.title}>SLICED!</span>
                    <span className={styles.sub}>
                        You cut <span className={styles.victim}>{banner.victim}</span>
                    </span>
                </div>
                {banner.combo >= 2 && (
                    <div className={styles.combo} data-testid="kill-combo">
                        <Star points={10} color="var(--cyan)" spin shadow={false} className={styles.comboStar} labelClass={styles.comboLabel}>
                            ×{banner.combo}
                        </Star>
                    </div>
                )}
            </div>
        </div>
    );
}

/**
 * "SLICED! YOU CUT {NAME}" when the human kills someone, with a spinning combo
 * star from the second kill in a row. Keyed by kill, so a new kill replaces
 * the banner and restarts its animation rather than queueing.
 */
export function KillBanner() {
    const banner = killBanner.value;
    return banner ? <Card key={banner.id} banner={banner} /> : null;
}

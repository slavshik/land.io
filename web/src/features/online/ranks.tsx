import { signal } from "@preact/signals";
import { useEffect, useState } from "preact/hooks";
import {
    accountsAvailable,
    storageAccount,
    storageGrades,
    storageStandings,
    type Account,
    type SignInMethod,
    type Standing
} from "../../core/platform/storage";
import { leagueFor, levelForXp, seasonAt, seasonReset } from "./grades";
import styles from "./ranks.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** The ranks panel is up. */
export const ranksOpen = signal(false);

const TOP = 10;

interface Mine {
    level: number;
    mmr: number;
    league: string;
}

/** The start screen's way to the season's standings and sign-in. Shown
 *  only when the build keeps accounts (Firebase). */
export function RanksButton() {
    if (!accountsAvailable.value) return null;
    return (
        <button
            className={`${buttons.btn} ${buttons.secondary} ${styles.open}`}
            type="button"
            data-testid="lobby-ranks"
            onClick={() => (ranksOpen.value = true)}
        >
            <span className={buttons.text}>RANKS</span>
        </button>
    );
}

/** This season's best players, the player's own grade, and signing in to
 *  keep them on every device (ADR 131). */
export function RanksPanel() {
    const open = ranksOpen.value;
    const season = seasonAt(Date.now() / 1000);
    const api = storageAccount();
    const [account, setAccount] = useState<Account | null>(api?.current() ?? null);
    const [top, setTop] = useState<Standing[] | null>(null);
    const [mine, setMine] = useState<Mine | null>(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => (open ? api?.onChange(setAccount) : undefined), [api, open]);
    useEffect(() => {
        if (!open) return;
        let live = true;
        void storageStandings(season, TOP).then(rows => live && setTop(rows));
        void storageGrades().then(g => {
            if (!live || !g) return;
            // A rating from an older season counts as reset, as the server
            // will on the next online game.
            const mmr = g.season === season || g.season === 0 ? g.mmr : seasonReset(g.mmr);
            setMine({ level: levelForXp(g.xp), mmr, league: leagueFor(mmr) });
        });
        return () => {
            live = false;
        };
    }, [open, season, account?.uid]);

    if (!open || !api) return null;

    async function link(method: SignInMethod) {
        setBusy(true);
        setFailed(false);
        try {
            // Another device's player now plays here: load their data.
            if ((await api!.link(method)) === "switched") location.reload();
            else setAccount(api!.current());
        } catch (error) {
            console.warn("[account] sign-in failed", error);
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }

    async function signOut() {
        setBusy(true);
        try {
            await api!.signOut();
            location.reload();
        } finally {
            setBusy(false);
        }
    }

    const close = () => (ranksOpen.value = false);
    return (
        <div className={styles.backdrop} data-testid="ranks" onClick={e => e.target === e.currentTarget && close()}>
            <div className={styles.card}>
                <div className={styles.title}>SEASON {season}</div>
                {mine ? (
                    <div className={styles.mine} data-testid="ranks-mine">
                        <span>LV {mine.level}</span>
                        <span className={styles.league} data-league={mine.league}>
                            {mine.league.toUpperCase()}
                        </span>
                        <span>{mine.mmr}</span>
                    </div>
                ) : (
                    <div className={styles.note}>Play online to earn a rank.</div>
                )}
                <ol className={styles.list} data-testid="ranks-list">
                    {top === null && <li className={styles.note}>Loading…</li>}
                    {top?.length === 0 && <li className={styles.note}>Nobody yet this season.</li>}
                    {top?.map((row, i) => (
                        <li key={row.uid} className={row.uid === account?.uid ? styles.you : undefined}>
                            <span className={styles.rank}>{i + 1}</span>
                            <span className={styles.name}>{row.name}</span>
                            <span className={styles.league} data-league={row.league}>
                                {row.league.toUpperCase()}
                            </span>
                            <span className={styles.mmr}>{row.mmr}</span>
                        </li>
                    ))}
                </ol>
                {account?.anonymous !== false ? (
                    <div className={styles.account}>
                        <div className={styles.note}>Sign in to keep your rank and coins on every device.</div>
                        <div className={styles.row}>
                            <button className={styles.signIn} type="button" disabled={busy} onClick={() => link("google")}>
                                GOOGLE
                            </button>
                            <button className={styles.signIn} type="button" disabled={busy} onClick={() => link("apple")}>
                                APPLE
                            </button>
                        </div>
                        {failed && <div className={styles.error}>Sign-in did not finish. Try again.</div>}
                    </div>
                ) : (
                    <div className={styles.account}>
                        <div className={styles.note}>Signed in{account.name ? ` as ${account.name}` : ""}.</div>
                        <button className={styles.signIn} type="button" disabled={busy} onClick={signOut}>
                            SIGN OUT
                        </button>
                    </div>
                )}
                <button className={`${buttons.btn} ${buttons.primary} ${styles.close}`} type="button" onClick={close}>
                    <span className={buttons.text}>CLOSE</span>
                </button>
            </div>
        </div>
    );
}

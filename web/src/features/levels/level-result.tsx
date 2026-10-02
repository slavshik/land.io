import { useEffect, useRef, useState } from "preact/hooks";
import { countryOutline, loadCountries } from "../../core/geo/countries";
import { playerColor } from "../../core/identity/colors";
import { backToMenu, joinGame, lobbyPhase } from "../lobby";
import { hex } from "../../shared/lib/hex-color";
import { fallbackOutline, FillScene } from "./fill-scene";
import { levelFieldOutline } from "./level-fields";
import type { LevelDef } from "./level-table";
import { levelResult } from "./level-state";
import { winCardShown } from "./win-celebration";
import styles from "./level-result.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** When the fill starts rising, after the card is in, and how long it takes. */
const FILL_DELAY_MS = 800;
const FILL_MS = 1200;

function percent(fill: number): string {
    return `${Math.floor(fill * 100 + 1e-6)}%`;
}

/** The level's outline in a 100×100 box: its country, once countries land. */
function Outline({ level }: { level: LevelDef }) {
    return level.field === "square" ? <rect x="8" y="8" width="84" height="84" rx="2" /> : <circle cx="50" cy="50" r="46" />;
}

function easeOut(k: number): number {
    return 1 - (1 - k) * (1 - k) * (1 - k);
}

/**
 * The country in 3D, filling from west to east: what earlier runs banked,
 * then this run's part sweeping on, the player's cube riding its edge, and
 * the total counting up in a bubble under it. Falls back to the flat
 * picture if WebGL will not start.
 */
function Fill({ level, before, after }: { level: LevelDef; before: number; after: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const label = useRef<HTMLSpanElement>(null);
    const [flat, setFlat] = useState(false);
    useEffect(() => {
        let scene: FillScene | null = null;
        let gone = false;
        let raf = 0;
        const start = (outline: number[]) => {
            if (gone || !canvas.current) return;
            try {
                scene = new FillScene(canvas.current, outline, playerColor(1));
            } catch (error) {
                console.error(error);
                setFlat(true);
                return;
            }
            scene.setFill(before, before);
            scene.onFrame = ({ x, y }) => {
                if (label.current) label.current.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, 0)`;
            };
            const begin = performance.now() + FILL_DELAY_MS;
            const step = (now: number) => {
                const k = Math.min(1, Math.max(0, (now - begin) / FILL_MS));
                const value = before + (after - before) * easeOut(k);
                scene?.setFill(before, value);
                if (label.current) label.current.textContent = percent(value);
                if (k < 1) raf = requestAnimationFrame(step);
            };
            raf = requestAnimationFrame(step);
        };
        // The field the player played (spanning ±FIELD_SPAN), halved to the
        // slab's unit size; else the country's outline; else a disc or square.
        void levelFieldOutline(level.id).then(field => {
            if (field) return start(field.map(v => v / 2));
            loadCountries()
                .then(countries => {
                    const country = countries.find(c => c.id === level.country.id);
                    start(country ? countryOutline(country) : fallbackOutline(level.field));
                })
                .catch(() => start(fallbackOutline(level.field)));
        });
        return () => {
            gone = true;
            cancelAnimationFrame(raf);
            scene?.dispose();
        };
    }, [level.id, before, after]);
    if (flat) return <FlatFill level={level} before={before} after={after} />;
    return (
        <div className={styles.slab}>
            <canvas ref={canvas} className={styles.slabCanvas} />
            <span ref={label} className={styles.bubble} data-testid="level-fill">
                {percent(before)}
            </span>
        </div>
    );
}

/**
 * The flat fallback: the outline filling up, banked part, then this run's
 * part rising over it, with the total counting up alongside.
 */
function FlatFill({ level, before, after }: { level: LevelDef; before: number; after: number }) {
    const [shown, setShown] = useState(before);
    const label = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        let raf = 0;
        const start = performance.now() + FILL_DELAY_MS;
        const step = (now: number) => {
            const k = Math.min(1, Math.max(0, (now - start) / FILL_MS));
            const eased = 1 - (1 - k) * (1 - k) * (1 - k);
            const value = before + (after - before) * eased;
            if (label.current) label.current.textContent = percent(value);
            setShown(value);
            if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [before, after]);
    const clip = `fill-${level.id}`;
    return (
        <div className={styles.fill}>
            <svg viewBox="0 0 100 100" className={styles.country} aria-hidden="true">
                <defs>
                    <clipPath id={clip}>
                        <Outline level={level} />
                    </clipPath>
                </defs>
                <g className={styles.empty}>
                    <Outline level={level} />
                </g>
                {/* Spelled as SVG spells it: Preact passes `clipPath` through as-is. */}
                <g {...{ "clip-path": `url(#${clip})` }}>
                    <rect className={styles.banked} x="0" y={100 - before * 100} width="100" height={before * 100} />
                    <rect className={styles.gained} x="0" y={100 - shown * 100} width="100" height={Math.max(0, shown - before) * 100} />
                </g>
                <g className={styles.edge}>
                    <Outline level={level} />
                </g>
            </svg>
            <span ref={label} className={styles.total} data-testid="level-fill">
                {percent(before)}
            </span>
        </div>
    );
}

/**
 * The end of a run: its country filling up by what the run captured. A run
 * that took the rest of the country conquers it; a death shows what killed
 * it and offers another run.
 */
export function LevelResult() {
    const result = levelResult.value;
    const phase = lobbyPhase.value;
    if (!result || !(phase === "over" || (phase === "won" && winCardShown.value))) return null;
    const { level, before, after, won, cause } = result;
    const gained = after - before;
    return (
        <div
            className={`${styles.backdrop} ${won ? styles.conquered : styles.died}`}
            data-testid="level-result"
            data-outcome={won ? "conquered" : "run"}
        >
            <div className={styles.column}>
                <div className={styles.titleWrap}>
                    <div className={styles.title}>{won ? "CONQUERED!" : cause?.killerName ? "SPLAT." : "OOPS."}</div>
                </div>
                <Fill level={level} before={before} after={after} />
                <div className={styles.summary}>
                    <span>LEVEL {level.id}</span>
                    <span className={styles.gain} data-testid="level-gain">
                        +{percent(gained)}
                    </span>
                </div>
                {cause && (
                    <div className={styles.cause}>
                        {cause.killerName ? (
                            <>
                                <span className={styles.killer} style={`--c: ${hex(cause.killerColor)}`}>
                                    {cause.killerName}
                                </span>
                                <span>cut your trail</span>
                            </>
                        ) : (
                            <span>You ran into your own trail</span>
                        )}
                    </div>
                )}
                <div className={styles.buttons}>
                    <button
                        className={`${buttons.btn} ${buttons.primary}`}
                        type="button"
                        onClick={joinGame}
                        data-testid={won ? "level-next" : "play-again"}
                    >
                        <span className={buttons.text}>{won ? "NEXT LEVEL" : "PLAY AGAIN"}</span>
                    </button>
                    <button
                        className={`${buttons.btn} ${buttons.secondary}`}
                        type="button"
                        onClick={backToMenu}
                        data-testid={won ? "level-menu" : "menu"}
                    >
                        <span className={buttons.text}>MENU</span>
                    </button>
                </div>
            </div>
        </div>
    );
}

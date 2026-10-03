import { useEffect, useRef, useState } from "preact/hooks";
import { loadCountries, type GlobeCountry } from "../../core/geo/countries";
import { LEVELS, levelFill, progress, type LevelDef } from "../levels";
import { backToMenu } from "../lobby";
import { globeDrawn, globeFocus, playFromGlobe } from "./globe-state";
import { GlobeScene } from "./globe-scene";
import styles from "./globe.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** Land colours by what the country is to the player. */
const LAND = 0xf3e6c8;
const LOCKED = 0xcbb894;
const OPEN = 0xffd400;
const CONQUERED = 0xff6fae;
const SELECTED = 0xff2e4d;

type LevelState = "locked" | "open" | "conquered";

function stateOf(level: LevelDef): LevelState {
    if (level.id > progress.value.unlocked) return "locked";
    return levelFill(level.id) >= 1 ? "conquered" : "open";
}

function percent(fill: number): string {
    return `${Math.floor(fill * 100 + 1e-6)}%`;
}

/** The globe, built on first open and kept for every later visit: building
 *  it (meshing every country, a WebGL context, its shaders, the star map)
 *  stalls the main thread for a few frames, too much on each return from a
 *  level. Between visits it is detached and not drawn. */
interface KeptGlobe {
    scene: GlobeScene;
    /** Each level's country index in the scene, or -1. */
    indexOf: number[];
}

let kept: Promise<KeptGlobe> | null = null;

function keptGlobe(): Promise<KeptGlobe> {
    kept ??= loadCountries().then((countries: GlobeCountry[]) => {
        const canvas = document.createElement("canvas");
        canvas.className = styles.canvas;
        const index = new Map(countries.map((c, i) => [c.id, i]));
        return { scene: new GlobeScene(canvas, countries), indexOf: LEVELS.map(l => index.get(l.country.id) ?? -1) };
    });
    // A failed load is tried again on the next visit.
    kept.catch(() => (kept = null));
    return kept;
}

/**
 * The level select: a globe of the world with the campaign's countries
 * coloured by state and pinned with their level numbers. Tap a country or a
 * pin, or step with the arrows; Play dives into it and starts the level.
 */
export function GlobeView({ idle }: { idle: boolean }) {
    const host = useRef<HTMLDivElement>(null);
    const pins = useRef<(HTMLButtonElement | null)[]>([]);
    const scene = useRef<GlobeScene | null>(null);
    const indexOf = useRef<number[]>([]);
    const [selected, setSelected] = useState(globeFocus.peek());
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const [diving, setDiving] = useState(false);

    // Put the kept scene on screen once it is built.
    useEffect(() => {
        let gone = false;
        keptGlobe()
            .then(({ scene: s, indexOf: at }) => {
                if (gone || !host.current) return;
                host.current.append(s.canvas);
                indexOf.current = at;
                const levelAt = new Map(LEVELS.map((l, i) => [at[i], l]));
                s.onTap = country => {
                    const level = levelAt.get(country);
                    if (level) setSelected(level.id);
                };
                s.onFrame = () => {
                    if (!globeDrawn.peek()) globeDrawn.value = true;
                    LEVELS.forEach((_, i) => {
                        const pin = pins.current[i];
                        if (!pin || at[i] < 0) return;
                        const p = s.project(at[i]);
                        pin.style.visibility = p.facing ? "visible" : "hidden";
                        pin.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -100%)`;
                    });
                };
                scene.current = s;
                // The whole globe, its focus country to the front; the
                // effects below zoom in once it is picking time.
                const focus = at[globeFocus.peek() - 1];
                if (focus >= 0) s.face(focus);
                s.resume();
                setReady(true);
            })
            .catch(error => {
                console.error(error);
                if (!gone) setFailed(true);
            });
        return () => {
            gone = true;
            globeDrawn.value = false;
            const s = scene.current;
            scene.current = null;
            if (!s) return;
            s.suspend();
            s.onTap = () => {};
            s.onFrame = () => {};
            s.canvas.remove();
        };
    }, []);

    // Recolour and turn to the selected country.
    const level = LEVELS[selected - 1];
    const unlocked = progress.value.unlocked;
    useEffect(() => {
        const s = scene.current;
        if (!s) return;
        const colors = new Map<number, number>();
        LEVELS.forEach((l, i) => {
            const at = indexOf.current[i];
            if (at < 0) return;
            const state = stateOf(l);
            colors.set(at, l.id === selected ? SELECTED : state === "locked" ? LOCKED : state === "conquered" ? CONQUERED : OPEN);
        });
        s.paint(i => colors.get(i) ?? LAND);
        s.setIdle(idle);
        const at = indexOf.current[selected - 1];
        if (at >= 0 && !idle) s.focus(at);
    }, [selected, ready, unlocked, idle]);

    // Each visit starts on the level the globe was told to open on.
    useEffect(() => {
        setSelected(globeFocus.peek());
        if (idle) setDiving(false);
    }, [idle]);

    const state = stateOf(level);
    const step = (by: number) => setSelected(id => Math.min(LEVELS.length, Math.max(1, id + by)));
    const play = async () => {
        if (state === "locked" || diving) return;
        setDiving(true);
        const at = indexOf.current[level.id - 1];
        if (scene.current && at >= 0 && !(await scene.current.diveInto(at))) return;
        playFromGlobe(level);
    };

    return (
        <div className={`${styles.view} ${idle ? styles.idle : ""}`} data-ready={ready ? "true" : "false"}>
            {/* The kept scene's canvas goes in here, outside Preact's children. */}
            <div ref={host} className={styles.canvas} />
            {LEVELS.map((l, i) => (
                <button
                    key={l.id}
                    ref={el => {
                        pins.current[i] = el;
                    }}
                    type="button"
                    className={`${styles.pin} ${styles[stateOf(l)]} ${l.id === selected ? styles.current : ""}`}
                    style={{ visibility: "hidden" }}
                    onClick={() => setSelected(l.id)}
                    data-testid={`globe-pin-${l.id}`}
                    data-state={stateOf(l)}
                    aria-label={`Level ${l.id}: ${l.name}`}
                >
                    {stateOf(l) === "locked" ? "🔒" : l.id}
                </button>
            ))}
            <div className={styles.top}>
                <button className={`${buttons.btn} ${buttons.secondary} ${styles.back}`} type="button" onClick={backToMenu} data-testid="globe-back">
                    <span className={buttons.text}>MENU</span>
                </button>
                <div className={styles.title}>PICK A COUNTRY</div>
            </div>
            {failed && <div className={styles.error}>The map could not load.</div>}
            <div className={`${styles.card} ${diving ? styles.away : ""}`} data-testid="globe-card">
                <button type="button" className={styles.arrow} onClick={() => step(-1)} disabled={selected <= 1} data-testid="globe-prev" aria-label="Previous level">
                    ◀
                </button>
                <div className={styles.info}>
                    <div className={styles.name} data-testid="globe-level">
                        <span className={styles.number}>LEVEL {level.id}</span> {level.name.toUpperCase()}
                    </div>
                    <div className={styles.meter}>
                        <div className={styles.meterFill} style={{ width: `${levelFill(level.id) * 100}%` }} />
                    </div>
                    <div className={styles.facts}>
                        {percent(levelFill(level.id))} conquered · {level.bots} {level.bots === 1 ? "bot" : "bots"}
                    </div>
                    <button
                        className={`${buttons.btn} ${buttons.primary} ${styles.play}`}
                        type="button"
                        onClick={play}
                        disabled={state === "locked"}
                        data-testid="globe-play"
                    >
                        <span className={buttons.text}>{state === "locked" ? `BEAT LEVEL ${level.id - 1}` : "PLAY"}</span>
                    </button>
                </div>
                <button type="button" className={styles.arrow} onClick={() => step(1)} disabled={selected >= LEVELS.length} data-testid="globe-next" aria-label="Next level">
                    ▶
                </button>
            </div>
        </div>
    );
}

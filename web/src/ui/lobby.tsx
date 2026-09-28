import { useRef } from "preact/hooks";
import { joinGame, lobbyPhase } from "../lobby";
import { MAX_NAME_LENGTH, playerName, setPlayerName } from "../names";
import { Logo } from "./logo";
import styles from "./lobby.module.css";
import buttons from "./buttons.module.css";

/** Start screen: logo, a name field and Play, over the game already running. */
export function Lobby() {
    const input = useRef<HTMLInputElement>(null);
    if (lobbyPhase.value !== "lobby") return null;

    function play(e: Event) {
        e.preventDefault();
        setPlayerName(input.current?.value ?? "");
        input.current?.blur();
        joinGame();
    }

    return (
        <div className={styles.backdrop} data-testid="lobby">
            <div className={styles.column}>
                <Logo />
                <form className={styles.form} onSubmit={play}>
                    <input
                        ref={input}
                        className={styles.name}
                        type="text"
                        placeholder="Your name"
                        defaultValue={playerName.value}
                        maxLength={MAX_NAME_LENGTH}
                        autoComplete="off"
                        enterKeyHint="go"
                        aria-label="Your name"
                        data-testid="lobby-name"
                    />
                    <button className={`${buttons.btn} ${buttons.play}`} type="submit" data-testid="lobby-play">
                        <span className={buttons.gloss} />
                        <span className={buttons.label}>PLAY</span>
                    </button>
                    <p className={styles.hint}>or press Enter</p>
                </form>
            </div>
        </div>
    );
}

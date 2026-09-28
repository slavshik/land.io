import { useRef } from "preact/hooks";
import { joinGame, lobbyPhase } from "../lobby";
import { MAX_NAME_LENGTH, playerName, setPlayerName } from "../names";
import styles from "./lobby.module.css";

/** Start screen: a name field and Play, over the game already running behind. */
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
            <form className={styles.card} onSubmit={play}>
                <h1 className={styles.title}>Paper.io</h1>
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
                <button className={styles.play} type="submit" data-testid="lobby-play">
                    Play
                </button>
            </form>
        </div>
    );
}

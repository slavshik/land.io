import { useRef } from "preact/hooks";
import { joinGame, lobbyPhase } from "./phase";
import { MAX_NAME_LENGTH, playerName, setPlayerName } from "../../core/identity/names";
import { Logo } from "./logo";
import { Star } from "../../shared/ui/star";
import { SkinSlider, WalletChip } from "../shop";
import { onlineAvailable, PlayOnlineButton, RanksButton } from "../online";
import styles from "./lobby.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** Start screen: the wallet, logo, the look picker, a name field and Play,
 *  over the globe's sky. */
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
            <WalletChip />
            <div className={styles.column}>
                <Logo />
                <SkinSlider />
                <form className={styles.form} onSubmit={play}>
                    <label className={styles.field}>
                        <span className={styles.sticker}>YOUR NAME</span>
                        <input
                            ref={input}
                            className={styles.name}
                            type="text"
                            defaultValue={playerName.value}
                            maxLength={MAX_NAME_LENGTH}
                            autoComplete="off"
                            enterKeyHint="go"
                            aria-label="Your name"
                            data-testid="lobby-name"
                        />
                    </label>
                    <button
                        className={`${buttons.btn} ${buttons.primary} ${styles.play}`}
                        type="submit"
                        data-testid="lobby-play"
                    >
                        <span className={buttons.text}>PLAY</span>
                        <Star points={14} color="var(--cyan)" spin className={styles.go} labelClass={styles.goLabel}>
                            GO!
                        </Star>
                    </button>
                    <p className={styles.hint}>PRESS ENTER</p>
                    {onlineAvailable() && (
                        <PlayOnlineButton beforeLeave={() => setPlayerName(input.current?.value ?? "")} />
                    )}
                    <RanksButton />
                </form>
            </div>
        </div>
    );
}

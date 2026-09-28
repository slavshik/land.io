import styles from "./logo.module.css";

const LETTERS = "Paper.io".split("");
const COLORS = ["#ff5a6e", "#ffd24a", "#2fe0a8", "#4fb4ff", "#c77dff", "#ffffff", "#ff8a3d", "#ff5a6e"];
const TILT = [-5, 4, -3, 5, -4, 0, 4, -5];

/** "Paper.io", one bouncing candy letter at a time. */
export function Logo() {
    return (
        <h1 className={styles.logo} aria-label="Paper.io">
            {LETTERS.map((ch, i) => (
                <span
                    key={i}
                    aria-hidden="true"
                    style={`color: ${COLORS[i]}; --r: ${TILT[i]}deg; animation-delay: ${i * 0.12}s`}
                >
                    {ch}
                </span>
            ))}
        </h1>
    );
}

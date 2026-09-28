import { humanScore } from "../collect-events";
import styles from "./score-chip.module.css";

/** The skull silhouette, 263 × 245, eye and nose holes cut out (evenodd). */
const SKULL_PATH = "M 48 17 L 32 28 L 18 43 L 8 61 L 3 75 L 0 90 L 0 123 L 5 141 L 11 154 L 26 175 L 38 186 L 66 204 L 66 221 L 68 230 L 72 239 L 77 243 L 84 244 L 90 241 L 98 226 L 103 238 L 112 244 L 123 239 L 129 226 L 133 236 L 140 243 L 151 242 L 155 238 L 161 226 L 164 235 L 170 242 L 177 244 L 181 243 L 185 240 L 190 231 L 193 205 L 217 191 L 240 170 L 248 159 L 258 138 L 262 121 L 262 91 L 258 70 L 248 47 L 234 30 L 216 17 L 199 9 L 165 1 L 98 1 L 74 6 Z M 130 130 L 133 130 L 137 134 L 150 154 L 151 159 L 146 166 L 139 165 L 130 158 L 123 164 L 118 166 L 113 165 L 110 161 L 111 151 L 115 145 Z M 179 74 L 188 72 L 204 77 L 216 87 L 225 101 L 230 115 L 231 132 L 227 142 L 217 151 L 206 155 L 191 154 L 183 149 L 176 142 L 166 125 L 162 111 L 163 93 L 167 84 Z M 84 72 L 94 77 L 103 90 L 105 99 L 105 109 L 103 118 L 93 138 L 81 150 L 72 154 L 59 154 L 47 149 L 39 141 L 36 134 L 36 117 L 42 99 L 50 87 L 63 76 L 73 72 Z";

/**
 * Top-left: the points this life has collected. Rerenders only when the
 * score changes; the number is keyed on it so each pickup replays the bump.
 */
export function ScoreChip() {
    const score = humanScore.value;
    return (
        <div className={styles.chip} data-testid="score">
            <svg className={styles.icon} viewBox="0 0 263 245" aria-hidden="true">
                <path d={SKULL_PATH} fill-rule="evenodd" />
            </svg>
            <span key={score} className={score > 0 ? styles.bump : styles.value}>
                {score}
            </span>
        </div>
    );
}

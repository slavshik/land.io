import styles from "./logo.module.css";

/** "PAPER.IO" in misregistered print, bobbing. */
export function Logo() {
    return (
        <div className={styles.wrap}>
            <h1 className={styles.logo}>PAPER.IO</h1>
        </div>
    );
}

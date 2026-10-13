import styles from "./logo.module.css";

/** "LAND.IO" in misregistered print, bobbing. */
export function Logo() {
    return (
        <div className={styles.wrap}>
            <h1 className={styles.logo}>LAND.IO</h1>
        </div>
    );
}

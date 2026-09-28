import type { ComponentChildren } from "preact";
import styles from "./star.module.css";

/**
 * A comic starburst. A clip-path cannot take a border, so it is layers: an ink
 * shadow offset down-right, an ink copy 3px larger as the outline, the fill,
 * then the label. `className` sizes and places it.
 */
export function Star({
    points = 14,
    color,
    spin = false,
    shadow = true,
    className = "",
    labelClass = "",
    children
}: {
    points?: 10 | 14;
    color: string;
    spin?: boolean;
    shadow?: boolean;
    className?: string;
    labelClass?: string;
    children?: ComponentChildren;
}) {
    const cls = [styles.star, points === 10 ? styles.ten : "", spin ? styles.spin : "", className].join(" ");
    return (
        <div className={cls} style={`--c: ${color}`} aria-hidden="true">
            {shadow && <i className={styles.shadow} />}
            <i className={styles.ink} />
            <i className={styles.fill} />
            {children !== undefined && <span className={`${styles.label} ${labelClass}`}>{children}</span>}
        </div>
    );
}

export { styles as starStyles };

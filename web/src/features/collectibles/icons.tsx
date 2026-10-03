import { SKULL_PATH } from "./skull-path";

/** A five-pointed star in a 32 × 32 box, for the coin icon. */
const STAR = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? 8 : 3.4;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(16 + Math.cos(a) * r).toFixed(2)},${(16.5 + Math.sin(a) * r).toFixed(2)}`;
}).join(" ");

/** The coin as the HUD draws it: the 3D coin's face. */
export function CoinIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="16" fill="#e39b00" />
            <circle cx="16" cy="16" r="12.8" fill="#ffd400" />
            <polygon points={STAR} fill="#e39b00" />
        </svg>
    );
}

/** The skull, filled with the current `fill`. */
export function SkullIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 263 245" aria-hidden="true">
            <path d={SKULL_PATH} fill-rule="evenodd" />
        </svg>
    );
}

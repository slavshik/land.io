import { useEffect, useRef } from "preact/hooks";
import { P, PLAYER_HEADER } from "../frame-layout";
import { botName, displayName } from "../names";
import { worldToScreen } from "./world-to-screen";
import styles from "./name-tags.module.css";

/**
 * A name bubble over every living player.
 *
 * The render loop moves them each frame (`updateNameTags`), so they are plain
 * DOM owned here rather than Preact state: a rerender per frame is what the
 * overlay must not do. Tags are pooled by header index and only rewritten when
 * their text or colour changes; moving one is a compositor-only transform.
 */
interface Tag {
    el: HTMLDivElement;
    name: string;
    color: number;
    shown: boolean;
}

/** How far a tag's bottom sits above the cube's projected centre. */
const TAG_LIFT = "calc(-100% - 22px)";

let container: HTMLDivElement | null = null;
const tags: Tag[] = [];

function tagAt(i: number): Tag | null {
    if (!container) return null;
    while (tags.length <= i) {
        const el = document.createElement("div");
        el.className = styles.tag;
        el.style.display = "none";
        container.appendChild(el);
        tags.push({ el, name: "", color: -1, shown: false });
    }
    return tags[i];
}

function hide(tag: Tag) {
    if (!tag.shown) return;
    tag.el.style.display = "none";
    tag.shown = false;
}

/** Place every tag over its player. Call after the camera has moved. */
export function updateNameTags(headers: Float32Array, pCount: number) {
    if (!container) return;
    for (let i = 0; i < pCount; i++) {
        const tag = tagAt(i);
        if (!tag) return;
        const h = i * PLAYER_HEADER;
        const pos = headers[h + P.alive] > 0 ? worldToScreen(headers[h + P.x], headers[h + P.y]) : null;
        if (!pos) {
            hide(tag);
            continue;
        }
        const name = i === 0 ? displayName() : botName(headers[h + P.id]);
        if (name !== tag.name) {
            tag.el.textContent = name;
            tag.name = name;
        }
        const color = headers[h + P.color];
        if (color !== tag.color) {
            tag.el.style.setProperty("--tag-color", `#${color.toString(16).padStart(6, "0")}`);
            tag.color = color;
        }
        // To the point over the cube, then centred and lifted clear of it.
        tag.el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) translate(-50%, ${TAG_LIFT})`;
        if (!tag.shown) {
            tag.el.style.display = "";
            tag.shown = true;
        }
    }
    for (let i = pCount; i < tags.length; i++) hide(tags[i]);
}

export function NameTags() {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        container = ref.current;
        return () => {
            container = null;
            tags.length = 0;
        };
    }, []);
    return <div ref={ref} className={styles.container} data-testid="name-tags" />;
}

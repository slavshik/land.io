import { useEffect, useRef } from "preact/hooks";
import { P, PLAYER_HEADER } from "../frame-layout";
import { leaderId } from "../leaderboard";
import { botName, displayName } from "../names";
import { darken, hex } from "./candy-color";
import { worldToScreen } from "./world-to-screen";
import styles from "./name-tags.module.css";

/**
 * A candy name bubble over every living player, with a crown on the leader.
 *
 * The render loop moves them each frame (`updateNameTags`), so they are plain
 * DOM owned here rather than Preact state: a rerender per frame is what the
 * overlay must not do. Tags are pooled by header index and only rewritten when
 * their text, colour or crown changes; moving one is a compositor-only
 * transform on the outer element, while the inner one bobs in CSS.
 */
interface Tag {
    el: HTMLDivElement;
    text: HTMLSpanElement;
    crown: HTMLDivElement;
    name: string;
    color: number;
    you: boolean;
    crowned: boolean;
    shown: boolean;
}

/** How far a tag's tail tip sits above the cube's projected centre, px. */
const TAG_LIFT = 12;
/** Bob period (matches the CSS), for spreading tags out of step. */
const BOB_S = 2.2;

let container: HTMLDivElement | null = null;
const tags: Tag[] = [];

function div(className: string, parent: HTMLElement): HTMLDivElement {
    const el = document.createElement("div");
    el.className = className;
    parent.appendChild(el);
    return el;
}

function tagAt(i: number): Tag | null {
    if (!container) return null;
    while (tags.length <= i) {
        const el = div(styles.anchor, container);
        el.style.display = "none";
        el.dataset.testid = "name-tag";
        const tag = div(styles.tag, el);
        // Out of step with its neighbours, so the field does not bob as one.
        tag.style.animationDelay = `${-((tags.length * 0.37) % BOB_S)}s`;
        const crown = div(styles.crown, tag);
        crown.style.display = "none";
        const pill = div(styles.pill, tag);
        div(styles.gloss, pill);
        const text = document.createElement("span");
        text.className = styles.text;
        pill.appendChild(text);
        div(styles.tail, tag);
        tags.push({ el, text, crown, name: "", color: -1, you: false, crowned: false, shown: false });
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
    const leader = leaderId.value;
    for (let i = 0; i < pCount; i++) {
        const tag = tagAt(i);
        if (!tag) return;
        const h = i * PLAYER_HEADER;
        const pos = headers[h + P.alive] > 0 ? worldToScreen(headers[h + P.x], headers[h + P.y]) : null;
        if (!pos) {
            hide(tag);
            continue;
        }
        const id = headers[h + P.id];
        const you = i === 0;
        const name = you ? displayName() : botName(id);
        if (name !== tag.name) {
            tag.text.textContent = name;
            tag.name = name;
        }
        if (you !== tag.you) {
            tag.el.classList.toggle(styles.you, you);
            tag.you = you;
        }
        const color = headers[h + P.color];
        if (color !== tag.color) {
            tag.el.style.setProperty("--c", hex(color));
            tag.el.style.setProperty("--c-dk", hex(darken(color)));
            tag.color = color;
        }
        const crowned = id === leader;
        if (crowned !== tag.crowned) {
            tag.crown.style.display = crowned ? "" : "none";
            tag.crowned = crowned;
        }
        tag.el.style.transform = `translate3d(${pos.x}px, ${pos.y - TAG_LIFT}px, 0) translate(-50%, -100%)`;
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

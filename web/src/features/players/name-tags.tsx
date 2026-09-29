import { useEffect, useRef } from "preact/hooks";
import { P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { leaderId } from "../leaderboard";
import { botName, displayName } from "../../core/identity/names";
import { hex } from "../../shared/lib/hex-color";
import { starStyles } from "../../shared/ui/star";
import { worldToScreen } from "../../core/scene/world-to-screen";
import styles from "./name-tags.module.css";

/**
 * A black print label over every living player, with a spinning "1" star on
 * the leader.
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
    star: HTMLDivElement;
    name: string;
    color: number;
    you: boolean;
    crowned: boolean;
    shown: boolean;
}

/** How far a tag's pointer tip sits above the cube's projected centre, px. */
const TAG_LIFT = 12;
/** Bob period (matches the CSS), for spreading tags out of step. */
const BOB_S = 2;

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
        const label = div(styles.label, tag);
        // The leader's star: the same layered starburst as `<Star>`, built by hand.
        const star = div(`${starStyles.star} ${starStyles.ten} ${starStyles.spin} ${styles.star}`, label);
        star.style.display = "none";
        for (const layer of [starStyles.ink, starStyles.fill]) {
            const i = document.createElement("i");
            i.className = layer;
            star.appendChild(i);
        }
        const one = document.createElement("span");
        // The "1" is CSS content, so the tag's text stays just the name.
        one.className = `${starStyles.label} ${styles.starLabel}`;
        star.appendChild(one);
        const text = document.createElement("span");
        label.appendChild(text);
        div(styles.point, tag);
        tags.push({ el, text, star, name: "", color: -1, you: false, crowned: false, shown: false });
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
            tag.color = color;
        }
        const crowned = id === leader;
        if (crowned !== tag.crowned) {
            tag.star.style.display = crowned ? "" : "none";
            tag.el.classList.toggle(styles.crowned, crowned);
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

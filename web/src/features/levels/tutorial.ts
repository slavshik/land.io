import { signal } from "@preact/signals";

/**
 * Level 1's hints, one at a time: steer, leave your land, come back to claim
 * it, then the goal. Each step ends when the human has done it.
 */
export type TutorialStep = "steer" | "leave" | "return" | "goal" | "done";

/** What the human is doing, from input and frames. */
export interface TutorialInput {
    steered: boolean;
    /** It is outside its land, drawing a trail. */
    trail: boolean;
    /** A capture landed this frame. */
    captured: boolean;
}

/** The step after `step`, given what the human just did. `goal` ends on a
 *  timer, not here. */
export function nextStep(step: TutorialStep, { steered, trail, captured }: TutorialInput): TutorialStep {
    if (step === "steer") return steered ? (trail ? "return" : "leave") : "steer";
    if (step === "leave" || step === "return") return captured ? "goal" : trail ? "return" : "leave";
    return step;
}

/** How long the goal hint stays up. */
const GOAL_MS = 3500;

/** The hint on screen, or null outside a tutorial level. */
export const tutorialStep = signal<TutorialStep | null>(null);

let goalTimer: ReturnType<typeof setTimeout> | undefined;

function advance(input: TutorialInput) {
    const step = tutorialStep.peek();
    if (!step) return;
    const next = nextStep(step, input);
    if (next === step) return;
    tutorialStep.value = next;
    if (next === "goal") {
        clearTimeout(goalTimer);
        goalTimer = setTimeout(() => {
            if (tutorialStep.peek() === "goal") tutorialStep.value = "done";
        }, GOAL_MS);
    }
}

export function startTutorial(on: boolean) {
    clearTimeout(goalTimer);
    tutorialStep.value = on ? "steer" : null;
}

/** The human steered: from the joystick or keys. */
export function noteSteer() {
    if (tutorialStep.peek() === "steer") advance({ steered: true, trail: false, captured: false });
}

/** A frame of the living human: its trail length and capture gain. */
export function noteTutorialFrame(trailLen: number, captureShare: number) {
    const step = tutorialStep.peek();
    if (step === "leave" || step === "return") advance({ steered: true, trail: trailLen > 0, captured: captureShare > 0 });
}

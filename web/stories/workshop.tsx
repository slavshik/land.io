import { createContext, type ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";

/** Story-only context: connect the future i18n/audio providers here. */
export const WorkshopEnvironment = createContext({ locale: "en", sound: "muted" });

export function Workshop({
    children,
    locale,
    sound,
    motion
}: {
    children: ComponentChildren;
    locale: string;
    sound: string;
    motion: string;
}) {
    useEffect(() => {
        const html = document.documentElement;
        const old = { lang: html.lang, dir: html.dir };
        html.lang = locale;
        html.dir = locale === "ar" ? "rtl" : "ltr";
        return () => {
            html.lang = old.lang;
            html.dir = old.dir;
        };
    }, [locale]);
    useEffect(() => {
        // Web Animations includes CSS animations and transitions, plus the clouds.
        // Poll for newly created animations without affecting the game sources.
        const update = () => {
            for (const animation of document.getAnimations()) {
                animation.updatePlaybackRate(motion === "slow" ? 0.25 : 1);
                if (motion === "paused") animation.pause();
                else if (animation.playState === "paused") animation.play();
            }
        };
        update();
        const timer = setInterval(update, 100);
        return () => clearInterval(timer);
    }, [motion]);
    return (
        <WorkshopEnvironment.Provider value={{ locale, sound }}>
            <div id="ui">{children}</div>
        </WorkshopEnvironment.Provider>
    );
}

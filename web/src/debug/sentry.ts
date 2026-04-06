import * as Sentry from "@sentry/browser";

export function initSentry() {
    Sentry.init({
        dsn: "https://5afbc104e6bb120512e3b15ddfc8e92c@o4511122865520640.ingest.de.sentry.io/4511122867159120",
        sendDefaultPii: true,
    });
}

/**
 * Firebase project baked in by Vite's `define` from the `FIREBASE_*` build
 * variables (or `web/.env.local`), or null when none is set. `emulator` points
 * the SDK at a local Firebase Emulator instead (ADR 122).
 */
interface FirebaseConfig {
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId: string;
    emulator: boolean;
}
declare const __FIREBASE__: FirebaseConfig | null;

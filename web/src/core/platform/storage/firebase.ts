import { initializeApp } from "firebase/app";
import { connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, signInAnonymously } from "firebase/auth";
import {
    connectFirestoreEmulator,
    doc,
    getDoc,
    initializeFirestore,
    onSnapshot,
    persistentLocalCache,
    persistentMultipleTabManager,
    serverTimestamp,
    setDoc,
    type DocumentReference
} from "firebase/firestore";
import { readAllLocal } from "./local";
import { seedValues, storedValues } from "./seed";
import type { StorageKey, StorageProvider } from "./types";

/**
 * Firestore, one document per player at `users/{uid}`. The uid comes from
 * anonymous sign-in, which Firebase keeps in IndexedDB: the same player in
 * every tab of this browser profile, a new one in another browser or after
 * site data is cleared (ADR 122). Loaded as its own chunk, only when chosen.
 */
export function createFirebaseProvider(config: FirebaseConfig): StorageProvider {
    const app = initializeApp(config.emulator ? { apiKey: "demo", projectId: config.projectId } : config);
    const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
    const db = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
    if (config.emulator) {
        const host = location.hostname;
        connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
        connectFirestoreEmulator(db, host, 8080);
    }

    const signedIn = signInAnonymously(auth);
    const ready: Promise<DocumentReference> = signedIn.then(cred => doc(db, "users", cred.user.uid));

    return {
        name: "firebase",
        async load() {
            const ref = await ready;
            const snap = await getDoc(ref);
            const { values, upload } = seedValues(snap.exists() ? snap.data() : null, readAllLocal());
            if (upload) await setDoc(ref, { ...upload, updatedAt: serverTimestamp() }, { merge: true });
            return values;
        },
        save(key, raw) {
            ready
                .then(ref => setDoc(ref, { [key]: raw, updatedAt: serverTimestamp() }, { merge: true }))
                .catch(error => console.warn(`[storage] firebase save ${key} failed`, error));
        },
        async idToken() {
            await signedIn;
            return (await auth.currentUser?.getIdToken()) ?? null;
        },
        subscribe(onChange) {
            ready
                .then(ref =>
                    onSnapshot(ref, snap => {
                        // Our own writes echo back first as pending; skip them.
                        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
                        for (const [key, raw] of Object.entries(storedValues(snap.data())))
                            onChange(key as StorageKey, raw);
                    })
                )
                .catch(error => console.warn("[storage] firebase subscribe failed", error));
        }
    };
}

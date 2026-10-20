import { initializeApp } from "firebase/app";
import {
    connectAuthEmulator,
    GoogleAuthProvider,
    indexedDBLocalPersistence,
    initializeAuth,
    linkWithPopup,
    OAuthProvider,
    onAuthStateChanged,
    signInAnonymously,
    signInWithCredential,
    signOut,
    type AuthProvider,
    type User
} from "firebase/auth";
import {
    collection,
    connectFirestoreEmulator,
    doc,
    getDoc,
    getDocs,
    limit,
    orderBy,
    query,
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
import type { Account, SignInMethod, StorageKey, StorageProvider } from "./types";

function accountOf(user: User | null): Account | null {
    if (!user) return null;
    return {
        uid: user.uid,
        anonymous: user.isAnonymous,
        name: user.displayName,
        providers: user.providerData.map(p => p.providerId)
    };
}

function providerFor(method: SignInMethod): AuthProvider {
    if (method === "google") return new GoogleAuthProvider();
    const apple = new OAuthProvider("apple.com");
    apple.addScope("name");
    return apple;
}

function errorCode(error: unknown): string {
    return typeof error === "object" && error && "code" in error ? String(error.code) : "";
}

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
        account: {
            current: () => accountOf(auth.currentUser),
            onChange: fn => onAuthStateChanged(auth, user => fn(accountOf(user))),
            async link(method) {
                await signedIn;
                const user = auth.currentUser;
                if (!user) throw new Error("not signed in");
                const provider = providerFor(method);
                try {
                    await linkWithPopup(user, provider);
                    return "linked";
                } catch (error) {
                    // That sign-in already belongs to a player: become them.
                    // This browser's anonymous player is left behind.
                    if (errorCode(error) !== "auth/credential-already-in-use") throw error;
                    const credential =
                        method === "google"
                            ? GoogleAuthProvider.credentialFromError(error as never)
                            : OAuthProvider.credentialFromError(error as never);
                    if (!credential) throw error;
                    await signInWithCredential(auth, credential);
                    return "switched";
                }
            },
            async signOut() {
                await signOut(auth);
                await signInAnonymously(auth);
            }
        },
        async grades() {
            const cred = await signedIn;
            const snap = await getDoc(doc(db, "grades", cred.user.uid));
            if (!snap.exists()) return null;
            const d = snap.data();
            return { xp: Number(d.xp ?? 0), mmr: Number(d.mmr ?? 1000), season: Number(d.season ?? 0) };
        },
        async standings(season, top) {
            const q = query(collection(db, "seasons", String(season), "players"), orderBy("mmr", "desc"), limit(top));
            const snap = await getDocs(q);
            return snap.docs.map(d => {
                const v = d.data();
                return {
                    uid: d.id,
                    name: String(v.name ?? "player"),
                    mmr: Number(v.mmr ?? 0),
                    league: String(v.league ?? "bronze"),
                    xp: Number(v.xp ?? 0)
                };
            });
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

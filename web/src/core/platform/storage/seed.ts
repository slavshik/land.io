import { STORAGE_KEYS, type StoredValues } from "./types";

/** The string fields of a stored document that are ours. */
export function storedValues(data: Record<string, unknown> | null | undefined): StoredValues {
    const values: StoredValues = {};
    for (const key of STORAGE_KEYS) {
        const raw = data?.[key];
        if (typeof raw === "string") values[key] = raw;
    }
    return values;
}

/**
 * What a cloud provider starts from. A player it has never seen brings this
 * browser's data along (and it is uploaded once); one it knows keeps the
 * cloud copy, which is the newer.
 */
export function seedValues(
    remote: Record<string, unknown> | null,
    local: StoredValues
): { values: StoredValues; upload: StoredValues | null } {
    if (remote) return { values: storedValues(remote), upload: null };
    return { values: local, upload: Object.keys(local).length ? local : null };
}

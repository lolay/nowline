// The deterministic zip.
//
// Spec: specs/pptx-export.md § Design > Packaging > Zip. fflate encodes an
// entry's `mtime` into a DOS time with *local-time* getters, so a UTC `Date`
// gives different bytes in different time zones. The date is therefore built
// with the local constructor, at noon (local midnight does not exist on some
// zones' DST days), from the UTC calendar date of `generated`: one hash in
// every time zone.

import { zipSync } from 'fflate';

export function zipParts(
    parts: Readonly<Record<string, string | Uint8Array>>,
    generated: Date,
): Uint8Array {
    const encoder = new TextEncoder();
    // Entry order is insertion order into the object `zipSync` receives.
    const entries: Record<string, Uint8Array> = {};
    for (const [path, data] of Object.entries(parts)) {
        entries[path] = typeof data === 'string' ? encoder.encode(data) : data;
    }
    const mtime = new Date(
        generated.getUTCFullYear(),
        generated.getUTCMonth(),
        generated.getUTCDate(),
        12,
        0,
        0,
    );
    return zipSync(entries, { level: 6, mtime, os: 0, attrs: 0 });
}

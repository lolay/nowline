// The in-chat preview mounts from the tool's arguments, then reconciles with the
// tool's result. The result can differ from the arguments in anything the
// server resolves (the config file's theme, width, now-line, non-working
// display and window, or the `source` a `path:` named), so the entry remounts
// when any of those differs. The entry runs in an iframe and can't be imported
// here; the comparison it relies on lives in `ui/payload.ts`.

import { describe, expect, it } from 'vitest';
import {
    needsRemount,
    PREVIEW_MOUNT_FIELDS,
    type PreviewPayload,
    parsePreviewFromArguments,
    parsePreviewFromContent,
} from '../src/ui/payload.js';

const SOURCE = 'nowline v1\n\nroadmap r "R" start:2026-01-05\n';

/** A result as the server sends it: the lean payload in a text block. */
function result(fields: Record<string, unknown>) {
    return parsePreviewFromContent([
        {
            type: 'text',
            text: JSON.stringify({ kind: 'nowline.preview', source: SOURCE, ...fields }),
        },
    ]) as PreviewPayload;
}

describe('in-chat preview remount', () => {
    it('mounts when nothing is mounted yet', () => {
        expect(needsRemount(undefined, result({}))).toBe(true);
    });

    it('does not remount for a result equal to the input it mounted from', () => {
        const input = parsePreviewFromArguments({
            source: SOURCE,
            theme: 'dark',
            width: 900,
            now: '2026-02-01',
            nonWorking: 'show',
            until: '2026-03-15',
        }) as PreviewPayload;
        const same = result({
            theme: 'dark',
            width: 900,
            now: '2026-02-01',
            nonWorking: 'show',
            locale: 'en-US',
            until: '2026-03-15',
        });
        expect(needsRemount(input, same)).toBe(false);
    });

    it("remounts with the config file's theme and width that the arguments didn't carry", () => {
        const input = parsePreviewFromArguments({ source: SOURCE }) as PreviewPayload;
        const resolved = result({ theme: 'dark', width: 1200, locale: 'en-US' });
        expect(needsRemount(input, resolved)).toBe(true);
        // Once remounted from the result, a repeat of it is not another remount.
        expect(
            needsRemount(resolved, result({ theme: 'dark', width: 1200, locale: 'en-US' })),
        ).toBe(false);
    });

    it.each([
        ['source', { source: `${SOURCE}\n` }],
        ['theme', { theme: 'dark' }],
        ['now', { now: '2026-02-01' }],
        ['width', { width: 800 }],
        ['nonWorking', { nonWorking: 'hide' }],
        ['locale', { locale: 'de-DE' }],
        ['from', { from: '2026-02-16' }],
        ['until', { until: '2026-03-15' }],
    ])('remounts when only %s differs', (_field, change) => {
        const mounted = result({ locale: 'en-US' });
        const next = { ...mounted, ...change } as PreviewPayload;
        expect(needsRemount(mounted, next)).toBe(true);
    });

    it('compares exactly the fields the result carries', () => {
        // Every key a full result has, bar its `kind` tag, is compared. Adding a
        // field to the result without adding it to the list fails here.
        const full = {
            kind: 'nowline.preview',
            source: SOURCE,
            theme: 'dark',
            now: '2026-02-01',
            width: 900,
            nonWorking: 'show',
            locale: 'en-US',
            from: '2026-02-16',
            until: '2026-03-15',
        };
        expect([...PREVIEW_MOUNT_FIELDS].sort()).toEqual(
            Object.keys(full)
                .filter((k) => k !== 'kind')
                .sort(),
        );
    });
});

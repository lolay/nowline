// The in-chat preview's From and Until rows (specs/render-from.md D10): the
// tool's arguments are the rows' baseline, and a reader's choice in the More
// menu replaces them in the renders the app starts itself. The app's entry
// runs in an iframe, so the mapping it relies on is checked here: the payload
// helpers (`ui/payload.ts`) into the bounds the shell shows
// (`@nowline/preview-shell`), and back into the dates a render takes.

import { dateToWindowBound, windowBoundToDate } from '@nowline/preview-shell';
import { describe, expect, it } from 'vitest';
import { parsePreviewFromArguments, toFromDate, toUntilDate } from '../src/ui/payload.js';

const SOURCE = 'nowline v1\n\nroadmap r "R" start:2026-01-05\n';

/** The bound the shell shows for a payload's window (what the controller seeds it with). */
function baselineOf(from: string | undefined, until: string | undefined) {
    return {
        from: dateToWindowBound(toFromDate(from)),
        until: dateToWindowBound(toUntilDate(until)),
    };
}

describe('in-chat preview window', () => {
    it("shows the tool's from and until as the rows' baseline", () => {
        const payload = parsePreviewFromArguments({
            source: SOURCE,
            from: '2026-02-16',
            until: '2026-03-15',
        });
        expect(payload).toBeDefined();
        expect(baselineOf(payload?.from, payload?.until)).toEqual({
            from: '2026-02-16',
            until: '2026-03-15',
        });
    });

    it('shows no bound for an omitted, cleared or malformed argument', () => {
        for (const args of [{}, { from: '-', until: '-' }, { from: 'soon', until: '2026-3-1' }]) {
            const payload = parsePreviewFromArguments({ source: SOURCE, ...args });
            expect(baselineOf(payload?.from, payload?.until)).toEqual({ from: null, until: null });
        }
    });

    it("an override replaces the argument's date, and Clear takes it away", () => {
        const payload = parsePreviewFromArguments({
            source: SOURCE,
            from: '2026-02-16',
            until: '2026-03-15',
        });
        // What a render takes for a bound: the baseline's Date, or the reader's.
        const baselineFrom = toFromDate(payload?.from);
        expect(baselineFrom?.toISOString()).toBe('2026-02-16T00:00:00.000Z');
        expect(windowBoundToDate('2026-02-20')?.toISOString()).toBe('2026-02-20T00:00:00.000Z');
        // A cleared row is an explicit null: no bound, though the argument had one.
        expect(windowBoundToDate(null)).toBeUndefined();
        expect(toUntilDate(payload?.until)).toBeDefined();
    });
});

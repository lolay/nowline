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
        // `from` comes with the result payload, the server's checked one.
        const payload = {
            source: SOURCE,
            from: '2026-02-16',
            until: '2026-03-15',
        };
        expect(baselineOf(payload.from, payload.until)).toEqual({
            from: '2026-02-16',
            until: '2026-03-15',
        });
        expect(parsePreviewFromArguments({ source: SOURCE, until: '2026-03-15' })?.until).toBe(
            '2026-03-15',
        );
    });

    it('shows no bound for an omitted, cleared or malformed argument', () => {
        for (const args of [{}, { from: '-', until: '-' }, { until: '2026-3-1' }]) {
            const payload = parsePreviewFromArguments({ source: SOURCE, ...args });
            expect(baselineOf(payload?.from, payload?.until)).toEqual({ from: null, until: null });
        }
    });

    it('does not mount from a tool call that asks for a start bound', () => {
        // Only the server knows the roadmap's end, so a `from` after it (or
        // after `until`) is refused there; the preview waits for the result
        // instead of drawing an error beside a refused call.
        for (const from of ['2030-01-01', '2026-03-16', 'soon']) {
            expect(
                parsePreviewFromArguments({ source: SOURCE, from, until: '2026-03-15' }),
            ).toBeUndefined();
        }
        expect(parsePreviewFromArguments({ source: SOURCE })).toBeDefined();
        expect(parsePreviewFromArguments({ source: SOURCE, from: '-' })).toBeDefined();
    });

    it('reads the start bound and the cutoff through separate functions', () => {
        expect(toFromDate).not.toBe(toUntilDate);
        for (const raw of ['2026-02-16', '2026-02-30', '2026-2-16', 'soon', '', undefined, 5]) {
            expect(toFromDate(raw)?.toISOString()).toBe(toUntilDate(raw)?.toISOString());
        }
        expect(toFromDate('2026-02-16')?.toISOString()).toBe('2026-02-16T00:00:00.000Z');
    });

    it("an override replaces the argument's date, and Clear takes it away", () => {
        const payload = { from: '2026-02-16', until: '2026-03-15' };
        // What a render takes for a bound: the baseline's Date, or the reader's.
        const baselineFrom = toFromDate(payload.from);
        expect(baselineFrom?.toISOString()).toBe('2026-02-16T00:00:00.000Z');
        expect(windowBoundToDate('2026-02-20')?.toISOString()).toBe('2026-02-20T00:00:00.000Z');
        // A cleared row is an explicit null: no bound, though the argument had one.
        expect(windowBoundToDate(null)).toBeUndefined();
        expect(toUntilDate(payload.until)).toBeDefined();
    });
});

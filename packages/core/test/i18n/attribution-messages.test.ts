// NL.I1009: `attribution-position` named a slot with no room for the "Powered
// by nowline" mark, so it draws at the bottom (specs/rendering.md § Attribution).
// en-US is asserted verbatim; fr follows the U+00A0 convention of messages.fr.ts.

import { describe, expect, it } from 'vitest';
import { ALL_CODES, type MessageCode } from '../../src/i18n/codes.js';
import { type MessageArgs, tr } from '../../src/i18n/index.js';

const en = <K extends MessageCode>(code: K, ...args: MessageArgs<K>) => tr('en-US', code, ...args);
const fr = <K extends MessageCode>(code: K, ...args: MessageArgs<K>) => tr('fr', code, ...args);

describe('NL.I1009', () => {
    it('is registered', () => {
        expect(ALL_CODES).toContain('NL.I1009');
    });

    it('swimlane, on a single page export', () => {
        expect(en('NL.I1009', { slot: 'swimlane' })).toBe(
            `attribution-position: swimlane has no room under the last swimlane's tab; the "Powered by nowline" mark draws at the bottom instead.`,
        );
    });

    it('header, with no card', () => {
        expect(en('NL.I1009', { slot: 'header' })).toBe(
            'attribution-position: header has no room: the roadmap has no header card and the top-left corner is too small; the "Powered by nowline" mark draws at the bottom instead.',
        );
    });

    it.each([
        [[2], 'page 2'],
        [[2, 5], 'pages 2 and 5'],
        [[2, 5, 7], 'pages 2, 5 and 7'],
    ])('swimlane, paged: %j', (pages, words) => {
        expect(en('NL.I1009', { slot: 'swimlane', pages })).toBe(
            `attribution-position: swimlane has no room in the last swimlane on ${words}; the "Powered by nowline" mark draws at the bottom of every page.`,
        );
    });

    it('French: guillemets, U+00A0 before the colon and the semicolon', () => {
        for (const args of [
            { slot: 'swimlane' as const },
            { slot: 'header' as const },
            { slot: 'swimlane' as const, pages: [2, 5] },
        ]) {
            const text = fr('NL.I1009', args);
            expect(text).toContain('attribution-position\u00A0: ');
            expect(text).toContain('\u00A0; ');
            expect(text).toContain('«\u00A0Powered by nowline\u00A0»');
        }
        expect(fr('NL.I1009', { slot: 'swimlane', pages: [2, 5] })).toContain('des pages 2 et 5');
        expect(fr('NL.I1009', { slot: 'swimlane', pages: [2] })).toContain('de la page 2');
    });

    it('fr-CA and fr-FR inherit the fr message', () => {
        const args = { slot: 'header' as const };
        expect(tr('fr-CA', 'NL.I1009', args)).toBe(fr('NL.I1009', args));
        expect(tr('fr-FR', 'NL.I1009', args)).toBe(fr('NL.I1009', args));
    });
});

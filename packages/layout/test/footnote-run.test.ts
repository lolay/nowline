// The footnote number run every host draws (specs/rendering.md § Footnotes).

import { describe, expect, it } from 'vitest';
import { collapsedFootnoteRunText, fitFootnoteRun, footnoteRunText } from '../src/footnote-run.js';
import { footnoteNumbersOn } from '../src/layout-context.js';

describe('footnote run', () => {
    it('is in integer order, whatever order it is given', () => {
        expect(footnoteRunText([4, 2])).toBe('2,4');
        // Numeric, not lexical: 10 sorts after 2.
        expect(footnoteRunText([10, 2])).toBe('2,10');
        expect(collapsedFootnoteRunText([11, 3, 7])).toBe('3 +2');
    });

    it("collects an entity's numbers in integer order", () => {
        const numbers = footnoteNumbersOn('x', {
            footnoteIndex: new Map([
                ['late', 10],
                ['early', 2],
                ['other', 4],
            ]),
            footnoteHosts: new Map([
                ['late', ['x']],
                ['early', ['x', 'y']],
                ['other', ['y']],
            ]),
        });
        expect(numbers).toEqual([2, 10]);
    });

    it('fits the full run, else the collapsed one, else nothing', () => {
        const charW = 10 * 0.58;
        expect(fitFootnoteRun([1, 2], 10, 3 * charW)?.text).toBe('1,2');
        expect(fitFootnoteRun([1, 2, 3, 4], 10, 4 * charW)?.text).toBe('1 +3');
        expect(fitFootnoteRun([1, 2, 3, 4], 10, 3 * charW)).toBeUndefined();
        expect(fitFootnoteRun([], 10, 100)).toBeUndefined();
    });
});

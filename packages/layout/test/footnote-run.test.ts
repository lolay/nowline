// The footnote number run every host draws (specs/rendering.md § Footnotes).

import { FOOTNOTE_NUMBERS_SHOWN_MAX } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { FOOTNOTE_RUN_MAX_NUMBERS, footnoteRun, footnoteRunText } from '../src/footnote-run.js';
import { footnoteNumbersOn } from '../src/layout-context.js';

describe('footnote run', () => {
    it('is in integer order, whatever order it is given', () => {
        expect(footnoteRunText([4, 2])).toBe('2,4');
        // Numeric, not lexical: 10 sorts after 2.
        expect(footnoteRunText([10, 2])).toBe('2,10');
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

    it('shows up to three numbers in full', () => {
        expect(footnoteRunText([3, 1, 2])).toBe('1,2,3');
        expect(footnoteRunText([12, 13, 14])).toBe('12,13,14');
        expect(footnoteRun([1, 2, 3], 10)).toMatchObject({ text: '1,2,3', truncated: false });
    });

    it('truncates past three to the first two and "+", contiguous or not', () => {
        expect(footnoteRunText([1, 2, 3, 4])).toBe('1,2,+');
        expect(footnoteRunText([15, 9, 4, 1])).toBe('1,4,+');
        const run = footnoteRun([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 10);
        expect(run).toMatchObject({ text: '1,2,+', truncated: true });
        expect(run?.width).toBeCloseTo(5 * 10 * 0.58, 10);
    });

    it('truncates at the count NL.W0706 warns at', () => {
        expect(FOOTNOTE_RUN_MAX_NUMBERS).toBe(FOOTNOTE_NUMBERS_SHOWN_MAX);
    });

    it('is undefined without numbers', () => {
        expect(footnoteRun([], 10)).toBeUndefined();
    });
});

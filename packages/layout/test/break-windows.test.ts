import { describe, expect, it } from 'vitest';
import {
    type BreakAxis,
    type BreakInput,
    type ResolveBreaksInput,
    resolveBreaks,
} from '../src/break-windows.js';

// A plain axis: 1 unit = 1 day, and work and time are the same thing.
const axis: BreakAxis = {
    advance: (from, amount) => from + amount,
    workBetween: (from, to) => to - from,
};

const run = (work: number, breaks: BreakInput[], rest: Partial<ResolveBreaksInput> = {}) =>
    resolveBreaks({ start: 0, work, breaks, ...rest }, axis);

const spans = (r: ReturnType<typeof run>) => r.stretches.map((s) => [s.start, s.end]);

describe('resolveBreaks: acceptance cases (specs/break.md §4.1)', () => {
    it('1. references resolve each stretch', () => {
        const r = run(42, [
            { after: { offset: 14 }, before: { at: 77 } },
            { after: { offset: 14 }, before: { at: 105 } },
        ]);
        expect(spans(r)).toEqual([
            [0, 14],
            [77, 91],
            [105, 119],
        ]);
        expect(r.end).toBe(119);
    });

    it('2. offsets are relative to the previous resume, not cumulative', () => {
        const r = run(35, [
            { after: { offset: 14 }, before: { at: 49 } },
            { after: { offset: 14 }, before: { at: 98 } },
        ]);
        expect(spans(r)).toEqual([
            [0, 14],
            [49, 63],
            [98, 105],
        ]);
    });

    it('3. after:offset + duration', () => {
        expect(spans(run(28, [{ after: { offset: 14 }, duration: 21 }]))).toEqual([
            [0, 14],
            [35, 49],
        ]);
    });

    it('4. duration + before:ref stops a pause length before the reference', () => {
        expect(spans(run(28, [{ duration: 14, before: { at: 21 } }]))).toEqual([
            [0, 7],
            [21, 42],
        ]);
    });

    it('5. before:offset + duration stops with that much work left', () => {
        expect(spans(run(28, [{ before: { offset: 7 }, duration: 7 }]))).toEqual([
            [0, 21],
            [28, 35],
        ]);
    });

    it('6. a percent is of the total (the caller multiplies it out)', () => {
        expect(spans(run(28, [{ after: { offset: 0.5 * 28 }, duration: 7 }]))).toEqual([
            [0, 14],
            [21, 35],
        ]);
    });

    it('7. after:ref + duration is a time-based stop', () => {
        expect(spans(run(28, [{ after: { at: 14 }, duration: 21 }]))).toEqual([
            [0, 14],
            [35, 49],
        ]);
    });

    it('8. after:ref + before:ref', () => {
        expect(spans(run(28, [{ after: { at: 14 }, before: { at: 30 } }]))).toEqual([
            [0, 14],
            [30, 44],
        ]);
    });

    it('9. collapse: stop past the end of the work', () => {
        expect(spans(run(28, [{ after: { at: 100 }, duration: 7 }]))).toEqual([[0, 28]]);
    });

    it('10. collapse: offset larger than the work left', () => {
        expect(spans(run(28, [{ after: { offset: 70 }, duration: 7 }]))).toEqual([[0, 28]]);
    });

    it('11. collapse: resume at or before the stop', () => {
        expect(spans(run(28, [{ after: { offset: 14 }, before: { at: 10 } }]))).toEqual([[0, 28]]);
        expect(spans(run(28, [{ after: { offset: 14 }, before: { at: 14 } }]))).toEqual([[0, 28]]);
    });

    it('12. a window covering the start delays the start', () => {
        const r = run(28, [{ after: { at: 5 }, before: { at: 20 } }], { start: 10 });
        expect(spans(r)).toEqual([[20, 48]]);
        expect(r.start).toBe(20);
        expect(r.end).toBe(48);
    });

    it('13. a collapsed break that moves wave leaves two pieces and one stretch', () => {
        const r = run(
            63,
            [{ after: { offset: 35 }, before: { at: 35 }, moveTo: { index: 2, floor: 35 } }],
            {
                wave: 1,
            },
        );
        expect(r.pieces.map((p) => [p.start, p.end, p.wave])).toEqual([
            [0, 35, 1],
            [35, 63, 2],
        ]);
        expect(spans(r)).toEqual([[0, 63]]);
    });

    it('14. the wave floor holds the resume', () => {
        const r = run(
            42,
            [{ after: { offset: 14 }, before: { at: 77 }, moveTo: { index: 3, floor: 77 } }],
            {
                wave: 1,
            },
        );
        expect(r.pieces.map((p) => [p.start, p.end, p.wave])).toEqual([
            [0, 14, 1],
            [77, 105, 3],
        ]);
    });

    it('14b. the floor holds a resume that lies before the wave opens', () => {
        const r = run(
            42,
            [{ after: { offset: 14 }, before: { at: 50 }, moveTo: { index: 3, floor: 77 } }],
            {
                wave: 1,
            },
        );
        expect(spans(r)).toEqual([
            [0, 14],
            [77, 105],
        ]);
    });

    it('15. a window never starts before the previous resume', () => {
        const r = run(42, [
            { after: { offset: 14 }, before: { at: 50 } },
            { after: { at: 40 }, duration: 10 },
        ]);
        expect(spans(r)).toEqual([
            [0, 14],
            [60, 88],
        ]);
    });

    it('16. the non-monotonic case: a later reference can shorten the item', () => {
        const a = run(28, [{ duration: 21, before: { at: 48.3 } }]);
        expect(a.stretches).toHaveLength(2);
        expect(a.stretches[0].end).toBeCloseTo(27.3);
        expect(a.stretches[1].start).toBeCloseTo(48.3);
        expect(a.end).toBeCloseTo(49);
        const b = run(28, [{ duration: 21, before: { at: 49 } }]);
        expect(spans(b)).toEqual([[0, 28]]);
        expect(b.end).toBe(28);
    });

    it('17. no breaks: one piece, one stretch', () => {
        const r = run(28, [], { start: 5 });
        expect(r.pieces).toEqual([{ start: 5, end: 33, work: 28, wave: undefined }]);
        expect(spans(r)).toEqual([[5, 33]]);
        expect([r.start, r.end]).toEqual([5, 33]);
    });
});

describe('resolveBreaks: further cases', () => {
    it('total work is conserved across stretches', () => {
        const r = run(42, [
            { after: { offset: 14 }, before: { at: 77 } },
            { after: { offset: 10 }, duration: 3 },
        ]);
        expect(r.stretches.reduce((n, s) => n + s.work, 0)).toBe(42);
        expect(r.pieces.reduce((n, p) => n + p.work, 0)).toBe(42);
    });

    it('zero work is one empty piece, whatever the breaks', () => {
        const r = run(0, [{ after: { offset: 5 }, duration: 3 }], { start: 4 });
        expect(r.pieces).toEqual([{ start: 4, end: 4, work: 0, wave: undefined }]);
        expect(r.end).toBe(4);
    });

    it('several consecutive collapsed breaks leave one plain bar', () => {
        const r = run(28, [
            { after: { offset: 14 }, before: { at: 5 } },
            { after: { at: 100 }, duration: 3 },
            { after: { offset: 90 }, duration: 3 },
        ]);
        expect(spans(r)).toEqual([[0, 28]]);
    });

    it('a collapsed break between two real ones does not disturb them', () => {
        const r = run(30, [
            { after: { offset: 10 }, duration: 5 },
            { after: { at: 1 }, before: { at: 1 } },
            { after: { offset: 10 }, duration: 5 },
        ]);
        // The middle break stops at 15 (clamped to the resume), resumes at 1: collapsed.
        expect(spans(r)).toEqual([
            [0, 10],
            [15, 25],
            [30, 40],
        ]);
    });

    it('an errored break is treated as collapsed and moves no wave', () => {
        const r = run(
            28,
            [
                {
                    after: { offset: 14 },
                    duration: 21,
                    moveTo: { index: 2, floor: 0 },
                    errored: true,
                },
            ],
            {
                wave: 1,
            },
        );
        expect(spans(r)).toEqual([[0, 28]]);
        expect(r.pieces.map((p) => p.wave)).toEqual([1]);
    });

    it('a break that stops at the end of the work moves no wave', () => {
        const r = run(
            28,
            [{ after: { offset: 28 }, before: { at: 40 }, moveTo: { index: 2, floor: 40 } }],
            {
                wave: 1,
            },
        );
        expect(r.pieces.map((p) => p.wave)).toEqual([1]);
        expect(r.end).toBe(28);
    });

    it('before:offset larger than the work left stops immediately', () => {
        // 10 left, `before:20` clamps to 0 work before the stop: the pause delays the start.
        const r = run(10, [{ before: { offset: 20 }, duration: 5 }], { start: 3 });
        expect(spans(r)).toEqual([[8, 18]]);
        expect(r.start).toBe(8);
    });

    it('a stop clamped to the previous resume keeps the pause length of a duration', () => {
        // Stops at 5, before the start: the pause still lasts 4 from the clamped stop.
        const r = run(10, [{ after: { at: 5 }, duration: 4 }], { start: 8 });
        expect(spans(r)).toEqual([[12, 22]]);
    });

    it('duration + before:ref clamped to the start keeps the reference as the resume', () => {
        const r = run(10, [{ duration: 20, before: { at: 12 } }], { start: 8 });
        expect(spans(r)).toEqual([[12, 22]]);
    });

    it('a window with no work before it that follows a gap extends that gap', () => {
        const r = run(20, [
            { after: { offset: 5 }, duration: 5 },
            { after: { at: 0 }, duration: 5 },
        ]);
        expect(spans(r)).toEqual([
            [0, 5],
            [15, 30],
        ]);
    });

    it('records a window over the start, and marks it as one that only delays', () => {
        // `before:4` with 4 of work left stops at the start: no work precedes the pause.
        const r = run(4, [{ before: { offset: 4 }, duration: 3 }], { start: 2 });
        expect(spans(r)).toEqual([[5, 9]]);
        expect(r.windows).toEqual([{ stop: 2, resume: 5, overStart: true }]);
    });

    it('records each window of two over the start, and a gap after them as no delay', () => {
        const r = run(10, [
            { before: { offset: 10 }, duration: 3 },
            { before: { offset: 10 }, duration: 2 },
            { after: { offset: 4 }, duration: 5 },
        ]);
        expect(spans(r)).toEqual([
            [5, 9],
            [14, 20],
        ]);
        expect(r.windows).toEqual([
            { stop: 0, resume: 3, overStart: true },
            { stop: 3, resume: 5, overStart: true },
            { stop: 9, resume: 14, overStart: false },
        ]);
    });

    it('records no window for a break that collapses', () => {
        expect(run(5, [{ after: { offset: 9 }, duration: 3 }]).windows).toEqual([undefined]);
    });

    it('a later wave-moving break keeps the item in the named wave', () => {
        const r = run(
            30,
            [
                { after: { offset: 10 }, before: { at: 50 }, moveTo: { index: 2, floor: 50 } },
                { after: { offset: 10 }, duration: 5 },
            ],
            { wave: 1 },
        );
        expect(r.pieces.map((p) => [p.start, p.end, p.wave])).toEqual([
            [0, 10, 1],
            [50, 60, 2],
            [65, 75, 2],
        ]);
    });

    it('honours the axis epsilon when comparing positions', () => {
        const eps: BreakAxis = { ...axis, epsilon: 0.01 };
        const r = resolveBreaks(
            { start: 0, work: 28, breaks: [{ after: { offset: 14 }, before: { at: 14.005 } }] },
            eps,
        );
        expect(r.stretches).toHaveLength(1);
    });

    it('works over a non-identity axis (work is not position)', () => {
        // 10 px per work unit; positions are px, amounts are work units.
        const px: BreakAxis = {
            advance: (from, amount) => from + amount * 10,
            workBetween: (from, to) => (to - from) / 10,
        };
        const r = resolveBreaks(
            { start: 0, work: 28, breaks: [{ after: { offset: 14 }, duration: 21 }] },
            px,
        );
        expect(r.stretches.map((s) => [s.start, s.end])).toEqual([
            [0, 140],
            [350, 490],
        ]);
    });
});

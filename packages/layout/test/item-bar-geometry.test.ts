// Caption geometry helpers for wrapped item titles. The numbers asserted
// here are the contract the renderer paints against (title line pitch,
// meta baseline, bar growth), so they are pinned literally rather than
// recomputed from the constants.

import { describe, expect, it } from 'vitest';
import {
    computeTitleBarExtra,
    ITEM_CAPTION_TITLE_LINE_HEIGHT_PX,
    ITEM_CAPTION_TITLE_MAX_LINES,
    ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX,
    type ItemFootnoteRunInputs,
    inlineDateGlyphSpills,
    itemAfterGlyphInsideLeftX,
    itemBeforeGlyphInsideLeftX,
    itemCaptionInsetX,
    itemCaptionLastBaselineOffset,
    itemCaptionMetaBaselineOffset,
    itemFootnoteRun,
    itemTitleFirstLineRightReservePx,
    MIN_BAR_WIDTH_FOR_DOT_PX,
    MIN_BAR_WIDTH_FOR_FOOTNOTE_PX,
    MIN_BAR_WIDTH_FOR_INLINE_DATE_PX,
    MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX,
} from '../src/item-bar-geometry.js';

describe('wrapped-title caption constants', () => {
    it('pins the title line pitch and the line cap', () => {
        expect(ITEM_CAPTION_TITLE_LINE_HEIGHT_PX).toBe(16);
        expect(ITEM_CAPTION_TITLE_MAX_LINES).toBe(2);
    });
});

describe('itemCaptionMetaBaselineOffset', () => {
    it('is the classic 38px for a single title line', () => {
        expect(itemCaptionMetaBaselineOffset(1)).toBe(38);
    });

    it('drops by one title line pitch per extra title line', () => {
        expect(itemCaptionMetaBaselineOffset(2)).toBe(54);
        expect(itemCaptionMetaBaselineOffset(3)).toBe(70);
    });

    it('treats a degenerate line count as one line', () => {
        expect(itemCaptionMetaBaselineOffset(0)).toBe(38);
    });
});

describe('itemCaptionLastBaselineOffset', () => {
    it('is the meta baseline when the item has a meta line', () => {
        expect(itemCaptionLastBaselineOffset(1, true)).toBe(38);
        expect(itemCaptionLastBaselineOffset(2, true)).toBe(54);
    });

    it('is the last title baseline when there is no meta line', () => {
        expect(itemCaptionLastBaselineOffset(1, false)).toBe(20);
        expect(itemCaptionLastBaselineOffset(2, false)).toBe(36);
    });
});

describe('computeTitleBarExtra', () => {
    it('does not grow the bar for a single title line, with or without meta', () => {
        expect(computeTitleBarExtra(1, true)).toBe(0);
        expect(computeTitleBarExtra(1, false)).toBe(0);
    });

    it('does not grow the bar for two title lines with no meta (line 2 at baseline 36)', () => {
        expect(computeTitleBarExtra(2, false)).toBe(0);
    });

    it('grows the bar by one line pitch for two title lines over a meta line', () => {
        expect(computeTitleBarExtra(2, true)).toBe(16);
    });

    it('never goes negative', () => {
        expect(computeTitleBarExtra(0, false)).toBe(0);
    });
});

describe('itemCaptionInsetX', () => {
    it('is 12px without a link icon', () => {
        expect(itemCaptionInsetX(false)).toBe(12);
    });

    it('is 24px with a link icon (6 + 14 tile + 4 gap, past the 12px inset)', () => {
        expect(itemCaptionInsetX(true)).toBe(24);
    });

    describe('with an in-bar `after:` inline-date glyph', () => {
        // The glyph is 12px wide. Without a link tile it spans 6..18, so the
        // caption starts 4px past that at 22. Beside a link tile it spans
        // 24..36 (6 + 14 tile + 4 gap), so the caption starts at 40.
        it('is 22px without a link icon (glyph right edge 18 + 4px gap)', () => {
            expect(itemCaptionInsetX(false, { barWidth: 148 })).toBe(22);
        });

        it('is 40px with a link icon (glyph right edge 36 + 4px gap)', () => {
            expect(itemCaptionInsetX(true, { barWidth: 148 })).toBe(40);
        });

        it('is the four values 12, 24, 22 and 40 across the combinations', () => {
            const bar = { barWidth: 148 };
            expect([
                itemCaptionInsetX(false),
                itemCaptionInsetX(true),
                itemCaptionInsetX(false, bar),
                itemCaptionInsetX(true, bar),
            ]).toEqual([12, 24, 22, 40]);
        });

        it('adds no indent when the glyph spills out of a bar narrower than the threshold', () => {
            // MIN_BAR_WIDTH_FOR_INLINE_DATE_PX = 6 + 12 + 4 + 12 + 6 = 40.
            expect(MIN_BAR_WIDTH_FOR_INLINE_DATE_PX).toBe(40);
            expect(itemCaptionInsetX(false, { barWidth: 39.9 })).toBe(12);
            expect(itemCaptionInsetX(true, { barWidth: 39.9 })).toBe(24);
            expect(itemCaptionInsetX(false, { barWidth: 28 })).toBe(12);
            expect(itemCaptionInsetX(true, { barWidth: 28 })).toBe(24);
        });

        it('indents at exactly the threshold width, where the glyph is still in the bar', () => {
            expect(itemCaptionInsetX(false, { barWidth: 40 })).toBe(22);
            expect(itemCaptionInsetX(true, { barWidth: 40 })).toBe(40);
        });

        it('always clears the glyph by the 4px spill gap, whatever the link state', () => {
            for (const hasLink of [false, true]) {
                const glyphRight = itemAfterGlyphInsideLeftX(0, hasLink) + 12;
                expect(itemCaptionInsetX(hasLink, { barWidth: 148 })).toBe(glyphRight + 4);
            }
        });
    });
});

describe('itemAfterGlyphInsideLeftX', () => {
    // The one formula behind the `after:` glyph's placement and the
    // caption's left inset.
    it('sits at the leftmost slot, 6px in, with no link icon', () => {
        expect(itemAfterGlyphInsideLeftX(100, false)).toBe(106);
    });

    it('sits 4px right of the link tile (6 + 14 + 4 = 24px in) with a link icon', () => {
        expect(itemAfterGlyphInsideLeftX(100, true)).toBe(124);
    });

    it('measures from a left edge of 0 as an exact inside offset', () => {
        expect(itemAfterGlyphInsideLeftX(0, false)).toBe(6);
        expect(itemAfterGlyphInsideLeftX(0, true)).toBe(24);
    });
});

describe('inlineDateGlyphSpills', () => {
    it('spills below the 40px threshold and not at or above it', () => {
        expect(inlineDateGlyphSpills(39.99)).toBe(true);
        expect(inlineDateGlyphSpills(40)).toBe(false);
        expect(inlineDateGlyphSpills(148)).toBe(false);
    });
});

describe('itemBeforeGlyphInsideLeftX', () => {
    // The one formula behind the `before:` glyph's placement and the
    // title first-line clearance.
    it('sits 4px left of the status dot when there are no footnotes', () => {
        // dot left edge = 100 - 12 - 5 = 83; glyph right edge 79; left edge 79 - 12.
        expect(itemBeforeGlyphInsideLeftX(100, 0)).toBe(67);
    });

    it('sits 4px left of the footnote run when it is in the bar', () => {
        // The run ends at 100 - 22 = 78 and "1" is 5.8 wide: glyph right
        // edge 78 - 5.8 - 4, left edge 12 further.
        expect(itemBeforeGlyphInsideLeftX(100, 5.8)).toBeCloseTo(56.2, 10);
        // "1,2,3" is 29 wide.
        expect(itemBeforeGlyphInsideLeftX(100, 29)).toBeCloseTo(33, 10);
    });

    it('measures from a right edge of 0 as a negative inside offset', () => {
        expect(itemBeforeGlyphInsideLeftX(0, 0)).toBe(-33);
        expect(itemBeforeGlyphInsideLeftX(0, 5.8)).toBeCloseTo(-43.8, 10);
    });
});

describe('itemFootnoteRun (#282)', () => {
    const run = (numbers: number[], barWidth: number, extra: Partial<ItemFootnoteRunInputs> = {}) =>
        itemFootnoteRun({
            numbers,
            barWidth,
            hasLinkIcon: false,
            hasAfterGlyph: false,
            hasBeforeGlyph: false,
            ...extra,
        });
    const charW = ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX * 0.58;

    it('is undefined without footnotes', () => {
        expect(run([], 100)).toBeUndefined();
    });

    it('joins two-digit numbers into one run, so "12" and "13" never touch', () => {
        const r = run([12, 13], 70);
        expect(r).toMatchObject({ text: '12,13', truncated: false, spills: false });
        expect(r?.width).toBeCloseTo(5 * charW, 10);
    });

    it('draws the truncated run in the bar when it fits', () => {
        // 60 px: room 60 - 22 = 38; "1,2,+" is 29.
        const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
        expect(run(numbers, 60)).toMatchObject({ text: '1,2,+', truncated: true, spills: false });
    });

    it('keeps 11 footnotes on a 34 px bar out of the bar, never left of it', () => {
        const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
        // Room 34 - 22 = 12 can't hold "1,2,+": it spills, the same text.
        expect(run(numbers, 34.36)).toMatchObject({ text: '1,2,+', spills: true });
    });

    it('spills a run that does not fit with the same text, never shortened to fit', () => {
        expect(run([3, 12], 34.36)).toMatchObject({ text: '3,12', truncated: false, spills: true });
        expect(run([1, 2, 3], 40)).toMatchObject({ text: '1,2,3', spills: true });
    });

    it('keeps clear of an in-bar link tile and after: glyph', () => {
        // 60 px with a link tile: the run may start at 6 + 14 + 4 = 24, so
        // the room is 60 - 22 - 24 = 14: "1" fits, "3,12" does not.
        expect(run([1], 60, { hasLinkIcon: true })).toMatchObject({ spills: false });
        expect(run([3, 12], 60, { hasLinkIcon: true })).toMatchObject({ spills: true });
        // Without the tile the same run fits.
        expect(run([3, 12], 60)).toMatchObject({ spills: false });
        // An in-bar after: glyph (bar >= 40) takes 6 + 12 + 4 = 22.
        expect(run([3, 12], 60, { hasAfterGlyph: true })).toMatchObject({ spills: true });
    });

    it('leaves room for an in-bar before: glyph left of the run', () => {
        // 60 px: room 38, less 12 + 4 for the glyph = 22; "3,12" is 23.2.
        expect(run([3, 12], 60, { hasBeforeGlyph: true })).toMatchObject({ spills: true });
        expect(run([3, 12], 61.3, { hasBeforeGlyph: true })).toMatchObject({ spills: false });
    });

    it('always spills below the 23 px floor', () => {
        expect(MIN_BAR_WIDTH_FOR_FOOTNOTE_PX).toBe(23);
        expect(run([1], 22)).toMatchObject({ spills: true });
    });

    it('fits an in-bar run between the bar edge and its right slot', () => {
        for (const width of [28, 40, 70, 120]) {
            const r = run([4, 12], width);
            if (r && !r.spills) expect(width - 22 - r.width).toBeGreaterThanOrEqual(0);
        }
    });
});

describe('itemTitleFirstLineRightReservePx', () => {
    const digitW = 1 * ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX * 0.58; // one "1" at size 10 = 5.8px
    const reserve = (barWidth: number, numbers: number[], hasBeforeGlyph: boolean) =>
        itemTitleFirstLineRightReservePx({
            barWidth,
            footnoteRun: itemFootnoteRun({
                numbers,
                barWidth,
                hasLinkIcon: false,
                hasAfterGlyph: false,
                hasBeforeGlyph,
            }),
            hasBeforeGlyph,
        });

    it('measures footnote digits at font size 10, the size the renderer paints them', () => {
        expect(ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX).toBe(10);
    });

    it('is 21px with only the status dot: 17px to its left edge plus the 4px gap', () => {
        expect(reserve(148, [], false)).toBe(21);
    });

    it('widens by the footnote digit when the item has one footnote', () => {
        // Digit right end at -22, left edge at -22 - 5.8, plus the 4px gap.
        expect(reserve(148, [1], false)).toBeCloseTo(22 + digitW + 4, 10);
    });

    it('widens by the whole run, separators included', () => {
        // "1,2" is three characters wide.
        expect(reserve(148, [1, 2], false)).toBeCloseTo(22 + 3 * digitW + 4, 10);
        // "9,100": five characters.
        expect(reserve(148, [9, 100], false)).toBeCloseTo(22 + 5 * digitW + 4, 10);
    });

    it('widens to the `before:` glyph left edge: 33px past the right edge plus the gap', () => {
        expect(reserve(148, [], true)).toBe(37);
    });

    it('puts the `before:` glyph left of the footnotes when both are present', () => {
        // Run 22 + 5.8, gap 4, glyph 12, then the 4px clearance.
        expect(reserve(148, [1], true)).toBeCloseTo(22 + digitW + 4 + 12 + 4, 10);
    });

    it('falls back to the plain 12px right inset on a bar too narrow to host the dot', () => {
        expect(reserve(16, [], false)).toBe(12);
    });

    it('ignores decorations that spill out of a narrow bar', () => {
        // 23px: the run has 1 px of room, so it spills, and so does the dot
        // (>= 24): only the plain inset is left.
        expect(reserve(23, [1], false)).toBe(12);
        // 28px: the run fits (room 6) and the dot is inside.
        expect(reserve(28, [1], false)).toBeCloseTo(22 + digitW + 4, 10);
        // 30px: the run fits, the `before:` glyph (>= 40) spills.
        expect(reserve(30, [1], true)).toBeCloseTo(22 + digitW + 4, 10);
        // 39px: still spilled; 40px: the glyph is inside and widens the reserve.
        expect(reserve(39, [], true)).toBe(21);
        expect(reserve(40, [], true)).toBe(37);
    });
});

describe('status dot threshold', () => {
    // The dot's centre is 12px from the bar's right edge, so it has equal air
    // on both sides only from a bar twice that wide (decision 11 of the
    // scheduler follow-ups): 24px. A narrower bar spills the dot.
    it('is twice the dot inset: 24px', () => {
        expect(MIN_BAR_WIDTH_FOR_DOT_PX).toBe(24);
    });

    it('keeps the dot in the bar at 24px and spills it at 23px', () => {
        const reserve = (barWidth: number) =>
            itemTitleFirstLineRightReservePx({
                barWidth,
                footnoteRun: undefined,
                hasBeforeGlyph: false,
            });
        // Inside: 17px to the dot's left edge plus the 4px gap. Spilled: the
        // plain 12px right inset.
        expect(reserve(24)).toBe(21);
        expect(reserve(23)).toBe(12);
    });

    it('leaves the footnote, link-and-dot and inline-date thresholds alone', () => {
        expect(MIN_BAR_WIDTH_FOR_FOOTNOTE_PX).toBe(23);
        expect(MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX).toBe(41);
        expect(MIN_BAR_WIDTH_FOR_INLINE_DATE_PX).toBe(40);
    });
});

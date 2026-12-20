// The scale and page count of a paged export (specs/paged-export.md D6 steps 1 to 4).

import { describe, expect, it } from 'vitest';
import {
    LABEL_PX,
    MinTextSizeParseError,
    PAGE_FLOOR_PT,
    type PlanPagesInput,
    parseMinTextSize,
    planPages,
    splitNotice,
} from '../src/page-plan.js';

/** Pages for a roadmap whose lanes pack evenly: `lanesPx` of lanes at `headPx` per page overhead. */
function evenPacker(lanesPx: number, headPx: number): (pageHeightPx: number) => number {
    return (h) => Math.max(1, Math.ceil(lanesPx / Math.max(1, h - headPx)));
}

const pdfLetter = (over: Partial<PlanPagesInput> = {}): PlanPagesInput => ({
    format: 'pdf',
    contentWidthPx: 500,
    contentHeightPx: 1000,
    printableWidthPt: 540,
    printableHeightPt: 720,
    ptPerPx: 1,
    maxScale: 1,
    split: true,
    countPages: evenPacker(900, 100),
    ...over,
});

describe('planPages', () => {
    it('keeps one page when the single-page fit already meets the floor', () => {
        // k1 = 720 / 1000 = 0.72; a 10 px label prints at 7.2 pt >= 6 pt.
        const r = planPages(pdfLetter());
        expect(r.split).toBe(false);
        expect(r.scale).toBeCloseTo(0.72);
        expect(r.notices).toEqual([]);
    });

    it('keeps one page when the export may not split', () => {
        const r = planPages(pdfLetter({ contentHeightPx: 3000, split: false }));
        expect(r.split).toBe(false);
        expect(r.scale).toBeCloseTo(0.24);
    });

    it('splits at the fewest pages that keep the floor, then the largest scale for that count', () => {
        // k1 = 720 / 3000 = 0.24 (2.4 pt): split. At the 0.6 floor a page is
        // 1200 px, 1100 of lanes: 3 pages for 2900. The largest scale that keeps
        // 3 pages: 2900 / 3 = 966.7 px of lanes, page 1066.7 px, k = 0.675.
        const r = planPages(
            pdfLetter({ contentHeightPx: 3000, countPages: evenPacker(2900, 100) }),
        );
        expect(r.split).toBe(true);
        expect(r.scale).toBeGreaterThanOrEqual(0.6);
        expect(r.scale).toBeCloseTo(720 / (2900 / 3 + 100), 3);
        expect(evenPacker(2900, 100)(r.pageHeightPx)).toBe(3);
        expect(LABEL_PX * r.scale).toBeGreaterThanOrEqual(PAGE_FLOOR_PT.pdf);
    });

    it('never enlarges a PDF page past 1, and grows pptx text past it', () => {
        const pdf = planPages(
            pdfLetter({
                contentHeightPx: 3000,
                countPages: evenPacker(2900, 100),
                maxScale: 1,
                contentWidthPx: 200,
            }),
        );
        expect(pdf.scale).toBeLessThanOrEqual(1);
        const pptx = planPages({
            format: 'pptx',
            contentWidthPx: 600,
            contentHeightPx: 900,
            printableWidthPt: 888,
            printableHeightPt: 468,
            ptPerPx: 0.75,
            split: true,
            countPages: evenPacker(780, 120),
        });
        // k1 = 468 / 675 = 0.693 (5.2 pt) splits; the floor scale is 1.067.
        expect(pptx.split).toBe(true);
        expect(pptx.scale).toBeGreaterThanOrEqual(8 / 7.5 - 1e-9);
    });

    it('keeps one page with a notice when the width binds', () => {
        // Very wide: the width fit 540 / 2000 = 0.27 is below the 0.6 floor.
        const r = planPages(pdfLetter({ contentWidthPx: 2000, contentHeightPx: 1000 }));
        expect(r.split).toBe(false);
        expect(r.scale).toBeCloseTo(0.27);
        expect(r.notices).toEqual([
            'pdf: labels draw at 2.7 pt, below the 6 pt floor, because the roadmap is 2,000 px wide; try a wider --page-size, --orientation landscape, or --width',
        ]);
    });

    it('keeps one page when a width-limited split would barely grow the text', () => {
        // Width fit 888 / (1700 * 0.75) = 0.696 is below the 1.067 floor; one
        // page draws at 0.66 (height-bound), so splitting gains only 5 %.
        const r = planPages({
            format: 'pptx',
            contentWidthPx: 1700,
            contentHeightPx: 946,
            printableWidthPt: 888,
            printableHeightPt: 468,
            ptPerPx: 0.75,
            split: true,
            countPages: evenPacker(860, 80),
        });
        expect(r.split).toBe(false);
        expect(r.scale).toBeCloseTo(468 / (946 * 0.75));
        expect(r.notices).toHaveLength(1);
    });

    it('splits a tall, wide roadmap at the width fit, with the notice', () => {
        const r = planPages({
            format: 'pptx',
            contentWidthPx: 2180,
            contentHeightPx: 4000,
            printableWidthPt: 888,
            printableHeightPt: 468,
            ptPerPx: 0.75,
            split: true,
            countPages: evenPacker(3800, 150),
        });
        const widthFit = 888 / (2180 * 0.75);
        expect(r.split).toBe(true);
        expect(r.scale).toBeCloseTo(widthFit);
        expect(r.pages).toBe(4);
        // One line: the width sentence is folded into the split notice.
        expect(r.notices).toEqual([
            'pptx: split into 4 slides; labels draw at 4.1 pt, below the 8 pt floor, because the roadmap is 2,180 px wide; try a wider --page-size, or --width',
        ]);
    });
});

describe('planPages split notice', () => {
    const slide = (over: Partial<PlanPagesInput> = {}): PlanPagesInput => ({
        format: 'pptx',
        contentWidthPx: 600,
        contentHeightPx: 900,
        printableWidthPt: 888,
        printableHeightPt: 468,
        ptPerPx: 0.75,
        split: true,
        countPages: evenPacker(780, 120),
        ...over,
    });

    it('says how many slides and the floor that keeps one slide, for a clean split', () => {
        // k1 = 468 / 675 = 0.693: the single-slide label is 5.2 pt, so 5 keeps one.
        const r = planPages(slide());
        expect(r.split).toBe(true);
        expect(r.pages).toBe(2);
        expect(r.notices).toEqual([
            'pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide',
        ]);
    });

    it('names the page count of the PDF in pages', () => {
        const r = planPages(
            pdfLetter({ contentHeightPx: 3000, countPages: evenPacker(2900, 100) }),
        );
        // k1 = 0.24: a 2.4 pt label, so 2 keeps one page.
        expect(r.pages).toBe(3);
        expect(r.notices).toEqual([
            'pdf: split into 3 pages to keep labels at 6 pt; --min-text-size 2 keeps one page',
        ]);
    });

    it('rounds the single-page size down and prints the floor in use', () => {
        const r = planPages(slide({ floorPt: 7.5 }));
        expect(r.notices).toEqual([
            'pptx: split into 2 slides to keep labels at 7.5 pt; --min-text-size 5 keeps one slide',
        ]);
    });

    it('leaves the keeps-one clause out when one page would print below 1 pt', () => {
        // k1 = 720 / 100000 = 0.0072: a 0.07 pt label, under the 1 pt minimum.
        const r = planPages(
            pdfLetter({ contentHeightPx: 100000, countPages: evenPacker(99900, 100) }),
        );
        expect(r.split).toBe(true);
        expect(r.notices).toEqual([`pdf: split into ${r.pages} pages to keep labels at 6 pt`]);
    });

    it('prints one line for a width-limited split, not the split and the width notice', () => {
        const r = planPages(
            slide({
                contentWidthPx: 2220,
                contentHeightPx: 4000,
                countPages: evenPacker(3800, 150),
            }),
        );
        expect(r.split).toBe(true);
        expect(r.notices).toHaveLength(1);
        expect(r.notices[0]).toMatch(
            /^pptx: split into \d+ slides; labels draw at 4\.0 pt, below the 8 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, or --width$/,
        );
    });

    it("keeps today's notices for one page", () => {
        expect(planPages(slide({ contentHeightPx: 300 })).notices).toEqual([]);
        expect(planPages(slide({ split: false })).notices).toEqual([]);
        const wide = planPages(slide({ contentWidthPx: 1700, contentHeightPx: 946 }));
        expect(wide.split).toBe(false);
        expect(wide.pages).toBe(1);
        expect(wide.notices).toHaveLength(1);
        expect(wide.notices[0]).toMatch(/^pptx: labels draw at /);
    });

    it('rebuilds with a page count the caller measured', () => {
        const r = planPages(slide());
        expect(r.noticeParts).toBeDefined();
        if (!r.noticeParts) return;
        expect(splitNotice('pptx', 3, r.noticeParts)).toBe(
            'pptx: split into 3 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide',
        );
        expect(splitNotice('pptx', 3, r.noticeParts, false)).toBe(
            'pptx: split into 3 slides to keep labels at 8 pt',
        );
    });
});

describe('planPages floorPt', () => {
    const tall = (over: Partial<PlanPagesInput> = {}): PlanPagesInput =>
        pdfLetter({ contentHeightPx: 3000, countPages: evenPacker(2900, 100), ...over });

    it('defaults to the format floor', () => {
        expect(planPages(tall({ floorPt: PAGE_FLOOR_PT.pdf }))).toEqual(planPages(tall()));
    });

    it('splits into more pages at a raised floor', () => {
        const base = planPages(tall());
        const raised = planPages(tall({ floorPt: 9 }));
        const pages = (r: ReturnType<typeof planPages>) => evenPacker(2900, 100)(r.pageHeightPx);
        expect(pages(raised)).toBeGreaterThan(pages(base));
        expect(LABEL_PX * raised.scale).toBeGreaterThanOrEqual(9 - 1e-9);
    });

    it('splits into fewer pages at a lowered floor', () => {
        const base = planPages(tall());
        const lowered = planPages(tall({ floorPt: 3 }));
        const pages = (r: ReturnType<typeof planPages>) => evenPacker(2900, 100)(r.pageHeightPx);
        expect(pages(lowered)).toBeLessThan(pages(base));
    });

    it('does not blame the width for a PDF floor above the 10 pt a PDF label can print at', () => {
        const r = planPages(pdfLetter({ contentWidthPx: 400, contentHeightPx: 300, floorPt: 12 }));
        expect(r.split).toBe(false);
        expect(r.notices).toEqual([
            'pdf: the 12 pt floor is above the 10 pt a label draws at, because PDF never enlarges text; labels draw at 10 pt',
        ]);
        expect(planPages(pdfLetter({ contentWidthPx: 400, contentHeightPx: 300 })).notices).toEqual(
            [],
        );
    });

    it('splits a PDF at a floor above 10 pt like it does at 10 pt', () => {
        // k1 = 720 / 800 = 0.9 (9 pt labels). The floor scale 1.2 is beyond maxScale 1:
        // the split decision must cap it, or MIN_SPLIT_GAIN keeps one page (r4.f1).
        const over = { contentHeightPx: 800, countPages: evenPacker(700, 100) };
        const at10 = planPages(pdfLetter({ ...over, floorPt: 10 }));
        const at12 = planPages(pdfLetter({ ...over, floorPt: 12 }));
        expect(at10.split).toBe(true);
        expect(at12.split).toBe(true);
        expect(at12.scale).toBeCloseTo(at10.scale, 9);
        expect(at12.pageHeightPx).toBeCloseTo(at10.pageHeightPx, 9);
        expect(at10.notices).toEqual([
            `pdf: split into ${at10.pages} pages to keep labels at 10 pt; --min-text-size 9 keeps one page`,
        ]);
        // The 500 px roadmap fits at the 1:1 cap (540 pt of width), so the cap is blamed,
        // in the split notice's one line.
        expect(at12.notices).toEqual([
            `pdf: split into ${at12.pages} pages; the 12 pt floor is above the 10 pt a label draws at, because PDF never enlarges text; labels draw at 10 pt`,
        ]);
    });

    it('blames the width, not the cap, for a PDF floor above 10 pt when the roadmap is too wide for 1:1', () => {
        // 540 pt of width over 2000 px is 0.27: below the 1:1 cap, so the width is the limit.
        const r = planPages(pdfLetter({ contentWidthPx: 2000, contentHeightPx: 800, floorPt: 12 }));
        expect(r.notices).toEqual([
            'pdf: labels draw at 2.7 pt, below the 12 pt floor, because the roadmap is 2,000 px wide; try a wider --page-size, --orientation landscape, or --width',
        ]);
    });

    it('names the floor in use in the width notice', () => {
        const r = planPages(pdfLetter({ contentWidthPx: 2000, floorPt: 7.5 }));
        expect(r.notices).toEqual([
            'pdf: labels draw at 2.7 pt, below the 7.5 pt floor, because the roadmap is 2,000 px wide; try a wider --page-size, --orientation landscape, or --width',
        ]);
    });
});

/**
 * Pages for forced groups (`--page-break`): every group starts a page, and each
 * packs by itself into a body `headPx` shorter than the page.
 */
function forcedPacker(groupsPx: number[], headPx: number): (pageHeightPx: number) => number {
    return (h) =>
        groupsPx.reduce(
            (pages, g) => pages + Math.max(1, Math.ceil(g / Math.max(1, h - headPx))),
            0,
        );
}

describe('planPages forced breaks', () => {
    it('splits although the single-page fit meets the floor, at one k for every page', () => {
        // Three groups of 300 px: 3 pages at any scale the page holds one in. k1 = 0.72
        // (7.2 pt >= 6 pt) keeps one page without breaks; forced, the pages are the
        // groups and the text grows to the cap, k = 1.
        const countPages = forcedPacker([300, 300, 300], 100);
        const plain = planPages(pdfLetter({ countPages }));
        expect(plain.split).toBe(false);
        expect(plain.scale).toBeCloseTo(0.72);
        const forced = planPages(pdfLetter({ countPages, forcedBreaks: true }));
        expect(forced.split).toBe(true);
        expect(forced.pages).toBe(3);
        expect(forced.scale).toBeCloseTo(1);
        expect(forced.pageHeightPx).toBeCloseTo(720);
    });

    it('keeps the fewest pages the groups need, then the largest scale for that count', () => {
        // Groups of 700 and 200 px, 100 px of head. At the 0.6 floor a page is 1200 px
        // (1100 of body): 1 + 1 = 2 pages. The largest scale that keeps 2: a body of 700,
        // a page of 800 px, k = 0.9.
        const r = planPages(
            pdfLetter({ countPages: forcedPacker([700, 200], 100), forcedBreaks: true }),
        );
        expect(r.split).toBe(true);
        expect(r.pages).toBe(2);
        expect(r.scale).toBeCloseTo(0.9, 4);
        expect(r.pageHeightPx).toBeCloseTo(800, 0);
    });

    it('counts the forced pages in the notice and names the breaks, not a floor', () => {
        const r = planPages(
            pdfLetter({ countPages: forcedPacker([700, 200], 100), forcedBreaks: true }),
        );
        expect(r.notices).toEqual(['pdf: split into 2 pages at the --page-break swimlanes']);
        expect(r.noticeParts?.keepOnePt).toBeNull();
    });

    it('splits a roadmap the width binds, which unforced stays one page', () => {
        // 2000 px wide: the width fit 0.27 binds, k1 = width fit, so no split without breaks.
        const countPages = forcedPacker([300, 300], 100);
        const wide = { contentWidthPx: 2000, contentHeightPx: 500 } as const;
        expect(planPages(pdfLetter({ ...wide, countPages })).split).toBe(false);
        const forced = planPages(pdfLetter({ ...wide, countPages, forcedBreaks: true }));
        expect(forced.split).toBe(true);
        expect(forced.pages).toBe(2);
        expect(forced.scale).toBeCloseTo(540 / 2000, 4);
    });

    it('is the unforced plan when no break takes effect (only the first lane listed)', () => {
        // One group: the page count is 1 whether or not breaks are listed.
        const countPages = forcedPacker([900], 100);
        for (const over of [{}, { contentHeightPx: 3000 }, { split: false }]) {
            expect(planPages(pdfLetter({ ...over, countPages, forcedBreaks: true }))).toEqual(
                planPages(pdfLetter({ ...over, countPages })),
            );
        }
    });

    it('does not split an export that may not split', () => {
        const r = planPages(
            pdfLetter({
                countPages: forcedPacker([300, 300], 100),
                forcedBreaks: true,
                split: false,
            }),
        );
        expect(r.split).toBe(false);
        expect(r.pages).toBe(1);
    });

    it('uses pptx points and the pptx floor the same way', () => {
        const r = planPages({
            format: 'pptx',
            contentWidthPx: 800,
            contentHeightPx: 400,
            printableWidthPt: 720,
            printableHeightPt: 405,
            ptPerPx: 0.75,
            split: true,
            forcedBreaks: true,
            countPages: forcedPacker([150, 150, 150], 50),
        });
        expect(r.split).toBe(true);
        expect(r.pages).toBe(3);
        expect(r.notices).toEqual(['pptx: split into 3 slides at the --page-break swimlanes']);
    });
});

describe('parseMinTextSize', () => {
    it.each([
        ['8', 8],
        ['7.5', 7.5],
        ['7.5pt', 7.5],
        ['8PT', 8],
        [' 6 ', 6],
        ['.5pt', undefined],
        ['1', 1],
        ['24', 24],
        ['24pt', 24],
    ])('accepts %s', (input, want) => {
        if (want === undefined) {
            expect(() => parseMinTextSize(input)).toThrow(MinTextSizeParseError);
        } else {
            expect(parseMinTextSize(input)).toBe(want);
        }
    });

    it.each(['', 'x', '0', '0.9', '24.1', '30', '-8', '8px', '8 pt', '1e1', 'NaN', '8pt8'])(
        'rejects %j with the documented message',
        (input) => {
            expect(() => parseMinTextSize(input)).toThrow(
                `invalid --min-text-size "${input}". Expected a size in points from 1 to 24, like 8 or 7.5pt.`,
            );
        },
    );
});

// `attribution-position` (specs/rendering.md § Attribution, specs/layout-phases.md
// f16): where the "Powered by nowline" mark draws. One test per slot and per
// fallback, on small inputs, plus the paged export's foot band.

import { describe, expect, it } from 'vitest';
import { lastLeafLane } from '../src/attribution-slot.js';
import {
    ATTRIBUTION_BAND_EXTRA_PX,
    ATTRIBUTION_BAND_PX,
    collectLayoutInsights,
    layoutRoadmap,
    type PositionedRoadmap,
    type PositionedSwimlane,
    pageBands,
    paginate,
} from '../src/index.js';
import { estimateTextWidth } from '../src/text-measure.js';
import { ATTRIBUTION_GLYPH_HEIGHT, ATTRIBUTION_GLYPH_WIDTH } from '../src/themes/shared.js';
import { parseAndResolve } from './helpers.js';

const W = ATTRIBUTION_GLYPH_WIDTH;
const H = ATTRIBUTION_GLYPH_HEIGHT;
const G = 12;
const TODAY = new Date(Date.UTC(2026, 1, 9));

/** A roadmap with `config` lines, one lane per title in `lanes`, and the roadmap line `roadmap`. */
function roadmapSource(options: {
    config?: string;
    roadmap?: string;
    lanes?: string[];
    extra?: string;
}): string {
    const lanes = options.lanes ?? ['Platform engineering'];
    return [
        'nowline v1',
        '',
        ...(options.config ? ['config', options.config, ''] : []),
        options.roadmap ?? 'roadmap r "Roadmap" author:"Acme" start:2026-01-05 scale:1w',
        '',
        ...lanes.flatMap((title, i) => [
            `swimlane l${i} "${title}"`,
            `  item i${i} "Item ${i}" duration:2w`,
        ]),
        options.extra ?? '',
    ].join('\n');
}

async function lay(options: Parameters<typeof roadmapSource>[0]): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(roadmapSource(options));
    return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
}

const style = (position: string, more = ''): string =>
    `default roadmap attribution-position:${position}${more ? ` ${more}` : ''}`;

/** The bottom of the content the canvas is sized from. */
const contentBottom = (m: PositionedRoadmap): number =>
    m.footnotes.entries.length > 0
        ? m.footnotes.box.y + m.footnotes.box.height
        : m.chartBox.y + m.chartBox.height;

describe('attribution-position: swimlane', () => {
    it('auto takes the swimlane slot of a one-lane roadmap: the bottom-left of its label column', async () => {
        const m = await lay({});
        const [lane] = m.swimlanes;
        expect(m.attribution.requested).toBe('auto');
        expect(m.attribution.slot).toBe('swimlane');
        expect(m.attribution.fallback).toBeUndefined();
        expect(m.header.attributionBox.x).toBe(lane.box.x + 10);
        expect(m.header.attributionBox.y).toBeCloseTo(lane.box.y + lane.box.height - 10 - H, 9);
        expect(m.header.attributionBox.width).toBeCloseTo(W, 9);
        expect(m.header.attributionBox.height).toBeCloseTo(H, 9);
        // A tail of one gutter under the content, not the band.
        expect(m.height).toBe(contentBottom(m) + G);
        expect(m.attribution.bottomBox.y).toBe(contentBottom(m) + G);
    });

    it('sits clear of the tab and inside the label column', async () => {
        const m = await lay({});
        const [lane] = m.swimlanes;
        expect(m.header.attributionBox.y).toBeGreaterThanOrEqual(lane.box.y + 38);
        expect(m.header.attributionBox.x + W).toBeLessThanOrEqual(m.chartBox.x);
        // The same on a lane with no tab (no title): clear of the lane's top inset.
        expect(lane.tab).not.toBeNull();
    });

    it('takes the last lane of several', async () => {
        const m = await lay({ lanes: ['Platform engineering', 'Growth marketing'] });
        const last = m.swimlanes[1];
        expect(m.header.attributionBox.y).toBe(last.box.y + last.box.height - 10 - H);
    });

    it('names an isolated region last: its last lane, at x 10, inside the region frame', async () => {
        const host = [
            'nowline v1',
            '',
            'include "./child.nowline" roadmap:isolate',
            '',
            'roadmap r "R" start:2026-01-05 scale:1w',
            '',
            'swimlane core "Core platform"',
            '  item api "API" duration:6w',
        ].join('\n');
        const child = [
            'nowline v1',
            '',
            'roadmap child "Child" start:2026-01-05 scale:1w',
            '',
            'swimlane a "Plugins"',
            '  item alpha "Alpha" duration:3w',
            'swimlane b "Extensions"',
            '  item bravo "Bravo" duration:1w',
        ].join('\n');
        const { file, resolved } = await parseAndResolve(
            host,
            '/virtual/test.nowline',
            async () => child,
        );
        const m = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
        const [region] = m.includes;
        const last = region.nestedSwimlanes[1];
        expect(m.attribution.slot).toBe('swimlane');
        expect(lastLeafLane(m.swimlanes, m.includes)).toBe(last);
        expect(m.header.attributionBox.x).toBe(last.box.x + 10);
        expect(m.header.attributionBox.y).toBe(last.box.y + last.box.height - 10 - H);
        // Inside the region's dashed frame (x 8) and above its bottom inset.
        expect(m.header.attributionBox.x).toBeGreaterThan(region.box.x + 8);
        expect(m.header.attributionBox.y + H).toBeLessThan(region.box.y + region.box.height - 10);
    });

    it('keeps the footnote panel below the lane: the mark stays in the lane', async () => {
        const m = await lay({ extra: 'footnote f1 "Note one" on:i0' });
        const [lane] = m.swimlanes;
        expect(m.footnotes.entries.length).toBeGreaterThan(0);
        expect(m.attribution.slot).toBe('swimlane');
        expect(m.header.attributionBox.y + H).toBeLessThanOrEqual(lane.box.y + lane.box.height);
        // The canvas ends one gutter under the panel.
        expect(m.height).toBe(m.footnotes.box.y + m.footnotes.box.height + G);
    });

    it.each(['bottom', 'both'])(
        'timeline-position:%s puts its tick panel under the lane; the mark stays in the lane',
        async (position) => {
            const m = await lay({ config: style('auto', `timeline-position:${position}`) });
            const [lane] = m.swimlanes;
            expect(m.timeline.bottomTickPanelY).toBeDefined();
            expect(m.attribution.slot).toBe('swimlane');
            expect(m.header.attributionBox.y + H).toBeLessThanOrEqual(lane.box.y + lane.box.height);
            expect(m.height).toBe(contentBottom(m) + G);
        },
    );

    it('with no header card, a wide enough lane tab gives the mark its column', async () => {
        const m = await lay({
            roadmap: 'roadmap r "" start:2026-01-05 scale:1w',
            lanes: ['Platform engineering and delivery'],
        });
        expect(m.header.cardBox.width).toBe(0);
        expect(m.chartBox.x).toBeGreaterThanOrEqual(10 + W);
        expect(m.attribution.slot).toBe('swimlane');
    });
});

describe('attribution-position: header', () => {
    const LONG_AUTHOR = 'A very long author name for this card';

    it('with a card, draws at its bottom-right, on a row of its own when the text reaches the mark', async () => {
        const grown = await lay({ config: style('header') });
        expect(grown.attribution.slot).toBe('header');
        const card = grown.header.cardBox;
        const box = grown.header.attributionBox;
        // Bottom-right: the card's right padding and the last text row's baseline.
        expect(box.x + W).toBeCloseTo(card.x + card.width - 16, 9);
        expect(box.y + 8.8).toBeCloseTo(card.y + card.height - 14, 9);
        // A short title and author end past the mark's left edge: a new row.
        const base = await lay({ config: style('bottom') });
        expect(card.height).toBe(base.header.cardBox.height + 14);
    });

    it('a long author wraps, and the short last line leaves the mark its row: no growth', async () => {
        const roadmap = `roadmap r "Roadmap" author:"${LONG_AUTHOR}" start:2026-01-05 scale:1w`;
        const m = await lay({ config: style('header'), roadmap });
        const base = await lay({ config: style('bottom'), roadmap });
        expect(m.attribution.slot).toBe('header');
        expect(m.header.authorLines.length).toBeGreaterThan(1);
        expect(m.header.cardBox.height).toBe(base.header.cardBox.height);
        const { cardBox, attributionBox } = m.header;
        expect(attributionBox.y + 8.8).toBeCloseTo(cardBox.y + cardBox.height - 14, 9);
        // The last author line, which shares the mark's row, ends a gutter short of it.
        const last = m.header.authorLines.at(-1) ?? '';
        expect(cardBox.x + 16 + estimateTextWidth(last, 11) + G).toBeLessThanOrEqual(
            attributionBox.x,
        );
    });

    it('moves the chart down by the row the card grew (beside): at most 14 px', async () => {
        const header = await lay({ config: style('header') });
        const bottom = await lay({ config: style('bottom') });
        const dy = header.timeline.box.y - bottom.timeline.box.y;
        expect(dy).toBeGreaterThanOrEqual(0);
        expect(dy).toBeLessThanOrEqual(14);
    });

    it('a long title wraps and the card grows once, never more', async () => {
        const title =
            'A roadmap with a very long title that wraps over several lines of the header card';
        const a = await lay({
            config: style('header'),
            roadmap: `roadmap r "${title}" author:"Acme" start:2026-01-05 scale:1w`,
        });
        const b = await lay({
            config: style('bottom'),
            roadmap: `roadmap r "${title}" author:"Acme" start:2026-01-05 scale:1w`,
        });
        expect(a.header.titleLines.length).toBeGreaterThan(1);
        expect(a.header.cardBox.height - b.header.cardBox.height).toBeLessThanOrEqual(14);
        const box = a.header.attributionBox;
        // The mark is below every text line: the last line's baseline is a row above.
        expect(box.y + 8.8).toBe(a.header.cardBox.y + a.header.cardBox.height - 14);
    });

    it('above, a normal band has nothing on the mark row: no growth', async () => {
        const m = await lay({ config: 'default roadmap header-position:above' });
        expect(m.attribution.slot).toBe('header');
        expect(m.header.cardBox.height).toBe(72);
        expect(m.header.attributionBox.y).toBeCloseTo(72 - 14 - 8.8, 9);
        expect(m.header.attributionBox.x + W).toBeCloseTo(m.width - 16, 9);
        expect(m.height).toBe(contentBottom(m) + G);
    });

    it('above, a title wrapped to two lines puts text on the mark row: the band grows a row', async () => {
        const title = 'A roadmap with a very long title that wraps over several lines of the card';
        const m = await lay({
            config: 'default roadmap header-position:above',
            roadmap: `roadmap r "${title}" author:"Acme" start:2026-01-05 scale:1w`,
        });
        const plain = await lay({
            config: 'default roadmap header-position:above attribution-position:bottom',
            roadmap: `roadmap r "${title}" author:"Acme" start:2026-01-05 scale:1w`,
        });
        expect(m.attribution.slot).toBe('header');
        expect(m.header.cardBox.height).toBeGreaterThan(plain.header.cardBox.height);
        expect(m.timeline.box.y).toBeGreaterThan(plain.timeline.box.y);
    });

    it('with no card, the empty top-left cell takes the mark when the column and rows allow', async () => {
        const m = await lay({
            config: style('header'),
            roadmap: 'roadmap r "" start:2026-01-05 scale:1w',
            lanes: ['Platform engineering and delivery'],
        });
        expect(m.header.cardBox.width).toBe(0);
        expect(m.attribution.slot).toBe('header');
        expect(m.attribution.fallback).toBeUndefined();
        const box = m.header.attributionBox;
        expect(box.x).toBe(10);
        // Its bottom is the header rows' bottom, with the card's 4 px top inset above it.
        expect(box.y).toBeGreaterThanOrEqual(4);
        expect(box.y + H).toBeGreaterThanOrEqual(
            m.timeline.tickPanelY + m.timeline.tickPanelHeight,
        );
    });
});

describe('attribution-position: bottom', () => {
    it('is the band under the content: a gutter above and below the mark', async () => {
        const m = await lay({ config: style('bottom') });
        expect(m.attribution.slot).toBe('bottom');
        expect(m.attribution.fallback).toBeUndefined();
        expect(m.header.attributionBox).toEqual(m.attribution.bottomBox);
        expect(m.header.attributionBox.x).toBeCloseTo(m.width - G - W, 9);
        expect(m.header.attributionBox.y).toBe(contentBottom(m) + G);
        expect(m.header.attributionBox.height).toBeCloseTo(H, 9);
        expect(m.height).toBe(contentBottom(m) + ATTRIBUTION_BAND_PX);
    });

    it('costs the swimlane slot nothing but its band: 23.44 px', async () => {
        const auto = await lay({});
        const bottom = await lay({ config: style('bottom') });
        expect(bottom.height - auto.height).toBeCloseTo(ATTRIBUTION_BAND_EXTRA_PX, 9);
    });
});

describe('attribution-position: fallback', () => {
    // A card-less header sizes the label column by the lane tabs alone, so a
    // short lane title leaves under 86.164 px (D5: the column is not floored).
    const NO_CARD = 'roadmap r "" start:2026-01-05 scale:1w';

    it('auto with no room takes the bottom band, with no notice', async () => {
        const m = await lay({ roadmap: NO_CARD, lanes: ['A'] });
        expect(m.chartBox.x).toBeLessThan(10 + W);
        expect(m.attribution.slot).toBe('bottom');
        expect(m.attribution.fallback).toBeUndefined();
        expect(collectLayoutInsights(m).filter((i) => i.code === 'NL.I1009')).toEqual([]);
    });

    it('explicit swimlane with no room falls back to the band and says so (NL.I1009)', async () => {
        const m = await lay({ config: style('swimlane'), roadmap: NO_CARD, lanes: ['A'] });
        expect(m.attribution.requested).toBe('swimlane');
        expect(m.attribution.slot).toBe('bottom');
        expect(m.attribution.fallback).toEqual({ from: 'swimlane' });
        expect(m.height).toBe(contentBottom(m) + ATTRIBUTION_BAND_PX);
        const insights = collectLayoutInsights(m).filter((i) => i.code === 'NL.I1009');
        expect(insights).toHaveLength(1);
        expect(insights[0].severity).toBe('info');
        expect(insights[0].message).toBe(
            `attribution-position: swimlane has no room in the last swimlane; the "Powered by nowline" mark draws at the bottom instead.`,
        );
    });

    it('explicit swimlane above the chart has no label column: the band', async () => {
        const m = await lay({
            config: 'default roadmap header-position:above attribution-position:swimlane',
        });
        expect(m.attribution.slot).toBe('bottom');
        expect(m.attribution.fallback).toEqual({ from: 'swimlane' });
        // The wording holds here too: with the header above there is no tab column to sit under.
        const [insight] = collectLayoutInsights(m).filter((i) => i.code === 'NL.I1009');
        expect(insight.message).toBe(
            `attribution-position: swimlane has no room in the last swimlane; the "Powered by nowline" mark draws at the bottom instead.`,
        );
    });

    it('explicit header with no card and no room falls back to the band and says so', async () => {
        const m = await lay({
            config: 'default roadmap header-position:above attribution-position:header',
            roadmap: NO_CARD,
        });
        expect(m.header.cardBox.width).toBe(0);
        expect(m.attribution.slot).toBe('bottom');
        expect(m.attribution.fallback).toEqual({ from: 'header' });
        const [insight] = collectLayoutInsights(m).filter((i) => i.code === 'NL.I1009');
        expect(insight.message).toBe(
            'attribution-position: header has no room: the roadmap has no header card and the top-left corner is too small; the "Powered by nowline" mark draws at the bottom instead.',
        );
    });

    it('explicit header with a card never falls back (the card grows)', async () => {
        const m = await lay({ config: style('header') });
        expect(m.attribution.slot).toBe('header');
        expect(m.attribution.fallback).toBeUndefined();
    });

    it('explicit bottom never falls back', async () => {
        const m = await lay({ config: style('bottom'), roadmap: NO_CARD, lanes: ['A'] });
        expect(m.attribution.slot).toBe('bottom');
        expect(m.attribution.fallback).toBeUndefined();
    });
});

describe('the last leaf lane', () => {
    const lane = (
        y: number,
        height: number,
        nested: PositionedSwimlane[] = [],
    ): PositionedSwimlane =>
        ({
            title: 'L',
            box: { x: 0, y, width: 100, height },
            bandIndex: 0,
            children: [],
            nested,
        }) as unknown as PositionedSwimlane;

    it('descends into nested lanes: a leaf has none', () => {
        const inner = lane(150, 50);
        const outer = lane(0, 200, [lane(10, 100), inner]);
        expect(lastLeafLane([outer], [])).toBe(inner);
    });

    it('takes the greatest bottom, the later lane on a tie, and an isolated region counts', () => {
        const a = lane(0, 100);
        const b = lane(100, 100);
        const inRegion = lane(200, 100);
        expect(lastLeafLane([a, b], [])).toBe(b);
        expect(lastLeafLane([a, b], [{ nestedSwimlanes: [inRegion] }])).toBe(inRegion);
        const tied = lane(150, 50);
        expect(lastLeafLane([b, tied], [])).toBe(tied);
        expect(lastLeafLane([], [])).toBeUndefined();
    });
});

describe('paginate: the foot band', () => {
    /** Eight lanes, tall enough to split at a few hundred px. */
    async function tall(config = ''): Promise<PositionedRoadmap> {
        const lanes = Array.from({ length: 8 }, (_, i) => [
            `swimlane l${i} "Lane ${i}"`,
            `  item i${i} "Item ${i}" duration:3w`,
        ]).flat();
        const { file, resolved } = await parseAndResolve(
            [
                'nowline v1',
                '',
                ...(config ? ['config', config, ''] : []),
                'roadmap r "Tall" author:"Acme" start:2026-01-05 scale:1w',
                '',
                ...lanes,
            ].join('\n'),
        );
        return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    }

    it('a split of a swimlane-slot export has no band on any page: the mark is in each last lane', async () => {
        const m = await tall();
        expect(m.attribution.slot).toBe('swimlane');
        const bands = pageBands(m);
        // The foot band holds only the tail: no tick panel here, so one gutter.
        expect(bands.footA.y1 - bands.footA.y0).toBe(G);
        const plan = paginate(m, { pageHeightPx: 320 });
        expect(plan.pages.length).toBeGreaterThan(1);
        expect(plan.footExtraPx).toBe(0);
        for (const page of plan.pages) {
            expect(page.attribution?.kind).toBe('lane');
            if (page.attribution?.kind !== 'lane') continue;
            // Inside the page's lane area, in the label column.
            expect(page.attribution.box.x).toBe(10);
            expect(page.attribution.box.y).toBeGreaterThanOrEqual(bands.laneTop);
            expect(page.attribution.box.y + H).toBeLessThanOrEqual(
                bands.laneTop + page.inset + (page.y1 - page.y0),
            );
        }
    });

    it('the bottom slot keeps the band on every page', async () => {
        const m = await tall(style('bottom'));
        const bands = pageBands(m);
        expect(bands.footA.y1 - bands.footA.y0).toBeCloseTo(ATTRIBUTION_BAND_PX, 9);
        const plan = paginate(m, { pageHeightPx: 320 });
        expect(plan.pages.length).toBeGreaterThan(1);
        for (const page of plan.pages)
            expect(page.attribution).toEqual({ kind: 'band', extraPx: 0 });
    });

    it('the header slot repeats the mark with the head band, with no band', async () => {
        const m = await tall(style('header'));
        const plan = paginate(m, { pageHeightPx: 320 });
        expect(plan.pages.length).toBeGreaterThan(1);
        expect(plan.footExtraPx).toBe(0);
        for (const page of plan.pages) expect(page.attribution).toEqual({ kind: 'head' });
    });

    it('a footnotes-only page of a swimlane export has no lane: it takes a band of its own', async () => {
        const items = 'swimlane a "Platform engineering"\n  item s0 "Step" duration:3w';
        const notes = Array.from({ length: 8 }, (_, i) => `footnote f${i} "Note ${i}" on:s0`).join(
            '\n',
        );
        const { file, resolved } = await parseAndResolve(
            `nowline v1\n\nroadmap r "F" author:"Acme" start:2026-01-05 scale:1w\n\n${items}\n${notes}\n`,
        );
        const m = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
        const bands = pageBands(m);
        const pageHeightPx = bands.laneTop + 96 + G + 90;
        const plan = paginate(m, { pageHeightPx });
        const onlyNotes = plan.pages.filter((p) => p.y1 <= p.y0);
        expect(onlyNotes.length).toBeGreaterThan(0);
        for (const page of onlyNotes) {
            expect(page.attribution).toEqual({ kind: 'band', extraPx: ATTRIBUTION_BAND_EXTRA_PX });
        }
        expect(plan.pages[0].attribution?.kind).toBe('lane');
    });
});

describe('paginate: a lane page with no room for the mark', () => {
    const HOST = [
        'nowline v1',
        '',
        'include "./child.nowline" roadmap:isolate',
        '',
        '{config}roadmap r "R" start:2026-01-05 scale:1w',
        '',
        'swimlane core "Core platform"',
        '  item api "API" duration:6w',
    ].join('\n');
    const CHILD = [
        'nowline v1',
        '',
        'roadmap child "Child" start:2026-01-05 scale:1w',
        '',
        'swimlane a "Plugins"',
        '  item alpha "Alpha" duration:3w',
        'swimlane b "Extensions"',
        '  item bravo "Bravo" duration:1w',
    ].join('\n');

    async function region(config = ''): Promise<PositionedRoadmap> {
        const host = HOST.replace('{config}', config ? `config\n${config}\n\n` : '');
        const { file, resolved } = await parseAndResolve(
            host,
            '/virtual/test.nowline',
            async () => CHILD,
        );
        return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    }

    /** The first page height in the sweep at which some lane page has no room. */
    function squeeze(m: PositionedRoadmap) {
        for (let h = 120; h <= 600; h += 4) {
            const plan = paginate(m, { pageHeightPx: h });
            if (plan.footExtraPx > 0) return { h, plan };
        }
        throw new Error('no page height leaves a lane page without room');
    }

    it('re-packs the whole export with the band, so every page draws at the bottom', async () => {
        const m = await region();
        const { plan } = squeeze(m);
        expect(plan.footExtraPx).toBeCloseTo(ATTRIBUTION_BAND_EXTRA_PX, 9);
        for (const page of plan.pages)
            expect(page.attribution).toEqual({ kind: 'band', extraPx: 0 });
        // `auto` says nothing: the notice is for an explicit slot.
        expect(plan.notices.filter((n) => n.startsWith('attribution-position'))).toEqual([]);
        // The foot band holds the band again.
        const bands = pageBands(m, plan.footExtraPx);
        expect(bands.footA.y1 - bands.footA.y0).toBeCloseTo(ATTRIBUTION_BAND_PX, 9);
    });

    it('an explicit swimlane names the pages that had no room', async () => {
        const m = await region(style('swimlane'));
        expect(m.attribution.requested).toBe('swimlane');
        const { plan } = squeeze(m);
        const [notice] = plan.notices.filter((n) => n.startsWith('attribution-position'));
        expect(notice).toMatch(
            /^attribution-position: swimlane has no room in the last swimlane on pages? [\d, and]+; the "Powered by nowline" mark draws at the bottom of every page\.$/,
        );
    });

    it('names the pages of the re-packed export, not of the pass before it', async () => {
        const m = await region(style('swimlane'));
        // 164 px: the lane pass found no room on its pages 2 and 5, but the band
        // pass that draws (a shorter body) cuts the lanes differently, and the
        // slide holding that last lane is page 7 of 7.
        const plan = paginate(m, { pageHeightPx: 164, locale: 'en-US' });
        expect(plan.pages).toHaveLength(7);
        const [notice] = plan.notices.filter((n) => n.startsWith('attribution-position'));
        expect(notice).toBe(
            'attribution-position: swimlane has no room in the last swimlane on pages 2 and 7; the "Powered by nowline" mark draws at the bottom of every page.',
        );
    });

    it('a height with room for every lane page keeps the lane slot and no notice', async () => {
        const m = await region(style('swimlane'));
        const plan = paginate(m, { pageHeightPx: 1000 });
        expect(plan.footExtraPx).toBe(0);
        expect(plan.notices.filter((n) => n.startsWith('attribution-position'))).toEqual([]);
    });
});

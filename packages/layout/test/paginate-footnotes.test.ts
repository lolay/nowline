// Footnotes flow entry by entry (specs/paged-export-refinements.md D7): from
// the last lane page on, each page takes entries while its lane slice, inset,
// the panel's gap and header, and the entries so far fit the body; the rest
// continue on the next page. The `block` mode counts the panel as one block.

import { describe, expect, it } from 'vitest';
import {
    ATTRIBUTION_BAND_EXTRA_PX,
    footnoteEntryTop,
    layoutRoadmap,
    type PagePlan,
    type PositionedRoadmap,
    pageBands,
    paginate,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const COUNT = 6;

async function lay(notes: number): Promise<PositionedRoadmap> {
    const footnotes = Array.from(
        { length: notes },
        (_, i) => `footnote f${i + 1} "Note ${i + 1}" on:a`,
    ).join('\n');
    const { file, resolved } = await parseAndResolve(
        [
            'nowline v1',
            'roadmap r "Footnotes" start:2026-01-05 scale:1w',
            'swimlane s "Lane"',
            '  item a "A" duration:2w',
            footnotes,
        ].join('\n'),
    );
    return layoutRoadmap(file, resolved, { theme: 'light', today: new Date(Date.UTC(2026, 0, 5)) });
}

/** Page geometry for a one-lane roadmap: what a page height buys the footnotes. */
function geometry(model: PositionedRoadmap) {
    const bands = pageBands(model);
    const entries = model.footnotes.entries;
    const tops = entries.map(footnoteEntryTop);
    const panel = bands.footnotes;
    if (!panel) throw new Error('no footnote panel');
    const header = bands.footnoteGap + tops[0] - panel.y0;
    const laneHeight = bands.laneBottom - bands.laneTop;
    const frame = bands.laneTop + (bands.footA.y1 - bands.footA.y0);
    const footB = bands.footB ? bands.footB.y1 - bands.footB.y0 : 0;
    /** The room the entries `[from, to)` take, with the panel's gap and header. */
    const span = (from: number, to: number): number =>
        header + (to < entries.length ? tops[to] : panel.y1) - tops[from];
    const room = (k: number): number => span(0, k);
    /** A page height whose last lane page has `extra` px under the lane slice. */
    const pageHeight = (extra: number): number => frame + footB + laneHeight + extra;
    return { entries, room, span, pageHeight, body: laneHeight };
}

function shown(plan: PagePlan): Array<[number, number] | null> {
    return plan.pages.map((p) => (p.footnotes ? [p.footnotes.from, p.footnotes.to] : null));
}

describe('paginate: footnotes flow entry by entry', () => {
    it('puts all entries on the last lane page when they fit', async () => {
        const model = await lay(COUNT);
        const g = geometry(model);
        const plan = paginate(model, { pageHeightPx: g.pageHeight(g.room(COUNT)) });
        expect(shown(plan)).toEqual([[0, COUNT]]);
        expect(plan.notices).toEqual([]);
    });

    it('puts one entry on the last lane page when only the first fits', async () => {
        const model = await lay(COUNT);
        const g = geometry(model);
        const plan = paginate(model, { pageHeightPx: g.pageHeight(g.room(1)) });
        expect(plan.pages[0].footnotes).toEqual({ from: 0, to: 1 });
        // The rest follow on pages of their own, each repeating the header, none empty.
        const rest = shown(plan).slice(1);
        expect(rest.length).toBeGreaterThan(0);
        expect(rest[0]?.[0]).toBe(1);
        expect(rest[rest.length - 1]?.[1]).toBe(COUNT);
        for (const part of rest) expect(part).not.toBeNull();
        for (const page of plan.pages.slice(1)) expect(page.y1).toBe(page.y0);
        expect(plan.notices).toEqual([]);
    });

    it('moves every entry on when not even the first fits the last lane page', async () => {
        const model = await lay(COUNT);
        const g = geometry(model);
        const plan = paginate(model, { pageHeightPx: g.pageHeight(g.room(1) - 1) });
        expect(plan.pages[0].footnotes).toBeUndefined();
        expect(shown(plan).slice(1)[0]?.[0]).toBe(0);
        const last = shown(plan).at(-1);
        expect(last?.[1]).toBe(COUNT);
    });

    it('fills every page with as many entries as fit, in order, each once', async () => {
        const model = await lay(COUNT);
        const g = geometry(model);
        const extra = g.room(2);
        const plan = paginate(model, { pageHeightPx: g.pageHeight(extra) });
        const parts = shown(plan).filter((p): p is [number, number] => p !== null);
        // The last lane page takes two; every page after takes all that fit its body.
        expect(parts[0]).toEqual([0, 2]);
        const body = g.body + extra;
        let next = 2;
        for (const [from, to] of parts.slice(1)) {
            expect(from).toBe(next);
            expect(g.span(from, to)).toBeLessThanOrEqual(body);
            if (to < COUNT) expect(g.span(from, to + 1)).toBeGreaterThan(body);
            next = to;
        }
        expect(next).toBe(COUNT);
    });

    it('counts the panel as one block in block mode', async () => {
        const model = await lay(COUNT);
        const g = geometry(model);
        // The panel fits a page of its own but not beside the lane.
        const pageHeightPx = g.pageHeight(g.room(COUNT) - 1);
        const block = paginate(model, { pageHeightPx, footnotes: 'block' });
        expect(shown(block)).toEqual([null, [0, COUNT]]);
        // The flow fills the lane page first and never needs more pages.
        const flow = paginate(model, { pageHeightPx });
        expect(flow.pages[0].footnotes?.from).toBe(0);
        expect(flow.pages[0].footnotes?.to).toBeGreaterThan(0);
        expect(flow.pages).toHaveLength(block.pages.length);
        // The whole panel on the last lane page: the same in both modes.
        const whole = g.pageHeight(g.room(COUNT));
        expect(shown(paginate(model, { pageHeightPx: whole, footnotes: 'block' }))).toEqual([
            [0, COUNT],
        ]);
    });

    it('draws an entry taller than a page alone, with a notice', async () => {
        const model = await lay(3);
        const bands = pageBands(model);
        // A body so short that no entry fits it (the lane breaks at the page edge too).
        // Its lane page has no room for the mark, so the export takes the
        // attribution band (`ATTRIBUTION_BAND_EXTRA_PX`) in the foot band.
        const frame = bands.laneTop + (bands.footA.y1 - bands.footA.y0);
        const footB = bands.footB ? bands.footB.y1 - bands.footB.y0 : 0;
        const plan = paginate(model, {
            pageHeightPx: frame + footB + ATTRIBUTION_BAND_EXTRA_PX + 20,
        });
        const parts = shown(plan).filter((p) => p !== null);
        expect(parts).toEqual([
            [0, 1],
            [1, 2],
            [2, 3],
        ]);
        const notices = plan.notices.filter((n) => n.includes('is taller than a page; it goes'));
        expect(notices).toHaveLength(3);
        expect(notices[0]).toContain('footnote 1');
    });

    it('has no footnote part for a roadmap without footnotes', async () => {
        const model = await lay(0);
        const plan = paginate(model, { pageHeightPx: 400 });
        expect(shown(plan).every((p) => p === null)).toBe(true);
    });
});

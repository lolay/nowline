// Forced page breaks in `paginate` (specs/paged-export.md D6, "Forced breaks"):
// each lane in `forcedBreaks` starts a page, a top-level lane at its block
// start (fit or not) and a lane inside an isolated include region as a cut at
// its top. The first lane on the roadmap does nothing, a lane taller than a page
// still breaks inside itself, and no id changes nothing.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PagePlan,
    type PositionedRoadmap,
    pageBands,
    pageBody,
    paginate,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const TESTS = path.resolve(import.meta.dirname, '../../../tests');
const TODAY = new Date(Date.UTC(2026, 1, 9));

async function layFile(name: string): Promise<PositionedRoadmap> {
    const abs = path.join(TESTS, name);
    const { file, resolved } = await parseAndResolve(await fs.readFile(abs, 'utf8'), abs, (p) =>
        fs.readFile(p, 'utf8'),
    );
    return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
}

async function laySource(lines: string[]): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(lines.join('\n'));
    return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
}

/** A page height whose body holds `px` of lanes. */
function pageHeightFor(model: PositionedRoadmap, px: number): number {
    const bands = pageBands(model);
    return pageBody(bands, 0) * -1 + px;
}

/** The top of every top-level lane, by id. */
function laneTops(model: PositionedRoadmap): Record<string, number> {
    return Object.fromEntries(
        model.swimlanes.flatMap((l) => (l.id ? [[l.id, l.box.y] as const] : [])),
    );
}

/** The id of the lane or region whose box starts at `y`, among top-level lanes. */
function startsAt(plan: PagePlan, model: PositionedRoadmap): Array<string | undefined> {
    const tops = laneTops(model);
    return plan.pages.map((p) => Object.entries(tops).find(([, y]) => y === p.y0)?.[0]);
}

describe('paginate: forced breaks on tests/partner-multi.nowline', () => {
    it('packs two pages with no breaks (today)', async () => {
        const model = await layFile('partner-multi.nowline');
        const tops = laneTops(model);
        // A page body that holds two lanes and a bit: plugin + docs, then support.
        const body = tops.support - tops.plugin + 20;
        const plan = paginate(model, { pageHeightPx: pageHeightFor(model, body) });
        expect(plan.pages).toHaveLength(2);
        expect(startsAt(plan, model)).toEqual(['plugin', 'support']);
    });

    it('starts a page at each listed lane: docs and support give 3 pages, each starting with one', async () => {
        const model = await layFile('partner-multi.nowline');
        const tops = laneTops(model);
        const body = tops.support - tops.plugin + 20;
        const plan = paginate(model, {
            pageHeightPx: pageHeightFor(model, body),
            forcedBreaks: ['docs', 'support'],
        });
        expect(plan.pages).toHaveLength(3);
        expect(startsAt(plan, model)).toEqual(['plugin', 'docs', 'support']);
        // The pages tile the lane area with no gap or overlap.
        expect(plan.pages[0].y0).toBe(plan.laneTop);
        for (let i = 1; i < plan.pages.length; i++) {
            expect(plan.pages[i].y0).toBe(plan.pages[i - 1].y1);
        }
        expect(plan.pages[2].y1).toBe(plan.laneBottom);
    });

    it('takes a set as well as a list, and an id more than once', async () => {
        const model = await layFile('partner-multi.nowline');
        const pageHeightPx = pageHeightFor(model, 5000);
        const fromList = paginate(model, { pageHeightPx, forcedBreaks: ['docs', 'docs'] });
        const fromSet = paginate(model, { pageHeightPx, forcedBreaks: new Set(['docs']) });
        expect(fromList.pages).toEqual(fromSet.pages);
        expect(fromList.pages).toHaveLength(2);
    });

    it('breaks even where everything fits one page', async () => {
        const model = await layFile('partner-multi.nowline');
        const pageHeightPx = pageHeightFor(model, 5000);
        expect(paginate(model, { pageHeightPx }).pages).toHaveLength(1);
        expect(paginate(model, { pageHeightPx, forcedBreaks: ['support'] }).pages).toHaveLength(2);
    });

    it('does nothing for the first lane: no empty first page', async () => {
        const model = await layFile('partner-multi.nowline');
        const pageHeightPx = pageHeightFor(model, 5000);
        const base = paginate(model, { pageHeightPx });
        const first = paginate(model, { pageHeightPx, forcedBreaks: ['plugin'] });
        expect(first.pages).toEqual(base.pages);
        const both = paginate(model, { pageHeightPx, forcedBreaks: ['plugin', 'docs'] });
        expect(both.pages).toHaveLength(2);
        expect(both.pages[0].y1 - both.pages[0].y0).toBeGreaterThan(0);
    });

    it('is today with an empty list', async () => {
        const model = await layFile('partner-multi.nowline');
        const tops = laneTops(model);
        const pageHeightPx = pageHeightFor(model, tops.support - tops.plugin + 20);
        expect(paginate(model, { pageHeightPx, forcedBreaks: [] })).toEqual(
            paginate(model, { pageHeightPx }),
        );
    });
});

describe('paginate: forced breaks inside an isolated include region', () => {
    it('breaks before a listed lane of the region and repeats the region head', async () => {
        const model = await layFile('paged-include.nowline');
        expect(model.includes).toHaveLength(1);
        const region = model.includes[0];
        const lanes = region.nestedSwimlanes;
        expect(lanes.map((l) => l.id)).toEqual(['onboarding', 'integration', 'certification']);
        const integration = lanes[1];
        // A page tall enough for everything: only the forced cut breaks.
        const pageHeightPx = pageHeightFor(model, 20000);
        expect(paginate(model, { pageHeightPx }).pages).toHaveLength(1);
        const plan = paginate(model, { pageHeightPx, forcedBreaks: ['integration'] });
        expect(plan.pages).toHaveLength(2);
        expect(plan.pages[0].y1).toBe(integration.box.y);
        expect(plan.pages[1].y0).toBe(integration.box.y);
        // The continuation reserves the region's head band, as at any break in a region.
        expect(plan.pages[1].inset).toBeGreaterThan(0);
        expect(plan.pages[0].inset).toBe(0);
    });

    it('starts a page at each of two listed region lanes', async () => {
        const model = await layFile('paged-include.nowline');
        const [, integration, certification] = model.includes[0].nestedSwimlanes;
        const plan = paginate(model, {
            pageHeightPx: pageHeightFor(model, 20000),
            forcedBreaks: ['integration', 'certification'],
        });
        expect(plan.pages.map((p) => p.y0)).toEqual([
            plan.laneTop,
            integration.box.y,
            certification.box.y,
        ]);
    });

    it('starts the region itself on a page when its first lane is listed', async () => {
        const model = await layFile('paged-include.nowline');
        const region = model.includes[0];
        const plan = paginate(model, {
            pageHeightPx: pageHeightFor(model, 20000),
            forcedBreaks: ['onboarding'],
        });
        expect(plan.pages).toHaveLength(2);
        expect(plan.pages[1].y0).toBe(region.box.y);
        expect(plan.pages[1].inset).toBe(0);
    });

    it('still breaks a region taller than a page, with a listed lane inside it', async () => {
        const model = await layFile('paged-include.nowline');
        const region = model.includes[0];
        const certification = region.nestedSwimlanes[2];
        const body = (certification.box.y - region.box.y) / 2;
        const pageHeightPx = pageHeightFor(model, body + region.box.y - pageBands(model).laneTop);
        const plain = paginate(model, { pageHeightPx });
        const plan = paginate(model, { pageHeightPx, forcedBreaks: ['certification'] });
        expect(plain.pages.length).toBeGreaterThan(1);
        // A page starts exactly at the listed lane; every cut before it is the plain plan's.
        expect(plan.pages.map((p) => p.y0)).toContain(certification.box.y);
        const before = plan.pages.filter((p) => p.y1 <= certification.box.y);
        for (const p of before) expect(p.y1 - p.y0 + p.inset).toBeLessThanOrEqual(body * 2 + 1);
        for (let i = 1; i < plan.pages.length; i++) {
            expect(plan.pages[i].y0).toBe(plan.pages[i - 1].y1);
        }
    });
});

describe('paginate: forced breaks and a lane taller than a page', () => {
    // `tall` is 1004 px of twelve rows: far taller than a 400 px body; `small` and `last` are 96 px.
    const items = Array.from({ length: 12 }, (_, i) => `    item t${i} "Task ${i}" duration:2w`);
    const source = [
        'nowline v1',
        'roadmap r "Tall" start:2026-01-05 scale:1w',
        'anchor go date:2026-01-05',
        'swimlane small "Small"',
        '  item s "S" duration:2w after:go',
        'swimlane tall "Tall"',
        '  parallel after:go',
        ...items,
        'swimlane last "Last"',
        '  item l "L" duration:2w after:go',
    ];

    it('starts the tall lane on a page and still breaks inside it', async () => {
        const model = await laySource(source);
        const [small, tall, last] = model.swimlanes;
        expect(tall.box.height).toBeGreaterThan(900);
        const plan = paginate(model, {
            pageHeightPx: pageHeightFor(model, 400),
            forcedBreaks: ['tall'],
        });
        // `small` alone on page 1, then the tall lane across pages, from its own top.
        expect(plan.pages[0]).toMatchObject({ y0: small.box.y, y1: tall.box.y });
        expect(plan.pages[1].y0).toBe(tall.box.y);
        const inside = plan.pages.filter((p) => p.y0 >= tall.box.y && p.y0 < last.box.y);
        expect(inside.length).toBeGreaterThan(2);
        for (const p of inside) expect(p.y1 - p.y0 + p.inset).toBeLessThanOrEqual(400);
        expect(plan.pages[plan.pages.length - 1].y1).toBe(plan.laneBottom);
    });

    it('starts the lane after the tall one on a page of its own', async () => {
        const model = await laySource(source);
        const last = model.swimlanes[2];
        const pageHeightPx = pageHeightFor(model, 400);
        const plain = paginate(model, { pageHeightPx });
        const forced = paginate(model, { pageHeightPx, forcedBreaks: ['last'] });
        // Unforced, `last` shares the page the tall lane ends on; forced, it starts one.
        expect(plain.pages[plain.pages.length - 1].y0).toBeLessThan(last.box.y);
        expect(forced.pages[forced.pages.length - 1].y0).toBe(last.box.y);
        expect(forced.pages).toHaveLength(plain.pages.length + 1);
    });
});

describe('paginate: forced breaks with footnotes', () => {
    it('keeps every page inside the body and puts the footnotes on the last page', async () => {
        const model = await laySource([
            'nowline v1',
            'roadmap r "Notes" start:2026-01-05 scale:1w',
            'swimlane a "A"',
            '  item ia "IA" duration:2w',
            'swimlane b "B"',
            '  item ib "IB" duration:2w',
            'footnote f1 "Note" on:ia',
        ]);
        const plan = paginate(model, {
            pageHeightPx: pageHeightFor(model, 4000),
            forcedBreaks: ['b'],
        });
        expect(plan.pages).toHaveLength(2);
        expect(plan.pages[0].footnotes).toBeUndefined();
        expect(plan.pages[1].footnotes).toEqual({ from: 0, to: 1 });
    });
});

describe('paginate: forced breaks with --split', () => {
    // Each piece of a split is laid out as its own window (`from`/`until`) and paginated
    // on its own; the breaks apply inside each one.
    const pieces = [
        { from: undefined, until: new Date(Date.UTC(2026, 1, 15)) },
        { from: new Date(Date.UTC(2026, 1, 16)), until: undefined },
    ];

    it('starts a page at each listed lane in every piece', async () => {
        const abs = path.join(TESTS, 'partner-multi.nowline');
        for (const piece of pieces) {
            const { file, resolved } = await parseAndResolve(await fs.readFile(abs, 'utf8'), abs);
            const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY, ...piece });
            const pageHeightPx = pageHeightFor(model, 5000);
            const plain = paginate(model, { pageHeightPx });
            const forced = paginate(model, { pageHeightPx, forcedBreaks: ['docs', 'support'] });
            expect(plain.pages).toHaveLength(1);
            expect(forced.pages).toHaveLength(3);
            expect(startsAt(forced, model)).toEqual(['plugin', 'docs', 'support']);
        }
    });
});

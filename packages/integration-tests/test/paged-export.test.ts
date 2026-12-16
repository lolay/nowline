// Paged export over the whole fixture corpus (specs/paged-export.md D6,
// pr4.s3 and pr4.s4 checks): at three page heights, every fixture's page
// plan covers the lanes with no gap or overlap, no break cuts through a bar,
// every item lands on exactly one page, every footnote on exactly one page;
// and a plan of one page renders byte for byte as `renderSvg`.

import { readdirSync } from 'node:fs';
import * as path from 'node:path';
import {
    itemSpan,
    type PagePlan,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedSwimlane,
    type PositionedTrackChild,
    pageBands,
    paginate,
} from '@nowline/layout';
import { renderPageSvgs, renderSvg } from '@nowline/renderer';
import { describe, expect, it } from 'vitest';
import { layoutSample, type SampleSpec } from './snapshot.helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

function fixtures(): SampleSpec[] {
    const specs: SampleSpec[] = [];
    for (const dir of ['examples', 'tests'] as const) {
        for (const f of readdirSync(path.join(REPO_ROOT, dir)).sort()) {
            if (!f.endsWith('.nowline')) continue;
            specs.push({ name: `paged-${dir}-${f}`, sourceFile: f, dir, theme: 'light' });
        }
    }
    return specs;
}

/** Every item in the roadmap, through containers, nested lanes and include regions. */
function allItems(model: PositionedRoadmap): PositionedItem[] {
    const out: PositionedItem[] = [];
    const child = (c: PositionedTrackChild): void => {
        if (c.kind === 'item') out.push(c);
        else c.children.forEach(child);
    };
    const lane = (l: PositionedSwimlane): void => {
        l.children.forEach(child);
        l.nested.forEach(lane);
    };
    model.swimlanes.forEach(lane);
    for (const r of model.includes) r.nestedSwimlanes.forEach(lane);
    return out;
}

/** Every group and parallel with a header, and the bottom of its first row of children. */
function headedContainers(
    model: PositionedRoadmap,
): Array<{ id: string; top: number; firstRow: number }> {
    const out: Array<{ id: string; top: number; firstRow: number }> = [];
    const rowBottom = (cs: PositionedTrackChild[]): number => {
        const top = (c: PositionedTrackChild): number =>
            c.kind === 'item' ? itemSpan(c).top : c.box.y;
        const first = Math.min(...cs.map(top));
        return Math.max(
            ...cs
                .filter((c) => top(c) <= first + 1)
                .map((c) => (c.kind === 'item' ? itemSpan(c).bottom : c.box.y + c.headerHeight)),
        );
    };
    const child = (c: PositionedTrackChild): void => {
        if (c.kind === 'item') return;
        if (c.headerHeight > 0 && c.children.length > 0) {
            out.push({ id: c.id ?? c.kind, top: c.box.y, firstRow: rowBottom(c.children) });
        }
        c.children.forEach(child);
    };
    const lane = (l: PositionedSwimlane): void => {
        l.children.forEach(child);
        l.nested.forEach(lane);
    };
    model.swimlanes.forEach(lane);
    for (const r of model.includes) r.nestedSwimlanes.forEach(lane);
    return out;
}

async function tryLayout(spec: SampleSpec): Promise<PositionedRoadmap | null> {
    try {
        return await layoutSample(spec);
    } catch {
        // A fixture that is meant to fail validation or include resolution.
        return null;
    }
}

function checkPlan(model: PositionedRoadmap, plan: PagePlan, label: string): void {
    const { laneTop, laneBottom } = pageBands(model);
    const lanePages = plan.pages.filter((p) => p.y1 > p.y0 || p.footnotes === undefined);
    // Contiguous cover of the lane area.
    expect(plan.pages[0].y0, label).toBe(laneTop);
    for (let i = 1; i < plan.pages.length; i++) {
        expect(plan.pages[i].y0, label).toBe(plan.pages[i - 1].y1);
    }
    expect(lanePages[lanePages.length - 1].y1, label).toBe(laneBottom);

    const hardCut = plan.notices.some((n) => n.includes('taller than a page; it is cut'));
    const items = allItems(model);
    if (!hardCut) {
        // No break cuts through an item's footprint.
        for (const p of plan.pages.slice(0, -1)) {
            for (const item of items) {
                const s = itemSpan(item);
                expect(
                    s.top < p.y1 && p.y1 < s.bottom,
                    `${label}: cut ${p.y1} through ${item.id}`,
                ).toBe(false);
            }
        }
        // A container's header stays with its first row.
        const headed = headedContainers(model);
        for (const p of plan.pages.slice(0, -1)) {
            for (const c of headed) {
                expect(
                    c.top < p.y1 && p.y1 < c.firstRow,
                    `${label}: cut ${p.y1} strands ${c.id}'s header`,
                ).toBe(false);
            }
        }
        // Every item lands on exactly one page.
        for (const item of items) {
            const s = itemSpan(item);
            const on = plan.pages.filter((p) => s.top < p.y1 && s.bottom > p.y0).length;
            expect(on, `${label}: ${item.id ?? item.title} on ${on} pages`).toBe(1);
        }
    }

    // Every footnote entry on exactly one page.
    const n = model.footnotes.entries.length;
    const seen = new Array<number>(n).fill(0);
    for (const p of plan.pages) {
        if (!p.footnotes) continue;
        for (let i = p.footnotes.from; i < p.footnotes.to; i++) seen[i]++;
    }
    expect(
        seen.every((c) => c === 1),
        `${label}: footnotes ${seen.join(',')}`,
    ).toBe(true);
}

describe('paginate over the fixture corpus', () => {
    it('covers the lanes, never cuts a bar, and places every item and footnote once', async () => {
        let checked = 0;
        for (const spec of fixtures()) {
            const model = await tryLayout(spec);
            if (!model) continue;
            const { laneTop } = pageBands(model);
            const tall = model.height - laneTop;
            for (const share of [0.3, 0.5, 0.8]) {
                const pageHeightPx = laneTop + 60 + tall * share;
                const plan = paginate(model, { pageHeightPx });
                checkPlan(model, plan, `${spec.sourceFile} @${share}`);
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(150);
    }, 120_000);

    it('a one-page plan renders exactly as renderSvg', async () => {
        for (const spec of fixtures()) {
            const model = await tryLayout(spec);
            if (!model) continue;
            const plan = paginate(model, { pageHeightPx: model.height * 2 });
            expect(plan.pages, spec.sourceFile).toHaveLength(1);
            const [svg] = await renderPageSvgs(model, plan);
            expect(svg, spec.sourceFile).toBe(await renderSvg(model));
        }
    }, 120_000);
});

describe('page SVGs', () => {
    const platform: SampleSpec = {
        name: 'paged-platform',
        sourceFile: 'platform-2026.nowline',
        theme: 'light',
    };

    it('draw each item once, repeat the head band, and mark the continued lane', async () => {
        const model = await layoutSample(platform);
        // A pptx-like page: the Platform lane is taller than one page.
        const plan = paginate(model, { pageHeightPx: 430 });
        expect(plan.pages.length).toBeGreaterThan(2);
        const svgs = await renderPageSvgs(model, plan);
        expect(svgs).toHaveLength(plan.pages.length);
        for (const item of allItems(model)) {
            const marker = `data-id="${item.id}" data-layer="item"`;
            const pages = svgs.filter((s) => s.includes(marker)).length;
            expect(pages, item.id).toBe(1);
        }
        for (const svg of svgs) {
            // The header card and the timeline are on every page.
            expect(svg).toContain(model.header.title);
            expect(svg).toContain('data-generator="nowline"');
        }
        // The page after the cut inside Platform repeats its tab, dashed, and names it continued.
        const cut = plan.pages.findIndex(
            (p, i) =>
                i > 0 &&
                p.y0 > model.swimlanes[0].box.y &&
                p.y0 < model.swimlanes[0].box.y + model.swimlanes[0].box.height,
        );
        expect(cut).toBeGreaterThan(0);
        expect(svgs[cut]).toContain('data-layer="continued-tab"');
        expect(svgs[cut]).toContain('<title>Platform (continued)</title>');
        expect(svgs[cut]).toContain('data-page-break="top"');
        expect(svgs[cut - 1]).toContain('data-page-break="bottom"');
        // The footnote panel appears once, on the last page.
        const withFootnotes = svgs.filter((s) => s.includes('>Footnotes<'));
        expect(withFootnotes).toHaveLength(1);
        expect(svgs[svgs.length - 1]).toContain('>Footnotes<');
    });

    it('localizes the continued name', async () => {
        const model = await layoutSample(platform);
        const plan = paginate(model, { pageHeightPx: 430, locale: 'fr' });
        const svgs = await renderPageSvgs(model, plan);
        expect(svgs.some((s) => s.includes('<title>Platform (suite)</title>'))).toBe(true);
    });
});

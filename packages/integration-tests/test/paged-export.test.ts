// Paged export over the whole fixture corpus (specs/paged-export.md D6,
// pr4.s3 and pr4.s4 checks): at three page heights, every fixture's page
// plan covers the lanes with no gap or overlap, no break cuts through a bar,
// every item lands on exactly one page, every footnote on exactly one page;
// and a plan of one page renders byte for byte as `renderSvg`.

import { promises as fs, readdirSync } from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createNowlineServices, type NowlineFile, resolveIncludes } from '@nowline/core';
import { exportDocument } from '@nowline/export';
import {
    footnoteEntryTop,
    itemSpan,
    layoutRoadmap,
    type PagePlan,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedSwimlane,
    type PositionedTrackChild,
    pageBands,
    pageBody,
    paginate,
} from '@nowline/layout';
import { renderPageSvgs, renderSvg } from '@nowline/renderer';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import { buildInputs, createNodeHost } from '../determinism/node-surface.js';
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
        // The footnote panel starts on the last lane page and runs on to the last page, its
        // header repeated on each (m4.20: entries flow page by page).
        const withFootnotes = svgs.filter((s) => s.includes('>Footnotes<'));
        expect(withFootnotes).toHaveLength(plan.pages.filter((p) => p.footnotes).length);
        expect(withFootnotes.length).toBeGreaterThan(0);
        expect(svgs[svgs.length - 1]).toContain('>Footnotes<');
    });

    it('localizes the continued name', async () => {
        const model = await layoutSample(platform);
        const plan = paginate(model, { pageHeightPx: 430, locale: 'fr' });
        const svgs = await renderPageSvgs(model, plan);
        expect(svgs.some((s) => s.includes('<title>Platform (suite)</title>'))).toBe(true);
    });
});

// ---- Include regions across pages (m4.20 D2 to D4) --------------------------

/** The `d` of every region border a page break opens, with its `data-page-break` value. */
function openBorders(svg: string): Array<{ d: string; open: string }> {
    const out: Array<{ d: string; open: string }> = [];
    for (const m of svg.matchAll(/<path ([^>]*?)data-page-break="(top|bottom|both)"[^>]*>/g)) {
        const d = /d="([^"]*)"/.exec(m[1])?.[1];
        if (d) out.push({ d, open: m[2] });
    }
    return out;
}

/** The y of each horizontal run (`H`) in a border path, and the lowest and highest y it reaches. */
function borderRuns(d: string): { hs: number[]; minY: number; maxY: number } {
    const tokens = d.match(/[MHVAZ]|-?\d+(?:\.\d+)?/g) ?? [];
    const hs: number[] = [];
    const ys: number[] = [];
    let y = 0;
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t === 'M') {
            y = Number(tokens[i + 2]);
            ys.push(y);
        } else if (t === 'V') {
            y = Number(tokens[i + 1]);
            ys.push(y);
        } else if (t === 'H') {
            hs.push(y);
        } else if (t === 'A') {
            y = Number(tokens[i + 7]);
            ys.push(y);
        }
    }
    return { hs, minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe('include regions across pages', () => {
    it('repeats the markers and opens the border at every cut, over the corpus', async () => {
        let regionPages = 0;
        for (const spec of fixtures()) {
            const model = await tryLayout(spec);
            if (!model || model.includes.length === 0) continue;
            const { laneTop } = pageBands(model);
            const tall = model.height - laneTop;
            for (const share of [0.3, 0.5, 0.8]) {
                const label = `${spec.sourceFile} @${share}`;
                const plan = paginate(model, { pageHeightPx: laneTop + 60 + tall * share });
                const svgs = await renderPageSvgs(model, plan);
                for (const [i, page] of plan.pages.entries()) {
                    const borders = openBorders(svgs[i]);
                    let cutRegions = 0;
                    for (const r of model.includes) {
                        const bottom = r.box.y + r.box.height;
                        const overlaps = page.y0 < bottom && page.y1 > r.box.y;
                        if (!overlaps) continue;
                        const openTop = r.box.y < page.y0;
                        const openBottom = bottom > page.y1;
                        if (openTop || openBottom) cutRegions++;
                        if (!openTop) continue;
                        // The slice starts inside the region: every marker is drawn once.
                        regionPages++;
                        for (const kind of ['anchor', 'milestone'] as const) {
                            const markersOf = (m: {
                                anchors?: Array<{ id?: string }>;
                                milestones?: Array<{ id?: string }>;
                            }): Array<{ id?: string }> =>
                                (kind === 'anchor' ? m.anchors : m.milestones) ?? [];
                            for (const m of markersOf(r)) {
                                if (m.id === undefined) continue;
                                // The host's own marker of that id is on every page, and so is
                                // every other region's that the page shows.
                                const drawn =
                                    markersOf(model).filter((h) => h.id === m.id).length +
                                    model.includes
                                        .filter(
                                            (o) =>
                                                page.y0 < o.box.y + o.box.height &&
                                                page.y1 > o.box.y,
                                        )
                                        .flatMap(markersOf)
                                        .filter((o) => o.id === m.id).length;
                                const tag = `data-id="${m.id}" data-layer="${kind}"`;
                                const n = svgs[i].split(tag).length - 1;
                                expect(n, `${label} page ${i}: ${kind} ${m.id}`).toBe(drawn);
                            }
                        }
                    }
                    // Every cut region has a border path that says which sides are open.
                    expect(borders.length, `${label} page ${i}: open borders`).toBe(cutRegions);
                    for (const b of borders) {
                        const { hs, minY, maxY } = borderRuns(b.d);
                        if (b.open === 'both') expect(hs, `${label} page ${i}`).toHaveLength(0);
                        if (b.open === 'top') expect(hs, `${label} page ${i}`).not.toContain(minY);
                        if (b.open === 'bottom') {
                            expect(hs, `${label} page ${i}`).not.toContain(maxY);
                        }
                        expect(hs.length, `${label} page ${i}`).toBe(b.open === 'both' ? 0 : 1);
                    }
                }
            }
        }
        expect(regionPages).toBeGreaterThan(0);
    }, 120_000);

    it('keeps a region that fits a page whole, with its plain border', async () => {
        const model = await layoutSample({
            name: 'paged-isolate',
            sourceFile: 'isolate-include.nowline',
            dir: 'examples',
            theme: 'light',
        });
        const plan = paginate(model, { pageHeightPx: model.height * 2 });
        const [svg] = await renderPageSvgs(model, plan);
        expect(openBorders(svg)).toHaveLength(0);
        expect(svg).toContain('rx="8" ry="8"');
    });

    it("ends on a page too short for a region's repeated head, and draws it without the head", async () => {
        // At 85 to 200 px the head (chrome plus marker row, 40 px) is more than half
        // the body: it used to leave no room to advance, and `paginate` never returned.
        const model = await layoutSample({
            name: 'paged-include',
            sourceFile: 'paged-include.nowline',
            dir: 'tests',
            theme: 'light',
        });
        const bands = pageBands(model);
        for (let h = 85; h <= 200; h += 5) {
            const plan = paginate(model, { pageHeightPx: h });
            const body = pageBody(bands, h);
            expect(plan.pages.length, `height ${h}`).toBeGreaterThanOrEqual(1);
            for (const p of plan.pages)
                expect(p.inset, `height ${h}`).toBeLessThanOrEqual(Math.max(0, body / 2));
        }
    });

    it('draws the repeated head on every slide of tests/paged-include.nowline', async () => {
        const file = path.join(REPO_ROOT, 'tests', 'paged-include.nowline');
        const source = await fs.readFile(file, 'utf-8');
        const inputs = {
            ...(await buildInputs({
                id: 'paged-include',
                sourceFile: 'paged-include.nowline',
                dir: 'tests',
                theme: 'light',
                browser: false,
            })),
            today: new Date(Date.UTC(2026, 0, 5)),
            margin: 'title-and-content',
        };
        const bytes = await exportDocument(
            source,
            'pptx',
            inputs,
            createNodeHost(path.dirname(file)),
        );
        const slides = unzipText(bytes, /^ppt\/slides\/slide(\d+)\.xml$/);
        // The Core lane's slide, then the region over five slides (m4.20 D2; six
        // before the attribution mark left its band, which a slide no longer pays for).
        expect(slides).toHaveLength(6);
        expect(slides[0]).not.toContain('Partner beta');
        slides.slice(1).forEach((xml, i) => {
            expect(xml.split('Partner beta').length - 1, `slide ${i + 2}`).toBe(1);
            expect(xml, `slide ${i + 2}`).toContain('Partner program');
        });
    }, 60_000);
});

/** The text of the zip entries whose names match `re`, in slide number order. */
function unzipText(bytes: Uint8Array, re: RegExp): string[] {
    const buf = Buffer.from(bytes);
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    const found: Array<{ n: number; text: string }> = [];
    for (let i = 0; i < count; i++) {
        const method = buf.readUInt16LE(at + 10);
        const size = buf.readUInt32LE(at + 20);
        const nameLen = buf.readUInt16LE(at + 28);
        const extraLen = buf.readUInt16LE(at + 30);
        const commentLen = buf.readUInt16LE(at + 32);
        const local = buf.readUInt32LE(at + 42);
        const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
        at += 46 + nameLen + extraLen + commentLen;
        const m = re.exec(name);
        if (!m) continue;
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const data = buf.subarray(start, start + size);
        found.push({
            n: Number(m[1]),
            text: (method === 8 ? inflateRawSync(data) : data).toString('utf8'),
        });
    }
    return found.sort((a, b) => a.n - b.n).map((f) => f.text);
}

// ---- Footnotes flow entry by entry (m4.20 D7) --------------------------------

describe('footnotes across pages', () => {
    it('fill each page from the last lane page on, and no page overflows', async () => {
        let parts = 0;
        for (const spec of fixtures()) {
            const model = await tryLayout(spec);
            const entries = model?.footnotes.entries ?? [];
            if (!model || entries.length === 0) continue;
            const bands = pageBands(model);
            const panel = bands.footnotes;
            if (!panel) continue;
            const tops = entries.map(footnoteEntryTop);
            const header = bands.footnoteGap + tops[0] - panel.y0;
            /** The room the entries `[from, to)` take on a page, with the gap and header. */
            const span = (from: number, to: number): number =>
                header + (to < entries.length ? tops[to] : panel.y1) - tops[from];
            const { laneTop } = bands;
            const tall = model.height - laneTop;
            for (const share of [0.3, 0.5, 0.8]) {
                const label = `${spec.sourceFile} @${share}`;
                const pageHeightPx = laneTop + 60 + tall * share;
                const plan = paginate(model, { pageHeightPx });
                // A `swimlane` export's footnotes-only pages hold a band of their own
                // (the mark has no lane there), so they pack against that much less.
                const body = pageBody(pageBands(model, plan.footExtraPx), pageHeightPx);
                const bodyOf = (page: PagePlan['pages'][number]): number =>
                    body - (page.attribution?.kind === 'band' ? page.attribution.extraPx : 0);
                const oversize = plan.notices.some((n) =>
                    n.includes('is taller than a page; it goes'),
                );
                // The footnote pages, in order, from the last lane page on.
                const lanePages = plan.pages.filter((p) => p.y1 > p.y0);
                const chain = plan.pages.slice(plan.pages.indexOf(lanePages[lanePages.length - 1]));
                let placed = 0;
                for (const [k, page] of chain.entries()) {
                    const slice = page.y1 - page.y0 + page.inset;
                    const part = page.footnotes;
                    if (part) {
                        parts++;
                        expect(part.from, `${label}: page ${k} starts where the last ended`).toBe(
                            placed,
                        );
                        // No page's slice, inset and footnote part exceed the page body
                        // (an entry taller than a page is the noticed exception).
                        if (!(oversize && part.to - part.from === 1)) {
                            expect(
                                slice + span(part.from, part.to),
                                `${label}: page ${k}`,
                            ).toBeLessThanOrEqual(bodyOf(page) + 1e-6);
                        }
                        placed = part.to;
                    }
                    // Maximal: the next entry would not have fit this page.
                    if (placed < entries.length) {
                        expect(
                            slice + span(part?.from ?? placed, placed + 1),
                            `${label}: page ${k} stops early`,
                        ).toBeGreaterThan(bodyOf(page));
                    }
                }
                expect(placed, label).toBe(entries.length);
            }
        }
        expect(parts).toBeGreaterThan(30);
    }, 120_000);

    it('keep a region heading with its first entry', async () => {
        // No fixture has footnotes in an isolated region, so lay one out in memory.
        const files: Record<string, string> = {
            '/virtual/child.nowline': [
                'nowline v1',
                'roadmap c "Child" start:2026-01-05 scale:1w',
                'swimlane cs "Child lane"',
                '  item b "B" duration:2w',
                'footnote c1 "Child note 1" on:b',
                'footnote c2 "Child note 2" on:b',
                'footnote c3 "Child note 3" on:b',
            ].join('\n'),
        };
        const text = [
            'nowline v1',
            'include "./child.nowline" roadmap:isolate',
            'roadmap r "Host" start:2026-01-05 scale:1w',
            'swimlane s "Lane"',
            '  item a "A" duration:2w',
            'footnote h1 "Host note 1" on:a',
            'footnote h2 "Host note 2" on:a',
        ].join('\n');
        const { shared, Nowline } = createNowlineServices();
        const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
            text,
            URI.parse('memory:///virtual/host.nowline'),
        );
        await shared.workspace.DocumentBuilder.build([doc], { validation: true });
        const resolved = await resolveIncludes(doc.parseResult.value, '/virtual/host.nowline', {
            services: Nowline,
            readFile: async (abs) => files[abs.replaceAll('\\', '/')] ?? '',
        });
        const model = await layoutRoadmap(doc.parseResult.value, resolved, {
            theme: 'light',
            today: new Date(Date.UTC(2026, 0, 5)),
        });
        const entries = model.footnotes.entries;
        expect(entries.map((e) => e.number)).toEqual([1, 2, 3, 4, 5]);
        const headed = entries.findIndex((e) => e.regionHeadingY !== undefined);
        expect(headed).toBe(2);

        const bands = pageBands(model);
        const panel = bands.footnotes;
        if (!panel) throw new Error('no footnote panel');
        const tops = entries.map(footnoteEntryTop);
        const laneHeight = bands.laneBottom - bands.laneTop;
        const frame = bands.laneTop + (bands.footA.y1 - bands.footA.y0);
        const footB = bands.footB ? bands.footB.y1 - bands.footB.y0 : 0;
        // Every room from "not even the first entry" to "the whole panel" beside the lane,
        // so the cut lands before, on and after the headed entry.
        const header = bands.footnoteGap + tops[0] - panel.y0;
        let sawHeadedFirstOnPage = false;
        for (let k = 0; k <= entries.length; k++) {
            const room = header + (k < entries.length ? tops[k] : panel.y1) - tops[0];
            for (const extra of [room - 1, room]) {
                const plan = paginate(model, { pageHeightPx: frame + footB + laneHeight + extra });
                const svgs = await renderPageSvgs(model, plan);
                for (const [i, page] of plan.pages.entries()) {
                    if (!page.footnotes) continue;
                    const { from, to } = page.footnotes;
                    // The panel's heading is bold 10 px text; the region's tab label is 11 px.
                    const drawsHeading = /font-size="10" font-weight="700"[^>]*>Child<\/text>/.test(
                        svgs[i],
                    );
                    // The heading is drawn exactly with the entry it sits above.
                    expect(drawsHeading, `room ${extra}: page ${i} [${from}, ${to})`).toBe(
                        from <= headed && headed < to,
                    );
                    if (from === headed) sawHeadedFirstOnPage = true;
                }
            }
        }
        expect(sawHeadedFirstOnPage).toBe(true);
    }, 60_000);
});

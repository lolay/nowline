// A render stopped at a date over the whole fixture corpus (specs/render-cutoff.md
// D3 to D6, m1.s6 checks), for every `.nowline` under examples/ and tests/:
//
//   1. `until` on the last day the uncut render draws is byte-identical to no
//      `until` (no cut, no message).
//   2. At the window's midpoint no drawn x passes the canvas, nothing is drawn
//      past the cut line except captions and chips within the overhang budget,
//      and every item that starts before the cutoff is in the model.
//   3. Without `--width`, every kept entity's geometry keeps the x it has in
//      the full render, within a float tolerance. Labels are not compared:
//      they may flip side against the narrower canvas (Deviations).
//   4. The width fit a paged pptx export reads, `k`, is no smaller for the cut
//      model than for the full one.
//
// The left half of the cut, `from` (specs/render-from.md D3, D4, D8, m1.s6), is
// checked below over the same corpus, in a second `describe`:
//
//   1. `from` on the axis's natural start is byte-identical to no `from`.
//   2. At the window's third points (`from` at one third, then both bounds at
//      one and two thirds) no drawn x leaves the canvas, nothing before the
//      bound is drawn, and every item that ends after it is drawn.
//   3. Without `--width`, every kept entity's geometry is its full-render x
//      minus one constant per fixture. The constant is taken from the other
//      half of the cut: the `until` render on the day before `from` ends where
//      the `from` render starts, at the same full-render x.
//   4. The three pieces of specs/render-from.md "Goal" agree on every kept
//      item's row y with the full render (tests/cutoff-crossings.nowline).
//   5. The width fit a paged pptx export reads is no smaller for the window.
//
// Theme and `now` come from the render manifest, as the build renders them.

import { readdirSync } from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { planPages } from '@nowline/export-core';
import type {
    PositionedAnchor,
    PositionedDependencyEdge,
    PositionedIncludeRegion,
    PositionedItem,
    PositionedMilestone,
    PositionedRoadmap,
    PositionedSwimlane,
    PositionedTrackChild,
} from '@nowline/layout';
import {
    entityIconLeadPx,
    estimateTextWidth,
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_DECORATION_SPILL_GAP_PX,
    ITEM_STATUS_DOT_INSET_RIGHT_PX,
    ITEM_STATUS_DOT_RADIUS_PX,
    ITEM_TITLE_ICON_SIZE_PX,
    itemCaptionInsetX,
    MIN_BAR_WIDTH_FOR_DOT_PX,
} from '@nowline/layout';
import { renderSvg } from '@nowline/renderer';
import { describe, expect, it } from 'vitest';
import { layoutSample, type SampleSpec } from './snapshot.helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const DAY_MS = 86_400_000;

/** The most a kept caption or chip may pass the cut line (`CAPTION_OVERHANG_BUDGET_PX`). */
const CAPTION_OVERHANG_BUDGET_PX = 160;
/** Float noise between two layouts of one file. */
const TOLERANCE_PX = 0.01;

interface ManifestEntry {
    source?: string;
    slug: string;
    theme: SampleSpec['theme'];
    now?: string;
    from?: string;
    until?: string;
}
const manifest = (await import(
    pathToFileURL(path.join(REPO_ROOT, 'scripts', 'lib', 'render-manifest.mjs')).href
)) as { NOW: string; EXAMPLES: ManifestEntry[]; TESTS: ManifestEntry[] };

interface Fixture {
    spec: SampleSpec;
    today: Date;
}

function isoToDate(iso: string): Date {
    return new Date(`${iso}T00:00:00Z`);
}

function fixtures(): Fixture[] {
    const out: Fixture[] = [];
    for (const dir of ['examples', 'tests'] as const) {
        const entries = dir === 'examples' ? manifest.EXAMPLES : manifest.TESTS;
        for (const file of readdirSync(path.join(REPO_ROOT, dir)).sort()) {
            if (!file.endsWith('.nowline')) continue;
            // The first manifest entry for the source: its light render, as the build draws it.
            const entry = entries.find(
                (e) => (e.source ?? `${dir}/${e.slug}.nowline`) === `${dir}/${file}`,
            );
            out.push({
                spec: {
                    name: `cutoff-${dir}-${file}`,
                    sourceFile: file,
                    dir,
                    theme: entry?.theme ?? 'light',
                },
                today: isoToDate(entry?.now ?? manifest.NOW),
            });
        }
    }
    return out;
}

/** Fixtures that don't render on their own; each needs a reason. */
const SKIPPED: Record<string, string> = {};

function addDays(d: Date, n: number): Date {
    return new Date(d.getTime() + n * DAY_MS);
}

/** The last day the uncut render draws: the axis end, f2's extension included, is exclusive. */
function lastDrawnDay(model: PositionedRoadmap): Date {
    return addDays(model.timeline.endDate, -1);
}

function midpoint(model: PositionedRoadmap): Date {
    const days = Math.round(
        (model.timeline.endDate.getTime() - model.timeline.startDate.getTime()) / DAY_MS,
    );
    return addDays(model.timeline.startDate, Math.floor(days / 2));
}

// ---------------------------------------------------------------------------
// Walking a model

interface Walk {
    items: PositionedItem[];
    containers: Array<PositionedTrackChild & { kind: 'group' | 'parallel' }>;
    anchors: PositionedAnchor[];
    milestones: PositionedMilestone[];
    edges: PositionedDependencyEdge[];
}

function walk(model: PositionedRoadmap): Walk {
    const out: Walk = {
        items: [],
        containers: [],
        anchors: [...model.anchors],
        milestones: [...model.milestones],
        edges: [...model.edges],
    };
    const child = (c: PositionedTrackChild): void => {
        if (c.kind === 'item') {
            out.items.push(c);
            return;
        }
        out.containers.push(c as Walk['containers'][number]);
        c.children.forEach(child);
    };
    const lane = (l: PositionedSwimlane): void => {
        l.children.forEach(child);
        l.nested.forEach(lane);
    };
    model.swimlanes.forEach(lane);
    const region = (r: PositionedIncludeRegion): void => {
        r.nestedSwimlanes.forEach(lane);
        out.anchors.push(...(r.anchors ?? []));
        out.milestones.push(...(r.milestones ?? []));
        out.edges.push(...(r.edges ?? []));
    };
    model.includes.forEach(region);
    return out;
}

/**
 * How far line 1 of a clipped bar's in-bar caption runs into the status dot
 * and the gap it keeps, or undefined when it clears it (or there is nothing
 * to check: the bar isn't clipped, its caption is spilled or sliced by the cut
 * (D12: it runs under the dot, and the clip hides what the cut takes), or it
 * draws no dot inside). Placement keeps line 1 clear of the dot; the cut refits it to the
 * visible width.
 */
function captionDotOverlap(i: PositionedItem): number | undefined {
    if (!i.cutRight || i.textSpills || i.captionCut || i.statusHidden || i.dotSpills) {
        return undefined;
    }
    const bar = i.stretches?.[0] ?? i.box;
    const was = i.cutRight.stretches?.[0].width ?? i.cutRight.width;
    if (bar.width >= was - TOLERANCE_PX || bar.width < MIN_BAR_WIDTH_FOR_DOT_PX) return undefined;
    const hasLink = !!i.linkIcon && i.linkIcon !== 'none' && !i.iconSpills;
    const afterPin = i.inlineDatePins?.some((p) => p.side === 'after' && !p.spilled);
    const left =
        bar.x +
        (afterPin
            ? itemCaptionInsetX(hasLink, { barWidth: bar.width })
            : itemCaptionInsetX(hasLink));
    const lines = i.titleLines ?? [i.title];
    const lead = entityIconLeadPx(i.icon, ITEM_TITLE_ICON_SIZE_PX);
    const end = left + lead + estimateTextWidth(lines[0], ITEM_CAPTION_TITLE_FONT_SIZE_PX);
    const limit =
        bar.x +
        bar.width -
        ITEM_STATUS_DOT_INSET_RIGHT_PX -
        ITEM_STATUS_DOT_RADIUS_PX -
        ITEM_DECORATION_SPILL_GAP_PX;
    // An icon alone on line 1 has no text to clear the dot.
    if (lines[0] === '') return undefined;
    // A bar with less room than one letter and its ellipsis keeps that much:
    // there is nothing shorter to fit, and rows are not repacked.
    const floor = estimateTextWidth(
        `${Array.from(lines[0])[0] ?? ''}…`,
        ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    );
    if (limit - left - lead < floor) return undefined;
    return end > limit + TOLERANCE_PX ? end - limit : undefined;
}

/** The left edge of a bar: the first stretch of a broken one is the hull's start. */
function itemLeft(i: PositionedItem): number {
    return i.stretches?.length ? Math.min(i.box.x, i.stretches[0].x) : i.box.x;
}

function itemRight(i: PositionedItem): number {
    const hull = i.box.x + i.box.width;
    const last = i.stretches?.at(-1);
    return last ? Math.max(hull, last.x + last.width) : hull;
}

/** A key that pairs the same entity across two layouts of one file. */
function key(kind: string, id: string | undefined, title: string, ordinal: number): string {
    return `${kind}:${id ?? title}#${ordinal}`;
}

/** Entities keyed by kind, id (else title) and the order they occur in, so duplicates pair up. */
function keyed<T>(
    kind: string,
    list: T[],
    idOf: (t: T) => string | undefined,
    titleOf: (t: T) => string,
): Map<string, T> {
    const seen = new Map<string, number>();
    const out = new Map<string, T>();
    for (const t of list) {
        const base = `${kind}:${idOf(t) ?? titleOf(t)}`;
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        out.set(key(kind, idOf(t), titleOf(t), n), t);
    }
    return out;
}

// ---------------------------------------------------------------------------
// The drawn x of an SVG

/**
 * The inner markup of every `<g>` carrying `data-layer="<one of layers>"`, however it is
 * nested, found by matching its closing tag (the top-level split below runs a layer
 * group into whatever follows it, which is no use for a lower bound).
 */
function layerGroups(svg: string, layers: ReadonlySet<string>): string[] {
    const out: string[] = [];
    const tag = /<g\b[^>]*>|<\/g>/g;
    const open: Array<{ at: number; layer: string | undefined }> = [];
    for (const m of svg.matchAll(tag)) {
        if (m[0] === '</g>') {
            const g = open.pop();
            if (g?.layer && layers.has(g.layer)) out.push(svg.slice(g.at, m.index));
        } else if (!m[0].endsWith('/>')) {
            open.push({
                at: m.index + m[0].length,
                layer: /\bdata-layer="([^"]*)"/.exec(m[0])?.[1],
            });
        }
    }
    return out;
}

/** The smallest and largest x any rect, line, circle or path draws, over the layers `layers` (all when omitted). */
function drawnExtent(
    svg: string,
    layers?: ReadonlySet<string>,
    exact = false,
): { min: number; max: number } {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    const take = (lo: number, hi: number = lo): void => {
        if (Number.isFinite(lo)) min = Math.min(min, lo);
        if (Number.isFinite(hi)) max = Math.max(max, hi);
    };
    // Split into top-level layer groups: `<g data-layer="...">` runs to the next one.
    // `exact` takes each layer's own markup instead (`layerGroups`).
    const parts = exact && layers ? layerGroups(svg, layers) : svg.split(/(?=<g data-layer=")/);
    for (const raw of parts) {
        // A shadow's copies are a halo a few px past their shape, not content
        // the window cuts: a bar that starts at the bound casts one left of it.
        const unshadowed = raw.replace(/<g data-layer="shadow">[\s\S]*?<\/g>/g, '');
        // A nested `<svg>` is an icon in its own coordinates; it is not on the axis.
        const part = exact ? unshadowed.replace(/<svg\b[\s\S]*?<\/svg>/g, '') : unshadowed;
        if (!(exact && layers)) {
            const layer = /^<g data-layer="([^"]*)"/.exec(part)?.[1];
            if (layers && (!layer || !layers.has(layer))) continue;
            if (!layers && layer === 'attribution') continue;
        }
        for (const m of part.matchAll(/<(rect|line|circle|path|polygon)\b([^>]*)>/g)) {
            const attrs = m[2];
            const num = (name: string): number | undefined => {
                const v = new RegExp(`\\b${name}="(-?[\\d.]+)"`).exec(attrs)?.[1];
                return v === undefined ? undefined : Number(v);
            };
            if (m[1] === 'rect') {
                const x = num('x');
                const w = num('width');
                if (x !== undefined && w !== undefined) take(x, x + w);
            } else if (m[1] === 'line') {
                const x1 = num('x1') ?? Number.NaN;
                const x2 = num('x2') ?? Number.NaN;
                take(Math.min(x1, x2), Math.max(x1, x2));
            } else if (m[1] === 'circle') {
                const cx = num('cx');
                const r = num('r') ?? 0;
                if (cx !== undefined) take(cx - r, cx + r);
            } else if (m[1] === 'path') {
                const d = /\bd="([^"]*)"/.exec(attrs)?.[1];
                if (d) {
                    const e = pathExtent(d);
                    take(e.min, e.max);
                }
            } else {
                const points = /\bpoints="([^"]*)"/.exec(attrs)?.[1];
                if (points) {
                    const nums = points
                        .trim()
                        .split(/[\s,]+/)
                        .map(Number);
                    for (let i = 0; i < nums.length; i += 2) take(nums[i]);
                }
            }
        }
    }
    return { min, max };
}

/** The largest x any rect, line, circle or path draws, over the layers `layers` (all when omitted). */
function maxDrawnX(svg: string, layers?: ReadonlySet<string>): number {
    return drawnExtent(svg, layers).max;
}

/** The smallest and largest x on a path's data: absolute and relative M L H V C S Q T A Z. */
function pathExtent(d: string): { min: number; max: number } {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    const pairs = { M: 2, L: 2, T: 2, C: 6, S: 4, Q: 4, H: 1, V: 1, A: 7, Z: 0 } as const;
    for (const m of d.matchAll(/([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g)) {
        const cmd = m[1];
        const upper = cmd.toUpperCase() as keyof typeof pairs;
        const rel = cmd !== upper;
        const nums = (m[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
        if (upper === 'Z') {
            cx = sx;
            cy = sy;
            continue;
        }
        const size = pairs[upper];
        for (let i = 0; i + size <= nums.length; i += size) {
            const a = nums.slice(i, i + size);
            let nx = cx;
            let ny = cy;
            if (upper === 'H') nx = rel ? cx + a[0] : a[0];
            else if (upper === 'V') ny = rel ? cy + a[0] : a[0];
            else {
                // Every x of a curve's control points and end point, then the end point.
                const start = upper === 'A' ? 5 : 0;
                for (let j = start; j < a.length; j += 2) {
                    const px = rel ? cx + a[j] : a[j];
                    max = Math.max(max, px);
                    min = Math.min(min, px);
                }
                nx = rel ? cx + a[a.length - 2] : a[a.length - 2];
                ny = rel ? cy + a[a.length - 1] : a[a.length - 1];
            }
            max = Math.max(max, nx);
            min = Math.min(min, nx);
            cx = nx;
            cy = ny;
            if (upper === 'M') {
                sx = cx;
                sy = cy;
            }
        }
    }
    return { min, max };
}

// ---------------------------------------------------------------------------

const cases = fixtures();
const runnable = cases.filter((c) => !SKIPPED[`${c.spec.dir}/${c.spec.sourceFile}`]);

describe('render cutoff over the fixture corpus', () => {
    it('lists the fixtures it skips, each with a reason', () => {
        for (const [file, reason] of Object.entries(SKIPPED)) {
            expect(
                cases.some((c) => `${c.spec.dir}/${c.spec.sourceFile}` === file),
                `${file} is skipped but no longer exists`,
            ).toBe(true);
            expect(reason.length).toBeGreaterThan(0);
        }
        expect(runnable.length).toBeGreaterThan(50);
    });

    for (const { spec, today } of runnable) {
        it(`${spec.dir}/${spec.sourceFile}`, async () => {
            const full = await layoutSample(spec, { today });
            const fullSvg = await renderSvg(full);

            // 1. A cutoff on the last drawn day is no cut at all.
            const onEnd = await layoutSample(spec, { today, until: lastDrawnDay(full) });
            expect(onEnd.cut, 'a cutoff on the last drawn day cuts nothing').toBeUndefined();
            expect((await renderSvg(onEnd)) === fullSvg, 'byte-identical to the uncut render').toBe(
                true,
            );

            // 2 and 3. A cut at the window's midpoint.
            const until = midpoint(full);
            const cut = await layoutSample(spec, { today, until });
            expect(cut.cut, 'the midpoint cutoff cuts').toBeDefined();
            if (!cut.cut?.right) return;
            const cutX = cut.cut.right.x;
            const cutSvg = await renderSvg(cut);

            // Nothing drawn passes the canvas.
            const canvas = cut.width;
            expect(maxDrawnX(cutSvg), 'drawn x within the canvas').toBeLessThanOrEqual(
                canvas + TOLERANCE_PX,
            );

            // Nothing drawn passes the cut line but captions, chips and the line itself. The
            // model checks below are exact; this reads the SVG, whose layer groups run into
            // the marks that follow them, so it only holds what hangs on a bar to the budget.
            const hung = new Set([
                'item',
                'group',
                'parallel',
                'dependency',
                'edge-stub',
                'anchor',
            ]);
            expect(
                maxDrawnX(cutSvg, hung),
                'bars, containers, edges and what hangs on them pass the cut by no more than the budget',
            ).toBeLessThanOrEqual(cutX + CAPTION_OVERHANG_BUDGET_PX + TOLERANCE_PX);

            const w = walk(cut);
            const wFull = walk(full);
            for (const i of w.items) {
                expect(itemRight(i), `item ${i.id ?? i.title} ends at the cut`).toBeLessThanOrEqual(
                    cutX + TOLERANCE_PX,
                );
                const overlap = captionDotOverlap(i);
                expect(
                    overlap,
                    `item ${i.id ?? i.title}: caption line 1 clears the status dot`,
                ).toBe(undefined);
            }
            for (const c of w.containers) {
                expect(c.box.x + c.box.width).toBeLessThanOrEqual(cutX + TOLERANCE_PX);
            }
            for (const d of [...w.anchors, ...w.milestones]) {
                expect(d.center.x, `diamond ${d.title}`).toBeLessThanOrEqual(cutX + TOLERANCE_PX);
            }
            for (const e of w.edges) {
                for (const p of e.waypoints) {
                    expect(p.x, `edge ${e.fromId} to ${e.toId}`).toBeLessThanOrEqual(
                        cutX + TOLERANCE_PX,
                    );
                }
            }
            for (const t of cut.timeline.ticks)
                expect(t.x).toBeLessThanOrEqual(cutX + TOLERANCE_PX);
            for (const wave of cut.waves ?? []) {
                expect(wave.columnBox.x + wave.columnBox.width).toBeLessThanOrEqual(
                    cutX + TOLERANCE_PX,
                );
            }

            // Every item that starts before the cutoff is still there.
            const byKey = keyed(
                'item',
                w.items,
                (i) => i.id,
                (i) => i.title,
            );
            const fullItems = keyed(
                'item',
                wFull.items,
                (i) => i.id,
                (i) => i.title,
            );
            for (const [k, i] of fullItems) {
                if (itemLeft(i) < cutX - TOLERANCE_PX) {
                    expect(byKey.has(k), `${k} starts before the cutoff`).toBe(true);
                }
            }
            // And nothing the cut model draws was not in the full one.
            for (const k of byKey.keys()) expect(fullItems.has(k), k).toBe(true);

            // 3. Kept geometry keeps its full-render x.
            for (const [k, i] of byKey) {
                const f = fullItems.get(k);
                if (!f) continue;
                expect(itemLeft(i), `${k} left`).toBeCloseTo(itemLeft(f), 1);
                if (!i.cutRight) expect(itemRight(i), `${k} right`).toBeCloseTo(itemRight(f), 1);
            }
            const boxes = keyed(
                'box',
                w.containers,
                (c) => c.id,
                (c) => c.title ?? c.kind,
            );
            const fullBoxes = keyed(
                'box',
                wFull.containers,
                (c) => c.id,
                (c) => c.title ?? c.kind,
            );
            for (const [k, c] of boxes) {
                const f = fullBoxes.get(k);
                if (!f) continue;
                expect(c.box.x, `${k} left`).toBeCloseTo(f.box.x, 1);
                if (!c.cutRight) {
                    expect(c.box.x + c.box.width, `${k} right`).toBeCloseTo(
                        f.box.x + f.box.width,
                        1,
                    );
                }
            }
            for (const [kind, now, then] of [
                ['anchor', w.anchors, wFull.anchors],
                ['milestone', w.milestones, wFull.milestones],
            ] as const) {
                const a = keyed(
                    kind,
                    now as Array<PositionedAnchor | PositionedMilestone>,
                    (d) => d.id,
                    (d) => d.title,
                );
                const b = keyed(
                    kind,
                    then as Array<PositionedAnchor | PositionedMilestone>,
                    (d) => d.id,
                    (d) => d.title,
                );
                for (const [k, d] of a) {
                    const f = b.get(k);
                    if (f) expect(d.center.x, `${k} centre`).toBeCloseTo(f.center.x, 1);
                }
            }
            const edges = keyed(
                'edge',
                w.edges,
                (e) => `${e.fromId}>${e.toId}`,
                () => '',
            );
            const fullEdges = keyed(
                'edge',
                wFull.edges,
                (e) => `${e.fromId}>${e.toId}`,
                () => '',
            );
            for (const [k, e] of edges) {
                const f = fullEdges.get(k);
                if (!f) continue;
                // A stub ends at the cut, where the full edge goes on; the points before it match.
                const kept = e.head === 'none' ? e.waypoints.length - 1 : e.waypoints.length;
                for (let n = 0; n < kept; n++) {
                    expect(e.waypoints[n].x, `${k} waypoint ${n}`).toBeCloseTo(f.waypoints[n].x, 1);
                }
            }

            // 4. Paging reads a model no wider than the full one: the width fit k rises. The
            // height is left out of the fit: a narrower canvas can wrap a footnote's text
            // and make the model taller, which is not the width fit.
            const widthFit = (m: PositionedRoadmap): number =>
                planPages({
                    format: 'pptx',
                    contentWidthPx: m.width,
                    contentHeightPx: 1,
                    printableWidthPt: 720,
                    printableHeightPt: 1e9,
                    ptPerPx: 0.75,
                    split: false,
                    countPages: () => 1,
                }).scale;
            expect(widthFit(cut), 'k(cut) >= k(full)').toBeGreaterThanOrEqual(widthFit(full));
        });
    }
});

// ---------------------------------------------------------------------------
// The start bound, `from` (specs/render-from.md)

/**
 * The layers whose marks hang on the chart's grid: nothing of them draws left of the axis.
 * Read from each layer's own markup (`layerGroups`), icons left out.
 */
const CHART_LAYERS = new Set([
    'item',
    'group',
    'parallel',
    'dependency',
    'edge-stub',
    'grid',
    'wave-boundary',
]);
// Not 'anchor' (nor milestones): a diamond dated on the bound is centred on it, so half
// of it is left of the axis start by design (D6 draws it). Its centre is checked in the model.

function thirdPoints(model: PositionedRoadmap): { third: Date; twoThirds: Date; days: number } {
    const days = Math.round(
        (model.timeline.endDate.getTime() - model.timeline.startDate.getTime()) / DAY_MS,
    );
    return {
        third: addDays(model.timeline.startDate, Math.floor(days / 3)),
        twoThirds: addDays(model.timeline.startDate, Math.floor((days * 2) / 3)),
        days,
    };
}

/** The right bound of a window model, in the full render's x, given the shift. */
interface Bounds {
    /** The axis start of the window model (`cut.left.x`). */
    left: number;
    /** The axis end of the window model (`cut.right.x`), when `until` is set. */
    right?: number;
    /** The full-render x minus the window's x. */
    shift: number;
}

/**
 * Everything the window model has to keep and to leave out of `full`, by
 * position: an item, a container or a diamond is kept when it overlaps the
 * window in the full render's x, with `TOLERANCE_PX` of slack either side, and
 * a kept one holds its full-render x less the shift on each side the cut did
 * not clip.
 */
function expectWindowOfFull(
    label: string,
    full: PositionedRoadmap,
    win: PositionedRoadmap,
    b: Bounds,
) {
    const w = walk(win);
    const f = walk(full);
    const lo = b.left;
    const hi = b.right ?? Number.POSITIVE_INFINITY;
    const inWindowLeft = (x: number): number => x - b.shift;

    // Items: the ones that end after the bound and start before the other bound are
    // in; the ones wholly outside are out; each kept side keeps its full-render x.
    const kept = keyed(
        'item',
        w.items,
        (i) => i.id,
        (i) => i.title,
    );
    const all = keyed(
        'item',
        f.items,
        (i) => i.id,
        (i) => i.title,
    );
    for (const [k, i] of all) {
        const left = inWindowLeft(itemLeft(i));
        const right = inWindowLeft(itemRight(i));
        const mine = kept.get(k);
        if (right > lo + TOLERANCE_PX && left < hi - TOLERANCE_PX) {
            expect(mine, `${label}: ${k} overlaps the window`).toBeDefined();
        } else if (right <= lo - TOLERANCE_PX || left >= hi + TOLERANCE_PX) {
            expect(mine, `${label}: ${k} lies outside the window`).toBeUndefined();
        }
        if (!mine) continue;
        if (left < lo - TOLERANCE_PX) {
            expect(mine.cutLeft, `${label}: ${k} crosses the start bound`).toBeDefined();
        }
        if (mine.cutLeft) {
            // A broken bar whose first stretches lie wholly before the bound loses them: it
            // then starts at its first visible stretch, to the right of the bound.
            const onStretch = (i.stretches ?? []).some(
                (st) => Math.abs(inWindowLeft(st.x) - itemLeft(mine)) <= 0.05,
            );
            if (!(itemLeft(mine) > lo + TOLERANCE_PX && onStretch)) {
                expect(itemLeft(mine), `${label}: ${k} starts at the bound`).toBeCloseTo(lo, 1);
            }
        } else {
            expect(itemLeft(mine), `${label}: ${k} left`).toBeCloseTo(left, 1);
        }
        if (b.right !== undefined && right > b.right + TOLERANCE_PX) {
            expect(mine.cutRight, `${label}: ${k} crosses the end bound`).toBeDefined();
        }
        if (mine.cutRight) {
            // The mirror of the left case: a broken bar cut in a gap ends at its last visible stretch.
            const onStretch = (i.stretches ?? []).some(
                (st) => Math.abs(inWindowLeft(st.x + st.width) - itemRight(mine)) <= 0.05,
            );
            if (!(itemRight(mine) < (b.right ?? 0) - TOLERANCE_PX && onStretch)) {
                expect(itemRight(mine), `${label}: ${k} ends at the bound`).toBeCloseTo(
                    b.right ?? 0,
                    1,
                );
            }
        } else {
            expect(itemRight(mine), `${label}: ${k} right`).toBeCloseTo(right, 1);
        }
    }
    for (const k of kept.keys())
        expect(all.has(k), `${label}: ${k} is in the full render`).toBe(true);

    // Containers: kept boxes hold their full-render x on a side the cut did not clip.
    const boxes = keyed(
        'box',
        w.containers,
        (c) => c.id,
        (c) => c.title ?? c.kind,
    );
    const fullBoxes = keyed(
        'box',
        f.containers,
        (c) => c.id,
        (c) => c.title ?? c.kind,
    );
    for (const [k, c] of boxes) {
        const o = fullBoxes.get(k);
        expect(o, `${label}: ${k} is in the full render`).toBeDefined();
        if (!o) continue;
        expect(c.box.x, `${label}: ${k} starts in the window`).toBeGreaterThanOrEqual(
            lo - TOLERANCE_PX,
        );
        if (c.cutLeft) expect(c.box.x, `${label}: ${k} left`).toBeCloseTo(lo, 1);
        else expect(c.box.x, `${label}: ${k} left`).toBeCloseTo(inWindowLeft(o.box.x), 1);
        const end = c.box.x + c.box.width;
        if (c.cutRight) expect(end, `${label}: ${k} right`).toBeCloseTo(b.right ?? 0, 1);
        else
            expect(end, `${label}: ${k} right`).toBeCloseTo(inWindowLeft(o.box.x + o.box.width), 1);
    }
    for (const [k, o] of fullBoxes) {
        const right = inWindowLeft(o.box.x + o.box.width);
        if (right > lo + TOLERANCE_PX && inWindowLeft(o.box.x) < hi - TOLERANCE_PX) {
            expect(boxes.has(k), `${label}: ${k} overlaps the window`).toBe(true);
        }
    }

    // Diamonds: kept on the bound and after it, up to the end bound.
    for (const [kind, now, then] of [
        ['anchor', w.anchors, f.anchors],
        ['milestone', w.milestones, f.milestones],
    ] as const) {
        const mine = keyed(
            kind,
            now as Array<PositionedAnchor | PositionedMilestone>,
            (d) => d.id,
            (d) => d.title,
        );
        const theirs = keyed(
            kind,
            then as Array<PositionedAnchor | PositionedMilestone>,
            (d) => d.id,
            (d) => d.title,
        );
        for (const [k, d] of theirs) {
            const x = inWindowLeft(d.center.x);
            const m = mine.get(k);
            if (x >= lo - TOLERANCE_PX && x < hi - TOLERANCE_PX) {
                expect(m, `${label}: ${k} lies in the window`).toBeDefined();
            } else if (x < lo - TOLERANCE_PX || x > hi + TOLERANCE_PX) {
                expect(m, `${label}: ${k} lies outside the window`).toBeUndefined();
            }
            if (m) expect(m.center.x, `${label}: ${k} centre`).toBeCloseTo(x, 1);
        }
        for (const k of mine.keys()) expect(theirs.has(k), `${label}: ${k}`).toBe(true);
    }

    // Edges: every kept point is a point of the full edge less the shift; a point at
    // the bound is where a stub or an entering arrow meets the cut.
    const edges = keyed(
        'edge',
        w.edges,
        (e) => `${e.fromId}>${e.toId}`,
        () => '',
    );
    const fullEdges = keyed(
        'edge',
        f.edges,
        (e) => `${e.fromId}>${e.toId}`,
        () => '',
    );
    for (const [k, e] of edges) {
        const o = fullEdges.get(k);
        expect(o, `${label}: ${k} is in the full render`).toBeDefined();
        if (!o) continue;
        for (const [n, p] of e.waypoints.entries()) {
            expect(p.x, `${label}: ${k} waypoint ${n} within the window`).toBeGreaterThanOrEqual(
                lo - TOLERANCE_PX,
            );
            if (b.right !== undefined) {
                expect(p.x, `${label}: ${k} waypoint ${n} within the window`).toBeLessThanOrEqual(
                    b.right + TOLERANCE_PX,
                );
            }
            const atCut = Math.abs(p.x - lo) <= TOLERANCE_PX || Math.abs(p.x - hi) <= TOLERANCE_PX;
            if (atCut) continue;
            // An arrow onto a bar the start bound clipped, whose uncut landing lies left of the
            // bound, runs along the cut and drops onto the bar within the width of the jog it
            // made before the bound (its uncut first-to-last x), not at the uncut x.
            const last = o.waypoints.at(-1);
            const first = o.waypoints[0];
            if (
                last &&
                first &&
                inWindowLeft(last.x) < lo - TOLERANCE_PX &&
                p.x > lo + TOLERANCE_PX &&
                p.x <= lo + Math.abs(last.x - first.x) + TOLERANCE_PX
            ) {
                continue;
            }
            expect(
                o.waypoints.some((q) => Math.abs(inWindowLeft(q.x) - p.x) <= TOLERANCE_PX),
                `${label}: ${k} waypoint ${n} (x ${p.x}) is on the full edge`,
            ).toBe(true);
        }
    }

    // Waves: the wave's own span is untouched, only shifted.
    const fullWaves = new Map((full.waves ?? []).map((v) => [v.id, v]));
    for (const wave of win.waves ?? []) {
        const o = fullWaves.get(wave.id);
        expect(o, `${label}: wave ${wave.id} is in the full render`).toBeDefined();
        if (!o) continue;
        expect(wave.startX, `${label}: wave ${wave.id} start`).toBeCloseTo(
            inWindowLeft(o.startX),
            1,
        );
        expect(wave.endX, `${label}: wave ${wave.id} end`).toBeCloseTo(inWindowLeft(o.endX), 1);
    }

    // Ticks: a column edge of the window is one of the full render's, or the bound.
    for (const t of win.timeline.ticks) {
        expect(t.x, `${label}: tick within the window`).toBeGreaterThanOrEqual(lo - TOLERANCE_PX);
        if (b.right !== undefined) expect(t.x).toBeLessThanOrEqual(b.right + TOLERANCE_PX);
        // A tick on a bound closes the partial column there.
        if (Math.abs(t.x - lo) <= TOLERANCE_PX || Math.abs(t.x - hi) <= TOLERANCE_PX) continue;
        expect(
            full.timeline.ticks.some((q) => Math.abs(inWindowLeft(q.x) - t.x) <= TOLERANCE_PX),
            `${label}: tick at x ${t.x} is a full-render tick`,
        ).toBe(true);
    }
}

/** Nothing of the window model or its SVG is left of the axis start, or past the canvas. */
function expectInsideCanvas(label: string, win: PositionedRoadmap, svg: string, lo: number) {
    expect(maxDrawnX(svg), `${label}: drawn x within the canvas`).toBeLessThanOrEqual(
        win.width + TOLERANCE_PX,
    );
    const { min } = drawnExtent(svg, CHART_LAYERS, true);
    expect(min, `${label}: nothing on the chart is drawn before the bound`).toBeGreaterThanOrEqual(
        lo - TOLERANCE_PX,
    );
    const w = walk(win);
    for (const i of w.items) {
        expect(itemLeft(i), `${label}: item ${i.id ?? i.title}`).toBeGreaterThanOrEqual(
            lo - TOLERANCE_PX,
        );
    }
    for (const d of [...w.anchors, ...w.milestones]) {
        expect(d.center.x, `${label}: diamond ${d.title}`).toBeGreaterThanOrEqual(
            lo - TOLERANCE_PX,
        );
    }
    for (const wave of win.waves ?? []) {
        expect(wave.columnBox.x, `${label}: wave ${wave.id} column`).toBeGreaterThanOrEqual(
            lo - TOLERANCE_PX,
        );
    }
}

const widthFit = (m: PositionedRoadmap): number =>
    planPages({
        format: 'pptx',
        contentWidthPx: m.width,
        contentHeightPx: 1,
        printableWidthPt: 720,
        printableHeightPt: 1e9,
        ptPerPx: 0.75,
        split: false,
        countPages: () => 1,
    }).scale;

/**
 * Each item's top and height measured from the top of its swimlane. The head band
 * above the lanes (the marker row, the now-pill row) is sized from what each piece
 * draws, so a piece's absolute y can differ from the full render's by that band;
 * the row inside the lane is what the pieces share (a common head band across
 * pieces is deferred, specs/render-from.md Defer).
 */
function rows(model: PositionedRoadmap): Map<string, { y: number; height: number }> {
    const out = new Map<string, { y: number; height: number }>();
    const seen = new Map<string, number>();
    const lane = (l: PositionedSwimlane): void => {
        const each = (c: PositionedTrackChild): void => {
            if (c.kind === 'item') {
                const base = `item:${c.id ?? c.title}`;
                const n = seen.get(base) ?? 0;
                seen.set(base, n + 1);
                out.set(`${base}#${n}`, { y: c.box.y - l.box.y, height: c.box.height });
            } else c.children.forEach(each);
        };
        l.children.forEach(each);
        l.nested.forEach(lane);
    };
    model.swimlanes.forEach(lane);
    for (const r of model.includes) r.nestedSwimlanes.forEach(lane);
    return out;
}

describe('render from over the fixture corpus', () => {
    for (const { spec, today } of runnable) {
        it(`${spec.dir}/${spec.sourceFile}`, async () => {
            const full = await layoutSample(spec, { today });
            const fullSvg = await renderSvg(full);

            // 1. A start bound on the axis's natural start is no cut at all.
            const onStart = await layoutSample(spec, { today, from: full.timeline.startDate });
            expect(onStart.cut, 'a start bound on the natural start cuts nothing').toBeUndefined();
            expect(
                (await renderSvg(onStart)) === fullSvg,
                'byte-identical to the uncut render',
            ).toBe(true);

            // 2 and 3. `from` at one third of the axis, against the `until` render of the
            // day before it: that one ends, in the full render's x, where this one starts.
            const { third, twoThirds, days } = thirdPoints(full);
            expect(days, 'an axis long enough to cut in thirds').toBeGreaterThanOrEqual(3);
            const before = await layoutSample(spec, { today, until: addDays(third, -1) });
            const beforeRight = before.cut?.right;
            expect(beforeRight, 'the day before the third point cuts on the right').toBeDefined();
            const from = await layoutSample(spec, { today, from: third });
            const left = from.cut?.left;
            expect(left, 'the third point cuts on the left').toBeDefined();
            expect(from.cut?.right).toBeUndefined();
            if (!beforeRight || !left) return;
            const shift = beforeRight.x - left.x;
            expect(shift, 'the axis start moves left').toBeGreaterThan(0);
            expect(left.x, 'the axis starts at the uncut origin').toBeCloseTo(
                full.timeline.originX,
                1,
            );
            const fromSvg = await renderSvg(from);
            expectInsideCanvas('from', from, fromSvg, left.x);
            expectWindowOfFull('from', full, from, { left: left.x, shift });

            // Both bounds, one and two thirds. The right bound is the `until` render's.
            const untilOnly = await layoutSample(spec, { today, until: twoThirds });
            const untilRight = untilOnly.cut?.right;
            expect(untilRight, 'two thirds cuts on the right').toBeDefined();
            const win = await layoutSample(spec, { today, from: third, until: twoThirds });
            expect(win.cut?.left, 'the window cuts on the left').toBeDefined();
            expect(win.cut?.right, 'the window cuts on the right').toBeDefined();
            if (!untilRight || !win.cut?.left || !win.cut.right) return;
            expect(
                win.cut.right.x,
                'the window ends where `until` ends, less the shift',
            ).toBeCloseTo(untilRight.x - shift, 1);
            const winSvg = await renderSvg(win);
            expectInsideCanvas('window', win, winSvg, win.cut.left.x);
            expect(
                maxDrawnX(
                    winSvg,
                    new Set(['item', 'group', 'parallel', 'dependency', 'edge-stub', 'anchor']),
                ),
                'bars, containers, edges and what hangs on them pass the right cut by no more than the budget',
            ).toBeLessThanOrEqual(win.cut.right.x + CAPTION_OVERHANG_BUDGET_PX + TOLERANCE_PX);
            expectWindowOfFull('window', full, win, {
                left: win.cut.left.x,
                right: win.cut.right.x,
                shift,
            });

            // 5. Paging reads a model no wider than the full one: the width fit k rises.
            expect(widthFit(from), 'k(from) >= k(full)').toBeGreaterThanOrEqual(widthFit(full));
            expect(widthFit(win), 'k(window) >= k(full)').toBeGreaterThanOrEqual(widthFit(full));
        });
    }

    // 4. The three pieces of specs/render-from.md "Goal": they agree with the full
    // render, and with each other, on every kept item's row.
    it('tests/cutoff-crossings.nowline: three pieces agree on every row', async () => {
        const spec = runnable.find((c) => c.spec.sourceFile === 'cutoff-crossings.nowline');
        expect(spec, 'the fixture is in the corpus').toBeDefined();
        if (!spec) return;
        const { spec: s, today } = spec;
        const full = await layoutSample(s, { today });
        const pieces = [
            await layoutSample(s, { today, until: isoToDate('2026-02-15') }),
            await layoutSample(s, {
                today,
                from: isoToDate('2026-02-16'),
                until: isoToDate('2026-03-15'),
            }),
            await layoutSample(s, { today, from: isoToDate('2026-03-16') }),
        ];
        const fullRows = rows(full);
        const seen = new Set<string>();
        for (const [n, piece] of pieces.entries()) {
            const pieceRows = rows(piece);
            expect(pieceRows.size, `piece ${n + 1} draws something`).toBeGreaterThan(0);
            for (const [k, row] of pieceRows) {
                const o = fullRows.get(k);
                expect(o, `piece ${n + 1}: ${k} is in the full render`).toBeDefined();
                if (!o) continue;
                seen.add(k);
                expect(row.y, `piece ${n + 1}: ${k} row y in its lane`).toBeCloseTo(o.y, 6);
                expect(row.height, `piece ${n + 1}: ${k} row height`).toBeCloseTo(o.height, 6);
            }
        }
        // Together the pieces draw every item.
        for (const k of fullRows.keys()) expect(seen.has(k), `${k} is in some piece`).toBe(true);
    });

    // The windows the build draws (the manifest's `from` and `until`) stay inside their
    // canvas and start at their bound: what the review gallery shows.
    for (const entry of [...manifest.EXAMPLES, ...manifest.TESTS].filter((e) => e.from)) {
        it(`${entry.slug}: the manifest's window, from ${entry.from}`, async () => {
            const dir = manifest.EXAMPLES.includes(entry) ? 'examples' : 'tests';
            const file = path.basename(entry.source ?? `${dir}/${entry.slug}.nowline`);
            const spec: SampleSpec = {
                name: `window-${dir}-${file}`,
                sourceFile: file,
                dir,
                theme: entry.theme,
            };
            const today = isoToDate(entry.now ?? manifest.NOW);
            const win = await layoutSample(spec, {
                today,
                from: isoToDate(entry.from ?? ''),
                until: entry.until ? isoToDate(entry.until) : undefined,
            });
            expect(win.cut?.left, 'the manifest bound cuts').toBeDefined();
            if (!win.cut?.left) return;
            expectInsideCanvas(entry.slug, win, await renderSvg(win), win.cut.left.x);
        });
    }
});

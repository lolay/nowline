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
 * to check: the bar isn't clipped, its caption is spilled, or it draws no dot
 * inside). Placement keeps line 1 clear of the dot; the cut refits it to the
 * visible width.
 */
function captionDotOverlap(i: PositionedItem): number | undefined {
    if (!i.cutRight || i.textSpills || i.statusHidden || i.dotSpills) return undefined;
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

/** The largest x any rect, line, circle or path draws, over the layers `layers` (all when omitted). */
function maxDrawnX(svg: string, layers?: ReadonlySet<string>): number {
    let max = Number.NEGATIVE_INFINITY;
    const take = (x: number): void => {
        if (Number.isFinite(x)) max = Math.max(max, x);
    };
    // Split into top-level layer groups: `<g data-layer="...">` runs to the next one.
    const parts = svg.split(/(?=<g data-layer=")/);
    for (const part of parts) {
        const layer = /^<g data-layer="([^"]*)"/.exec(part)?.[1];
        if (layers && (!layer || !layers.has(layer))) continue;
        if (!layers && layer === 'attribution') continue;
        for (const m of part.matchAll(/<(rect|line|circle|path|polygon)\b([^>]*)>/g)) {
            const attrs = m[2];
            const num = (name: string): number | undefined => {
                const v = new RegExp(`\\b${name}="(-?[\\d.]+)"`).exec(attrs)?.[1];
                return v === undefined ? undefined : Number(v);
            };
            if (m[1] === 'rect') {
                const x = num('x');
                const w = num('width');
                if (x !== undefined && w !== undefined) take(x + w);
            } else if (m[1] === 'line') {
                take(num('x1') ?? Number.NaN);
                take(num('x2') ?? Number.NaN);
            } else if (m[1] === 'circle') {
                const cx = num('cx');
                const r = num('r') ?? 0;
                if (cx !== undefined) take(cx + r);
            } else if (m[1] === 'path') {
                const d = /\bd="([^"]*)"/.exec(attrs)?.[1];
                if (d) take(pathMaxX(d));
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
    return max;
}

/** The largest x on a path's data: absolute and relative M L H V C S Q T A Z. */
function pathMaxX(d: string): number {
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
                }
                nx = rel ? cx + a[a.length - 2] : a[a.length - 2];
                ny = rel ? cy + a[a.length - 1] : a[a.length - 1];
            }
            max = Math.max(max, nx);
            cx = nx;
            cy = ny;
            if (upper === 'M') {
                sx = cx;
                sy = cy;
            }
        }
    }
    return max;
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

// A render started at a date (specs/render-from.md, m4.23): the whole
// roadmap is scheduled and placed on a scale whose origin is the start bound
// (D4 (a)), so the layout is the uncut one translated left by one constant;
// the cut then leaves out what lies wholly before the bound and clips what
// crosses it. One case per row of D6's table, the window under `weeks` and
// `months` scales and `calendar:business`, both bounds on one render, the
// identity of a bound on or before the natural start, the two errors, the
// sliver rule (Q1) on both sides, and the shift invariant on real fixtures.

import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { includeChromeGeometry } from '../src/include-chrome-geometry.js';
import {
    ITEM_CAPTION_SPILL_GAP_PX,
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_DECORATION_SPILL_GAP_PX,
    ITEM_STATUS_DOT_RADIUS_PX,
    itemCaptionInsetX,
} from '../src/item-bar-geometry.js';
import {
    type LayoutOptions,
    layoutRoadmap,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
} from '../src/layout.js';
import { collectLayoutInsights } from '../src/layout-insights.js';
import { estimateTextWidth } from '../src/text-measure.js';
import type {
    PositionedGroup,
    PositionedItem,
    PositionedParallel,
    PositionedRoadmap,
    PositionedSwimlane,
    PositionedTrackChild,
} from '../src/types.js';
import { parseAndResolve, parseAndResolveFiles } from './helpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const DAY_MS = 86_400_000;

const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** tests/cutoff-crossings.nowline: weeks of 40 px from Jan 05, bars, a group, a parallel, waves, arrows, footnotes. */
const CROSSINGS = readFileSync(path.join(REPO, 'tests/cutoff-crossings.nowline'), 'utf8');
/** A Monday six weeks in: Design, Discovery and Flows end before it; Build, UI, Docs, SDK and Checkout cross it. */
const FROM = '2026-02-16';
const SHIFT = 6 * 40;

async function layout(source: string, options: LayoutOptions = {}): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    return layoutRoadmap(file, resolved, options);
}

/** The unbounded and the bounded model of one file. */
async function both(
    source: string,
    from: string,
    options: LayoutOptions = {},
): Promise<{ full: PositionedRoadmap; cut: PositionedRoadmap }> {
    const { file, resolved } = await parseAndResolve(source);
    return {
        full: layoutRoadmap(file, resolved, options),
        cut: layoutRoadmap(file, resolved, { ...options, from: day(from) }),
    };
}

function children(lanes: PositionedSwimlane[]): PositionedTrackChild[] {
    const out: PositionedTrackChild[] = [];
    const walk = (list: PositionedTrackChild[]): void => {
        for (const c of list) {
            out.push(c);
            if (c.kind !== 'item') walk(c.children);
        }
    };
    for (const lane of lanes) {
        walk(lane.children);
        out.push(...children(lane.nested));
    }
    return out;
}

function allChildren(model: PositionedRoadmap): PositionedTrackChild[] {
    return [
        ...children(model.swimlanes),
        ...model.includes.flatMap((r) => children(r.nestedSwimlanes)),
    ];
}

function byId(model: PositionedRoadmap, id: string): PositionedTrackChild | undefined {
    return allChildren(model).find((c) => c.id === id);
}

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const c = byId(model, id);
    if (c?.kind !== 'item') throw new Error(`no item ${id}`);
    return c;
}

function container(model: PositionedRoadmap, id: string): PositionedGroup | PositionedParallel {
    const c = byId(model, id);
    if (!c || c.kind === 'item') throw new Error(`no container ${id}`);
    return c;
}

/** The x of the uncut origin's `from`-th day, which the start bound moves to the axis origin. */
function leftX(model: PositionedRoadmap): number {
    const x = model.cut?.left?.x;
    if (x === undefined) throw new Error('no left cut');
    return x;
}

describe('the start bound and the axis', () => {
    it('sets `cut.left` only when the bound falls after the natural start', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        expect(full.cut).toBeUndefined();
        expect(cut.cut?.right).toBeUndefined();
        expect(cut.cut?.left).toMatchObject({
            date: day(FROM),
            naturalStartDate: full.timeline.startDate,
        });
        // The axis starts at the bound, at the uncut origin: the canvas narrows.
        expect(leftX(cut)).toBe(full.timeline.originX);
        expect(cut.timeline.originX).toBe(leftX(cut));
        expect(cut.timeline.box.x).toBe(leftX(cut));
        expect(cut.timeline.startDate).toEqual(day(FROM));
        expect(cut.timeline.endDate).toEqual(full.timeline.endDate);
        expect(cut.timeline.ticks[0].x).toBeCloseTo(leftX(cut), 9);
        expect(cut.width).toBeCloseTo(full.width - SHIFT, 9);
        for (const t of cut.timeline.ticks) expect(t.x).toBeGreaterThanOrEqual(leftX(cut) - 1e-6);
    });

    it('keeps the uncut columns and their labels, from the bound on', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        const label = (m: PositionedRoadmap) => m.timeline.ticks.map((t) => t.label);
        expect(label(cut)).toEqual(label(full).slice(6));
        expect(cut.timeline.ticks[0].label).toBe('Feb 16');
    });

    it('labels a partial first column when the label fits, and drops it otherwise', async () => {
        // Week columns 80 px wide: a Wednesday bound leaves 3 of 5 working days (48 px).
        const source = CROSSINGS.replace('scale:1w', 'scale:2w');
        const roomy = await layout(source, { from: day('2026-02-18') });
        const first = roomy.timeline.ticks[0];
        const second = roomy.timeline.ticks[1];
        expect(first.x).toBeCloseTo(leftX(roomy), 9);
        expect(second.x - first.x).toBeLessThan(80);
        expect(first.label).toBe('Feb 16');
        expect(first.labelX).toBeCloseTo((first.x + second.x) / 2, 9);
        // At 40 px a Friday bound leaves one working day (8 px): no room for "Feb 16".
        const tight = await layout(CROSSINGS, { from: day('2026-02-20') });
        expect(tight.timeline.ticks[0].x).toBeCloseTo(leftX(tight), 9);
        expect(tight.timeline.ticks[0].label).toBeUndefined();
        expect(tight.timeline.ticks[1].label).toBe('Feb 23');
    });

    it('starts a window under a months scale, the first month partial', async () => {
        const source = CROSSINGS.replace('scale:1w', 'scale:1m');
        const { full, cut } = await both(source, '2026-02-10');
        expect(cut.timeline.startDate).toEqual(day('2026-02-10'));
        const ticks = cut.timeline.ticks;
        expect(ticks[0].x).toBeCloseTo(leftX(cut), 9);
        const fullMar = full.timeline.ticks.find((t) => t.label?.startsWith('Mar'));
        // The March tick keeps its uncut x, translated by the shift.
        const shift = item(full, 'pilot').box.x - item(cut, 'pilot').box.x;
        expect(shift).toBeGreaterThan(0);
        const mar = ticks.find((t) => t.label?.startsWith('Mar'));
        expect(mar?.x).toBeCloseTo((fullMar?.x ?? 0) - shift, 6);
        expect(cut.width).toBeLessThan(full.width);
    });

    it('starts a weekend bound on a business calendar where the next working day starts', async () => {
        const source = CROSSINGS.replace('scale:1w', 'scale:1w calendar:business');
        const saturday = await layout(source, { from: day('2026-02-14') });
        const monday = await layout(source, { from: day('2026-02-16') });
        expect(saturday.cut?.left?.date).toEqual(day('2026-02-14'));
        expect(saturday.timeline.startDate).toEqual(day('2026-02-16'));
        expect(saturday.timeline).toEqual(monday.timeline);
        expect(saturday.swimlanes).toEqual(monday.swimlanes);
        for (const run of saturday.timeline.nonWorking ?? []) {
            expect(run.x).toBeGreaterThanOrEqual(leftX(saturday) - 1e-6);
        }
    });

    it('draws the weekend from a Saturday under non-working:show', async () => {
        const source = CROSSINGS.replace('scale:1w', 'scale:1w calendar:business');
        const saturday = await layout(source, { from: day('2026-02-14'), nonWorking: 'show' });
        expect(saturday.timeline.startDate).toEqual(day('2026-02-14'));
        const monday = await layout(source, { from: day('2026-02-16'), nonWorking: 'show' });
        expect(saturday.width).toBeGreaterThan(monday.width);
        for (const run of saturday.timeline.nonWorking ?? []) {
            expect(run.x).toBeGreaterThanOrEqual(leftX(saturday) - 1e-6);
        }
    });
});

describe('the start bound and the natural start', () => {
    it('keeps the model deep-equal on or before the natural start', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        const full = layoutRoadmap(file, resolved);
        expect(layoutRoadmap(file, resolved, { from: day('2026-01-05') })).toEqual(full);
        expect(layoutRoadmap(file, resolved, { from: day('2025-06-01') })).toEqual(full);
        // A weekend just before a Monday start, with the weekend hidden.
        const business = CROSSINGS.replace('scale:1w', 'scale:1w calendar:business');
        const b = await parseAndResolve(business);
        expect(layoutRoadmap(b.file, b.resolved, { from: day('2026-01-03') })).toEqual(
            layoutRoadmap(b.file, b.resolved),
        );
    });

    it('throws a typed error for a bound after the axis end', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        const full = layoutRoadmap(file, resolved);
        const end = full.timeline.endDate;
        let caught: unknown;
        try {
            layoutRoadmap(file, resolved, { from: end });
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(StartBoundAfterEndError);
        expect((caught as StartBoundAfterEndError).from).toEqual(end);
        // The last working day drawn: the axis hides the weekend before it.
        expect(isoDay(end)).toBe('2026-04-27');
        expect(isoDay((caught as StartBoundAfterEndError).end)).toBe('2026-04-24');
        // The axis's last working day still draws; the weekend after it doesn't.
        const last = layoutRoadmap(file, resolved, { from: day('2026-04-24') });
        expect(last.timeline.startDate).toEqual(day('2026-04-24'));
        expect(() => layoutRoadmap(file, resolved, { from: day('2026-04-25') })).toThrow(
            StartBoundAfterEndError,
        );
    });

    it('throws a typed error for a bound after the cutoff', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        expect(() =>
            layoutRoadmap(file, resolved, { from: day('2026-03-02'), until: day('2026-03-01') }),
        ).toThrow(StartBoundAfterCutoffError);
        // A bound equal to the cutoff draws one day.
        const one = layoutRoadmap(file, resolved, {
            from: day('2026-03-02'),
            until: day('2026-03-02'),
        });
        expect(one.timeline.startDate).toEqual(day('2026-03-02'));
        expect(one.timeline.endDate).toEqual(day('2026-03-03'));
        expect(one.timeline.box.width).toBeCloseTo(one.timeline.pixelsPerDay, 9);
    });
});

describe('both bounds on one render', () => {
    it('cuts on both sides in one pass, the pieces agreeing on x', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        const full = layoutRoadmap(file, resolved);
        const window = layoutRoadmap(file, resolved, {
            from: day(FROM),
            until: day('2026-03-06'),
        });
        const right = window.cut?.right;
        expect(right).toBeDefined();
        expect(window.cut?.left).toBeDefined();
        expect(window.timeline.startDate).toEqual(day(FROM));
        // A Friday cutoff ends where Monday starts.
        expect(window.timeline.endDate).toEqual(day('2026-03-09'));
        expect(window.timeline.box.x).toBe(leftX(window));
        expect(window.timeline.box.x + window.timeline.box.width).toBeCloseTo(right?.x ?? 0, 9);
        // SDK spans Jan 26 to Mar 16: cut on both sides, open at both ends.
        const sdk = item(window, 'sdk');
        expect(sdk.cutLeft).toBeDefined();
        expect(sdk.cutRight).toBeDefined();
        expect(sdk.cutLeft?.width).toBe(item(full, 'sdk').box.width);
        expect(sdk.cutRight?.width).toBe(item(full, 'sdk').box.width);
        expect(sdk.box.x).toBeCloseTo(leftX(window), 9);
        expect(sdk.box.x + sdk.box.width).toBeCloseTo(right?.x ?? 0, 9);
        for (const c of allChildren(window)) {
            expect(c.box.x).toBeGreaterThanOrEqual(leftX(window) - 1e-6);
            expect(c.box.x + c.box.width).toBeLessThanOrEqual((right?.x ?? 0) + 1e-6);
        }
        // Two cut lines; one cut line per side.
        expect(Object.keys(window.cut ?? {}).sort()).toEqual(['insights', 'left', 'right']);
    });

    it('keeps the stub of an edge whose target the right cut left out', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        const ids = (m: PositionedRoadmap) => m.edges.map((e) => `${e.fromId}>${e.toId}:${e.head}`);
        // `pilot` starts past Mar 15: the cutoff alone leaves design>pilot as a stub.
        const until = layoutRoadmap(file, resolved, { until: day('2026-03-15') });
        expect(ids(until)).toContain('design>pilot:none');
        const window = layoutRoadmap(file, resolved, {
            from: day(FROM),
            until: day('2026-03-15'),
        });
        expect(byId(window, 'pilot')).toBeUndefined();
        // From `design`, before the bound, to `pilot`, past the cutoff: cut on both sides.
        const both = window.edges.find((e) => e.fromId === 'design' && e.toId === 'pilot');
        expect(both?.head).toBe('none');
        expect(both?.waypoints[0].x).toBeCloseTo(leftX(window), 9);
        expect(both?.waypoints.at(-1)?.x).toBeCloseTo(window.cut?.right?.x ?? 0, 9);
        // An edge whose target the left cut left out still goes.
        expect(ids(window).some((id) => id.startsWith('design>discovery'))).toBe(false);
    });

    it('fits `width` to the visible window, both bounds counted', async () => {
        const width = 300;
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        const full = layoutRoadmap(file, resolved, { width });
        const window = layoutRoadmap(file, resolved, {
            width,
            from: day(FROM),
            until: day('2026-03-06'),
        });
        expect(window.timeline.pixelsPerDay).toBeGreaterThan(full.timeline.pixelsPerDay);
        expect(window.cut?.right?.x).toBeCloseTo(width - 12, 6);
        const fromOnly = layoutRoadmap(file, resolved, { width, from: day(FROM) });
        expect(fromOnly.timeline.pixelsPerDay).toBeGreaterThan(full.timeline.pixelsPerDay);
        expect(fromOnly.timeline.pixelsPerDay).toBeLessThan(window.timeline.pixelsPerDay);
    });
});

describe('D6: what draws at the start bound', () => {
    it('items: leaves out a bar that ends before the bound and clips one across it', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        for (const id of ['design', 'discovery', 'flows'])
            expect(byId(cut, id), id).toBeUndefined();
        const build = item(cut, 'build');
        const whole = item(full, 'build');
        expect(build.cutLeft?.x).toBeCloseTo(whole.box.x - SHIFT, 9);
        expect(build.cutLeft?.width).toBe(whole.box.width);
        expect(build.box.x).toBeCloseTo(leftX(cut), 9);
        expect(build.box.x + build.box.width).toBeCloseTo(whole.box.x + whole.box.width - SHIFT, 9);
        expect(build.dateSpan.startX).toBeCloseTo(leftX(cut), 9);
        expect(build.cutRight).toBeUndefined();
        // Rows are not repacked.
        expect(build.box.y).toBe(whole.box.y);
        expect(build.box.height).toBe(whole.box.height);
        // A bar starting after the bound is whole, translated.
        expect(item(cut, 'pilot').cutLeft).toBeUndefined();
        expect(item(cut, 'pilot').box.x).toBeCloseTo(item(full, 'pilot').box.x - SHIFT, 9);
    });

    it('items: a gapped bar whose first stretch the bound drops lays its caption and dot out again', async () => {
        const abs = path.join(REPO, 'tests/break-stress.nowline');
        const { file, resolved } = await parseAndResolve(await readFile(abs, 'utf8'), abs);
        const full = layoutRoadmap(file, resolved);
        const cut = layoutRoadmap(file, resolved, {
            from: day('2026-02-09'),
            until: day('2026-03-20'),
        });
        const whole = item(full, 'broken');
        const plain = item(cut, 'broken');
        // Uncut, the caption and the dot spill into the gap after a 15 px first stretch.
        expect(whole.stretches?.length).toBe(2);
        expect(whole.captionPlacement).toBe('gap');
        expect(whole.dotSpills).toBe(true);
        // The bound drops that stretch: one plain bar, wide enough for both.
        expect(plain.stretches).toBeUndefined();
        expect(plain.box.x).toBeCloseTo(leftX(cut), 9);
        expect(plain.textSpills).toBe(false);
        expect(plain.dotSpills).toBe(false);
        expect(plain.dotSpillCx).toBeNull();
        expect(plain.titleLines).toEqual(['Broken']);
        // Nothing of it lies left of the axis.
        for (const x of [plain.dotSpillCx, plain.iconSpillX, plain.footnoteSpillStartX]) {
            if (x !== null) expect(x).toBeGreaterThanOrEqual(leftX(cut));
        }
        expect(plain.decorationsRightX).toBeGreaterThanOrEqual(plain.box.x + plain.box.width);
    });

    it('items: a bound inside a break gap runs the dotted gap line from the cut to the first visible stretch (D9)', async () => {
        const source = readFileSync(path.join(REPO, 'tests/cut-gap-crossings.nowline'), 'utf8');
        // The pause of "Paused work" runs Jan 19 to Feb 9; Jan 26 lands inside it.
        const cut = await layout(source, { from: day('2026-01-26') });
        const paused = item(cut, 'paused');
        expect(paused.cutLeft).toBeDefined();
        expect(paused.leadGapFromX).toBeCloseTo(cut.cut?.left?.x ?? -1, 6);
        expect(paused.box.x).toBeGreaterThan(paused.leadGapFromX ?? Number.POSITIVE_INFINITY);
        // A bound inside a stretch cuts it straight, with no gap line; a whole bar has none.
        const inside = await layout(source, { from: day('2026-02-16') });
        expect(item(inside, 'paused').leadGapFromX).toBeUndefined();
        expect(item(await layout(source), 'paused').leadGapFromX).toBeUndefined();
        expect(item(cut, 'steady').leadGapFromX).toBeUndefined();
    });

    it('items: a spilled sliver caption puts its status dot right after the caption (C8)', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full length:12w

swimlane s "S"
  item b "Partner bridge" duration:4w status:in-progress
`;
        // Two days of the four weeks are left: the caption and its dot spill right of the bar.
        const cut = await layout(source, { from: day('2026-01-31') });
        const b = item(cut, 'b');
        expect(b.textSpills).toBe(true);
        expect(b.dotSpills).toBe(true);
        const captionX = b.box.x + b.box.width + ITEM_CAPTION_SPILL_GAP_PX;
        const title = estimateTextWidth(
            b.titleLines?.[0] ?? b.title,
            ITEM_CAPTION_TITLE_FONT_SIZE_PX,
        );
        const dotLeft = (b.dotSpillCx ?? 0) - ITEM_STATUS_DOT_RADIUS_PX;
        // Within the estimate's slack of the caption's real extent, never out at the canvas edge.
        expect(dotLeft).toBeGreaterThanOrEqual(captionX + title);
        expect(dotLeft - (captionX + title)).toBeLessThanOrEqual(ITEM_DECORATION_SPILL_GAP_PX + 24);
        expect(cut.width - (b.dotSpillCx ?? 0)).toBeGreaterThan(40);
    });

    it('items: keeps the bar before the clip so the progress strip is measured from its true start', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item done "Mostly done" duration:8w status:in-progress remaining:30%
`;
        const { full, cut } = await both(source, '2026-02-02');
        const whole = item(full, 'done');
        const clipped = item(cut, 'done');
        expect(clipped.progressFraction).toBe(whole.progressFraction);
        expect(clipped.cutLeft?.x).toBeCloseTo(whole.box.x - 4 * 40, 9);
        expect(clipped.cutLeft?.width).toBe(whole.box.width);
        // The done part ends past the bound: the visible part shows the rest.
        expect(whole.progressFraction).toBeCloseTo(0.7, 9);
        const doneEnd = (clipped.cutLeft?.x ?? 0) + whole.box.width * whole.progressFraction;
        expect(doneEnd).toBeGreaterThan(clipped.box.x);
    });

    it('items: the in-bar caption, link tile and `after:` glyph move to the visible part', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item wide "Wide" duration:10w after:2026-01-05 link:https://example.com labels:[x]

label x "X"
`;
        const { full, cut } = await both(source, '2026-02-02');
        const whole = item(full, 'wide');
        const clipped = item(cut, 'wide');
        const delta = clipped.box.x - (whole.box.x - 4 * 40);
        expect(delta).toBeGreaterThan(0);
        const pin = clipped.inlineDatePins?.find((p) => p.side === 'after');
        const wholePin = whole.inlineDatePins?.find((p) => p.side === 'after');
        if (wholePin && !wholePin.spilled) {
            expect(pin?.glyphTopLeft.x).toBeCloseTo(wholePin.glyphTopLeft.x - 4 * 40 + delta, 9);
        }
        if (!whole.chipsOutside && whole.labelChips.length > 0) {
            expect(clipped.labelChips[0].box.x).toBeCloseTo(
                whole.labelChips[0].box.x - 4 * 40 + delta,
                9,
            );
        }
        expect(clipped.textSpills).toBe(false);
    });

    it('items: a sliver at the bound spills its caption right of the bar (Q1)', async () => {
        // `length:` leaves the axis room past the bar: a sliver's spill never
        // extends the axis (the window ends where the uncut one does).
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full length:12w

swimlane s "S"
  item b "Backend integration" duration:4w status:in-progress
`;
        // Two days of the four weeks are left: about 11 px.
        const { full, cut } = await both(source, '2026-01-31');
        const whole = item(full, 'b');
        const sliver = item(cut, 'b');
        expect(whole.textSpills).toBe(false);
        expect(sliver.cutLeft).toBeDefined();
        expect(sliver.textSpills).toBe(true);
        expect(sliver.titleLines).toEqual(['Backend integration']);
        expect(sliver.titleTruncated).toBeUndefined();
        expect(sliver.decorationsRightX).toBeGreaterThan(sliver.box.x + sliver.box.width + 50);
        expect(cut.width).toBeGreaterThanOrEqual(sliver.decorationsRightX);
        // Without the room the caption stays in the bar, and the dot, too
        // wide for an 11 px visible part, is left out rather than drawn over the cut line.
        const tight = await layout(source.replace(' length:12w', ''), { from: day('2026-01-31') });
        const kept = item(tight, 'b');
        expect(kept.textSpills).toBe(false);
        expect(tight.timeline.endDate).toEqual(
            (await layout(source.replace(' length:12w', ''))).timeline.endDate,
        );
        expect(kept.dotSpills || kept.statusHidden === true).toBe(true);
    });

    it('items: a sliver at the bound keeps its caption in the bar when the next bar on its row is in the way', async () => {
        // Build ends Mar 20: a bound on Mar 16 leaves a week (40 px), and
        // Pilot starts on its row a week later.
        const cut = await layout(CROSSINGS, { today: day('2026-01-12'), from: day('2026-03-16') });
        const build = item(cut, 'build');
        const pilot = item(cut, 'pilot');
        expect(build.cutLeft).toBeDefined();
        expect(pilot.box.y).toBe(build.box.y);
        expect(build.textSpills).toBe(false);
        expect(build.dotSpillCx).toBeNull();
        // No room to spill: the caption stays where the uncut render draws it,
        // sliced by the cut line, never ellipsized (D12).
        const whole = item(await layout(CROSSINGS, { today: day('2026-01-12') }), 'build');
        expect(build.titleTruncated).toBeUndefined();
        expect(build.titleLines).toEqual(whole.titleLines);
        expect(build.captionCut?.fromX).toBeCloseTo(build.box.x, 6);
        expect(build.captionCut?.toX).toBeUndefined();
        expect(build.captionCut?.textX).toBeCloseTo(
            (build.cutLeft?.x ?? 0) + itemCaptionInsetX(false),
            6,
        );
        expect(build.captionCut?.textX).toBeLessThan(build.box.x);
        expect(build.box.x + build.box.width).toBeLessThan(pilot.box.x);
    });

    it('items: a sliver at the bound spills when its column clears the next bar on its row', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item b "Backend integration" duration:4w status:in-progress
  item later "Later" duration:1w after:2026-03-16
  item c "Close" duration:4w status:in-progress
  item next "Next" duration:1w
`;
        // b ends Feb 2, `later` sits 6 weeks past it; c ends Apr 20, `next` right after.
        const cut = await layout(source, { from: day('2026-01-31') });
        const b = item(cut, 'b');
        const later = item(cut, 'later');
        expect(later.box.y).toBe(b.box.y);
        expect(b.textSpills).toBe(true);
        expect(b.decorationsRightX).toBeLessThan(later.box.x);
        const tight = await layout(source, { from: day('2026-04-18') });
        const c = item(tight, 'c');
        expect(item(tight, 'next').box.y).toBe(c.box.y);
        expect(c.textSpills).toBe(false);
        expect(c.dotSpillCx).toBeNull();
        expect(c.titleTruncated).toBeUndefined();
        expect(c.captionCut?.fromX).toBeCloseTo(c.box.x, 6);
    });

    it('items: a sliver at the cutoff spills its caption past the cut line (Q1)', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "Alpha" duration:2w
  item b "Backend sync" duration:4w status:in-progress
`;
        // B starts Jan 19; a cutoff on Jan 20 leaves two days of it.
        const cut = await layout(source, { until: day('2026-01-20') });
        const sliver = item(cut, 'b');
        const cutX = cut.cut?.right?.x ?? 0;
        expect(sliver.cutRight).toBeDefined();
        expect(sliver.textSpills).toBe(true);
        expect(sliver.titleLines).toEqual(['Backend sync']);
        expect(sliver.decorationsRightX).toBeGreaterThan(cutX);
        expect(cut.width).toBeGreaterThanOrEqual(sliver.decorationsRightX);
    });

    it('groups and parallels: left out before the bound, open on the left across it', async () => {
        const source = `${CROSSINGS}
swimlane early "Early"
  group old "Old group"
    item o1 "Old one" duration:2w
  parallel oldp "Old parallel"
    item o2 "Old two" duration:1w
`;
        const { full, cut } = await both(source, FROM);
        expect(byId(full, 'old')).toBeDefined();
        expect(byId(cut, 'old')).toBeUndefined();
        expect(byId(cut, 'oldp')).toBeUndefined();
        expect(byId(cut, 'o1')).toBeUndefined();
        const checkout = container(cut, 'checkout');
        expect(checkout.cutLeft).toBe(true);
        expect(checkout.box.x).toBeCloseTo(leftX(cut), 9);
        const wholeCheckout = container(full, 'checkout');
        expect(checkout.box.x + checkout.box.width).toBeCloseTo(
            wholeCheckout.box.x + wholeCheckout.box.width - SHIFT,
            9,
        );
        expect(checkout.headerHeight).toBe(wholeCheckout.headerHeight);
        const work = container(cut, 'work');
        expect(work.cutLeft).toBe(true);
        expect(work.box.x).toBeCloseTo(leftX(cut), 9);
    });

    it('milestones and anchors: left out before the bound, one dated on it drawn', async () => {
        const source = CROSSINGS.replace(
            'milestone launch "Launch" date:2026-04-06',
            'milestone launch "Launch" date:2026-04-06\nmilestone on-bound "On the bound" date:2026-02-16',
        );
        const { full, cut } = await both(source, FROM);
        expect(full.anchors.map((a) => a.id)).toEqual(['kickoff']);
        expect(cut.anchors).toEqual([]);
        expect(cut.milestones.map((m) => m.id).sort()).toEqual(['launch', 'on-bound', 'on-cutoff']);
        const onBound = cut.milestones.find((m) => m.id === 'on-bound');
        expect(onBound?.center.x).toBeCloseTo(leftX(cut), 9);
        // An after-only milestone before the bound goes too.
        const after = `${source}\nmilestone early-ms "Early" after:design\n`;
        const m = await layout(after, { from: day(FROM) });
        expect(m.milestones.map((x) => x.id)).not.toContain('early-ms');
    });

    it('dependency arrows: left out when the target is before the bound, entering at it with a head otherwise', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        const ids = (m: PositionedRoadmap) => m.edges.map((e) => `${e.fromId}>${e.toId}`);
        expect(ids(full)).toContain('design>discovery');
        expect(ids(full)).toContain('flows>ui');
        expect(ids(cut)).not.toContain('design>discovery');
        // `ui` is kept, but its source's whole route lies before the bound.
        const fullFlows = full.edges.find((e) => e.fromId === 'flows');
        if (fullFlows && (fullFlows.waypoints.at(-1)?.x ?? 0) - SHIFT <= leftX(cut)) {
            expect(ids(cut)).not.toContain('flows>ui');
        }
        const entering = cut.edges.find((e) => e.fromId === 'design' && e.toId === 'pilot');
        const uncut = full.edges.find((e) => e.fromId === 'design' && e.toId === 'pilot');
        expect(entering?.head).toBe(uncut?.head);
        expect(entering?.head).not.toBe('none');
        expect(entering?.waypoints[0].x).toBeCloseTo(leftX(cut), 9);
        // From the bound on, the route is the uncut one, translated.
        const tail = (uncut?.waypoints ?? []).filter((p) => p.x - SHIFT > leftX(cut));
        const kept = (entering?.waypoints ?? []).slice(-tail.length);
        expect(kept.map((p) => p.x)).toEqual(tail.map((p) => p.x - SHIFT));
        for (const e of cut.edges) {
            for (const p of e.waypoints) expect(p.x).toBeGreaterThanOrEqual(leftX(cut) - 1e-6);
        }
    });

    it('now-line: not drawn and its pill row not reserved when today is before the bound', async () => {
        const today = day('2026-01-20');
        const { full, cut } = await both(CROSSINGS, FROM, { today });
        expect(full.nowline).not.toBeNull();
        expect(full.timeline.pillRowHeight).toBeGreaterThan(0);
        expect(cut.nowline).toBeNull();
        expect(cut.timeline.pillRowHeight).toBe(0);
        const codes = (m: PositionedRoadmap) =>
            collectLayoutInsights(m, { today }).map((i) => i.code);
        expect(codes(cut)).not.toContain('NL.W1000');
        // A today inside the window keeps its now-line, translated.
        const inside = day('2026-03-02');
        const { full: f2, cut: c2 } = await both(CROSSINGS, FROM, { today: inside });
        expect(c2.nowline?.x).toBeCloseTo((f2.nowline?.x ?? 0) - SHIFT, 9);
    });

    it('waves: left out before the bound, clipped across it with no left boundary', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        expect(full.waves?.map((w) => w.id)).toEqual(['w1', 'w2', 'w3']);
        expect(cut.waves?.map((w) => w.id)).toEqual(['w2', 'w3']);
        const w2 = cut.waves?.[0];
        expect(w2?.cutLeft).toBe(true);
        expect(w2?.columnBox.x).toBeCloseTo(leftX(cut), 9);
        expect(w2?.strip.box.x).toBeCloseTo(leftX(cut), 9);
        expect(w2?.startX).toBeCloseTo((full.waves?.[1].startX ?? 0) - SHIFT, 9);
        for (const b of cut.waveBoundaries ?? []) expect(b.x).toBeGreaterThan(leftX(cut));
        expect(cut.waves?.[1].cutLeft).toBeUndefined();
    });

    it('non-working bands and working exceptions: before the bound left out, across it clipped', async () => {
        const source = `nowline v1

config

non-working winter-break "Winter break" start:2026-02-02 end:2026-02-13

working crunch "Release crunch" date:2026-01-17

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane s "S"
  item a "A" duration:12w
`;
        const { full, cut } = await both(source, '2026-02-05', { nonWorking: 'show' });
        expect(full.timeline.workingExceptions?.length).toBe(1);
        expect(cut.timeline.workingExceptions).toBeUndefined();
        const titled = (m: PositionedRoadmap) =>
            (m.timeline.nonWorking ?? []).filter((r) => r.titles !== undefined);
        expect(titled(full).length).toBe(1);
        const crossing = titled(cut)[0];
        expect(crossing.x).toBeCloseTo(leftX(cut), 9);
        for (const run of cut.timeline.nonWorking ?? []) {
            expect(run.x).toBeGreaterThanOrEqual(leftX(cut) - 1e-6);
        }
    });

    it('swimlanes: every lane kept with its tab, utilization and overrun tint clipped', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

anchor cap date:2026-01-12

swimlane busy "Busy" capacity:2 before:cap
  item a "A" duration:6w capacity:3
swimlane empty "Empty later"
  item e "Early" duration:1w
`;
        const { full, cut } = await both(source, '2026-01-28');
        expect(cut.swimlanes.map((l) => l.id)).toEqual(full.swimlanes.map((l) => l.id));
        for (const lane of cut.swimlanes) {
            expect(lane.cutLeft).toBe(true);
            expect(lane.box.x).toBe(0);
            expect(lane.tab).toEqual(full.swimlanes.find((l) => l.id === lane.id)?.tab);
        }
        expect(children(cut.swimlanes).map((c) => c.id)).toEqual(['a']);
        const segs = cut.swimlanes[0].utilization?.segments ?? [];
        expect(segs.length).toBeGreaterThan(0);
        for (const s of segs) expect(s.startX).toBeGreaterThanOrEqual(leftX(cut));
        const tint = cut.swimlanes[0].overflowBox;
        expect(full.swimlanes[0].overflowBox?.x).toBeLessThan(leftX(cut) + 16 * 8);
        expect(tint?.x).toBeCloseTo(leftX(cut), 9);
    });

    it('include regions: kept whole on the left, as a lane is', async () => {
        const files = {
            'main.nowline': `nowline v1

include "./partner.nowline" roadmap:isolate

roadmap main "Main" start:2026-01-05 scale:1w calendar:full

swimlane core "Core"
  item a "A" duration:8w
`,
            'partner.nowline': `nowline v1

roadmap partner "Partner" start:2026-01-05 scale:1w calendar:full

anchor kickoff date:2026-01-05
anchor late date:2026-03-02

swimlane plugin "Plugin"
  item alpha "Plugin alpha" duration:2w after:kickoff
  item beta "Plugin beta" duration:4w after:alpha
`,
        };
        const { file, resolved } = await parseAndResolveFiles(files);
        const full = layoutRoadmap(file, resolved);
        const cut = layoutRoadmap(file, resolved, { from: day('2026-01-26') });
        expect(cut.includes.length).toBe(1);
        const region = cut.includes[0];
        expect(region.cutLeft).toBeUndefined();
        expect(region.box.x).toBe(full.includes[0].box.x);
        expect(region.box.x + region.box.width).toBeLessThanOrEqual(cut.width);
        for (const lane of region.nestedSwimlanes) expect(lane.cutLeft).toBe(true);
        expect(children(region.nestedSwimlanes).map((c) => c.id)).toEqual(['beta']);
        expect(full.includes[0].anchors?.map((a) => a.id)).toEqual(['kickoff', 'late']);
        expect(region.anchors?.map((a) => a.id)).toEqual(['late']);
        expect(full.includes[0].cutLeft).toBeUndefined();
    });

    it('footnotes: an entry goes when every host is left out; the others keep their numbers', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        expect(full.footnotes.entries.map((e) => e.number)).toEqual([1, 2]);
        expect(cut.footnotes.entries.map((e) => e.number)).toEqual([2]);
        expect(item(cut, 'pilot').footnoteIndicators).toEqual([2]);
    });

    it('reports the insights of the whole roadmap', async () => {
        const { full, cut } = await both(CROSSINGS, FROM);
        expect(cut.cut?.insights.length).toBeGreaterThan(0);
        expect(collectLayoutInsights(cut)).toEqual(collectLayoutInsights(full));
    });
});

/** Every positioned x the shift invariant compares, by a stable key. */
function geometryXs(model: PositionedRoadmap): Map<string, number> {
    const out = new Map<string, number>();
    const put = (key: string, x: number): void => {
        out.set(key, x);
    };
    const lanes = (list: PositionedSwimlane[], scope: string): void => {
        for (const c of children(list)) {
            if (!c.id) continue;
            const key = `${scope}:${c.kind}:${c.id}`;
            // A clipped box keeps only its right edge.
            const clipped = c.kind === 'item' ? c.cutLeft !== undefined : c.cutLeft === true;
            if (!clipped) put(`${key}:x`, c.box.x);
            put(`${key}:right`, c.box.x + c.box.width);
        }
    };
    lanes(model.swimlanes, 'main');
    model.includes.forEach((r, i) => {
        lanes(r.nestedSwimlanes, `region${i}`);
    });
    for (const m of model.milestones) if (m.id) put(`ms:${m.id}`, m.center.x);
    for (const a of model.anchors) if (a.id) put(`anchor:${a.id}`, a.center.x);
    for (const w of model.waves ?? []) {
        put(`wave:${w.id}:start`, w.startX);
        put(`wave:${w.id}:end`, w.endX);
    }
    return out;
}

describe('corpus regressions', () => {
    async function fixture(rel: string) {
        const abs = path.join(REPO, rel);
        return parseAndResolve(await readFile(abs, 'utf8'), abs, (p) => readFile(p, 'utf8'));
    }
    const today = day('2026-02-09');

    it('a sliver too narrow for its status dot never draws it across the cut line', async () => {
        const { file, resolved } = await fixture('examples/minimal.nowline');
        const cut = layoutRoadmap(file, resolved, { today, from: day('2026-01-23') });
        const research = item(cut, 'research');
        expect(research.cutLeft).toBeDefined();
        expect(research.box.width).toBeLessThan(24);
        if (research.statusHidden !== true) {
            expect(research.dotSpills).toBe(true);
            expect((research.dotSpillCx ?? 0) - 5).toBeGreaterThanOrEqual(
                research.box.x + research.box.width,
            );
        }
    });

    it('an include region keeps its file chip inside a narrow window', async () => {
        const { file, resolved } = await fixture('examples/isolate-include.nowline');
        const cut = layoutRoadmap(file, resolved, { today, from: day('2026-02-18') });
        for (const region of cut.includes) {
            const chrome = includeChromeGeometry(region.box.x, region.label, region.sourcePath);
            expect(chrome.sourceHaloX + chrome.sourceHaloWidth).toBeLessThanOrEqual(cut.width);
        }
    });

    it('ends the window where the uncut axis ends', async () => {
        for (const [rel, from] of [
            ['tests/paged-lane-break.nowline', '2026-01-16'],
            ['tests/break-waves.nowline', '2026-02-23'],
        ] as const) {
            const { file, resolved } = await fixture(rel);
            const full = layoutRoadmap(file, resolved, { today });
            const cut = layoutRoadmap(file, resolved, { today, from: day(from) });
            expect(cut.timeline.endDate, rel).toEqual(full.timeline.endDate);
            const shift = full.timeline.ticks.at(-1)!.x - cut.timeline.ticks.at(-1)!.x;
            for (const t of cut.timeline.ticks.slice(1)) {
                expect(
                    full.timeline.ticks.some((q) => Math.abs(q.x - shift - t.x) < 1e-6),
                    `${rel}: tick ${t.x}`,
                ).toBe(true);
            }
        }
    });
});

describe('the shift invariant (D4 step 6)', () => {
    const fixtures = [
        'tests/cutoff-crossings.nowline',
        'examples/showcase.nowline',
        'examples/waves.nowline',
        'examples/working-calendar.nowline',
        'examples/isolate-include.nowline',
        'tests/non-working-hide.nowline',
    ];
    for (const rel of fixtures) {
        it(`keeps every kept element at its full-render x minus one constant: ${rel}`, async () => {
            const abs = path.join(REPO, rel);
            const source = await readFile(abs, 'utf8');
            const { file, resolved } = await parseAndResolve(source, abs, (p) =>
                readFile(p, 'utf8'),
            );
            const today = day('2026-02-09');
            const full = layoutRoadmap(file, resolved, { today });
            const { startDate, endDate } = full.timeline;
            const days = Math.round((endDate.getTime() - startDate.getTime()) / DAY_MS);
            const from = new Date(startDate.getTime() + Math.floor(days / 3) * DAY_MS);
            const cut = layoutRoadmap(file, resolved, { today, from });
            expect(cut.cut?.left, 'the third point cuts').toBeDefined();
            expect(cut.timeline.pixelsPerDay).toBe(full.timeline.pixelsPerDay);
            const before = geometryXs(full);
            const after = geometryXs(cut);
            expect(after.size).toBeGreaterThan(0);
            let shift: number | undefined;
            for (const [key, x] of after) {
                const uncut = before.get(key);
                expect(uncut, key).toBeDefined();
                const d = (uncut ?? 0) - x;
                shift ??= d;
                expect(d, key).toBeCloseTo(shift, 6);
            }
            expect(shift).toBeGreaterThan(0);
            for (const c of allChildren(cut)) {
                expect(c.box.x).toBeGreaterThanOrEqual(leftX(cut) - 1e-6);
            }
        });
    }
});

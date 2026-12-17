// A render stopped at a date (specs/render-cutoff.md, m4.21): the whole
// roadmap is scheduled and placed on its natural window, then the cut leaves
// out what lies past the cutoff and clips what crosses it. One case per row
// of D4's table, the window cap under several scales and calendars, the
// interactions with `length:`, `today` and `width`, the identity of a cutoff
// on or after the natural end, and the before-start error.

import { describe, expect, it } from 'vitest';
import { CAPTION_OVERHANG_BUDGET_PX } from '../src/axis-columns.js';
import {
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_DECORATION_SPILL_GAP_PX,
    ITEM_STATUS_DOT_INSET_RIGHT_PX,
    ITEM_STATUS_DOT_RADIUS_PX,
    itemCaptionInsetX,
} from '../src/item-bar-geometry.js';
import { CutoffBeforeStartError, type LayoutOptions, layoutRoadmap } from '../src/layout.js';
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

const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

async function layout(source: string, options: LayoutOptions = {}): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    return layoutRoadmap(file, resolved, options);
}

/** The uncut and the cut model of one file. */
async function both(
    source: string,
    until: string,
    options: LayoutOptions = {},
): Promise<{ full: PositionedRoadmap; cut: PositionedRoadmap }> {
    const { file, resolved } = await parseAndResolve(source);
    return {
        full: layoutRoadmap(file, resolved, options),
        cut: layoutRoadmap(file, resolved, { ...options, until: day(until) }),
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

function byId(model: PositionedRoadmap, id: string): PositionedTrackChild | undefined {
    return children(model.swimlanes).find((c) => c.id === id);
}

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const found = byId(model, id);
    if (found?.kind !== 'item') throw new Error(`no item ${id}`);
    return found;
}

function container(model: PositionedRoadmap, id: string): PositionedGroup | PositionedParallel {
    const found = byId(model, id);
    if (!found || found.kind === 'item') throw new Error(`no container ${id}`);
    return found;
}

/** The axis's right end. */
function axisEndX(model: PositionedRoadmap): number {
    return model.timeline.box.x + model.timeline.box.width;
}

// A crossing for every kind of placed content. On `calendar:full` a week is
// 40 px from x 132, so Fri 2026-02-06 ends at x 132 + 33 * 40 / 7.
const CROSSINGS = `nowline v1

roadmap cut "Cut" start:2026-01-05 scale:1w calendar:full

anchor kickoff "Kickoff" date:2026-01-05
anchor late-anchor "Late anchor" date:2026-03-02
milestone on-cut "On cutoff" date:2026-02-06
milestone late-ms "Late" date:2026-03-09
milestone after-b "After Bravo" after:b

footnote f-drop "Only on dropped work" on:[late-item, p]
footnote f-keep "On kept work" on:[a, late-item]
footnote f-group "On the group" on:g

swimlane s1 "S1"
  item a "Alpha" duration:2w status:in-progress remaining:50%
  item b "Bravo crosses" duration:4w status:in-progress remaining:50%
  item late-item "Late item" duration:1w
swimlane s2 "S2"
  group g "Group crossing"
    item c "Charlie" duration:3w
    item d "Delta" duration:3w after:b
  parallel p "Par"
    item e "Echo" duration:2w
    item f "Foxtrot" duration:6w
swimlane empty-later "Empty later"
  item later "Later" duration:2w after:2026-03-02
`;

const CUTOFF = '2026-02-06';
const CUT_X = 132 + (33 * 40) / 7;

describe('the cut descriptor and the axis', () => {
    it('sets `cut` only when the cutoff falls before the natural end', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(full.cut).toBeUndefined();
        expect(cut.cut?.left).toBeUndefined();
        expect(cut.cut?.right).toMatchObject({
            date: day(CUTOFF),
            naturalEndDate: full.timeline.endDate,
        });
        expect(cut.cut?.right?.x).toBeCloseTo(CUT_X, 9);
        // The axis ends at the cut line, the day after the cutoff.
        expect(axisEndX(cut)).toBeCloseTo(CUT_X, 9);
        expect(cut.timeline.endDate).toEqual(day('2026-02-07'));
        expect(cut.timeline.ticks.at(-1)?.x).toBeCloseTo(CUT_X, 9);
        for (const t of cut.timeline.ticks) expect(t.x).toBeLessThanOrEqual(CUT_X + 1e-6);
    });

    it('closes a partial last column on the fixed-stride path with a tick at the axis end', async () => {
        const { cut } = await both(CROSSINGS, CUTOFF);
        const xs = cut.timeline.ticks.map((t) => t.x);
        // Jan 05 to Feb 02 every 40 px, then the cut 4 days into the Feb 02 column.
        expect(xs.slice(0, 5)).toEqual([132, 172, 212, 252, 292]);
        expect(xs[5]).toBeCloseTo(CUT_X, 9);
        const partial = cut.timeline.ticks[4];
        expect(partial.labelX).toBeCloseTo((292 + CUT_X) / 2, 9);
        // "Feb 02" is wider than the 4-day column, so it is dropped.
        expect(partial.label).toBeUndefined();
        expect(cut.timeline.ticks[5].labelX).toBeUndefined();
    });

    it('labels a partial last column its label fits', async () => {
        // Week columns 80 px wide: Feb 09 to the cut is 5 of 7 days.
        const source = CROSSINGS.replace('scale:1w', 'scale:2w');
        const model = await layout(source, { until: day('2026-02-13') });
        const ticks = model.timeline.ticks;
        expect(ticks.map((t) => t.label ?? null)).toEqual([
            'Jan 05',
            'Jan 12',
            'Jan 19',
            'Jan 26',
            'Feb 02',
            'Feb 09',
            null,
        ]);
        expect(ticks.at(-1)?.x).toBeCloseTo(model.cut?.right?.x ?? Number.NaN, 9);
        expect(ticks[5].labelX).toBeCloseTo((ticks[5].x + ticks[6].x) / 2, 9);
    });

    it('caps the window under a months scale, the last month partial', async () => {
        const source = CROSSINGS.replace('scale:1w', 'scale:1m');
        const { full, cut } = await both(source, '2026-02-14');
        expect(cut.timeline.endDate).toEqual(day('2026-02-15'));
        expect(axisEndX(cut)).toBeLessThan(axisEndX(full));
        const ticks = cut.timeline.ticks;
        // Jan 05, Feb 01 and the closing tick at the cut.
        expect(ticks.map((t) => t.label ?? null)).toEqual(['Jan', 'Feb', null]);
        expect(ticks.at(-1)?.x).toBeCloseTo(cut.cut?.right?.x ?? Number.NaN, 9);
    });

    it('ends a weekend cutoff on a business calendar where the next working day starts', async () => {
        const source = CROSSINGS.replace('calendar:full', 'calendar:business');
        const { file, resolved } = await parseAndResolve(source);
        const friday = layoutRoadmap(file, resolved, { until: day('2026-02-06') });
        const saturday = layoutRoadmap(file, resolved, { until: day('2026-02-07') });
        const sunday = layoutRoadmap(file, resolved, { until: day('2026-02-08') });
        expect(friday.timeline.nonWorkingDisplay).toBe('hide');
        for (const m of [friday, saturday, sunday]) {
            // Monday starts at Friday's end: 24 working days at 8 px.
            expect(m.cut?.right?.x).toBe(132 + 25 * 8);
            expect(m.timeline.endDate).toEqual(day('2026-02-09'));
        }
        expect(saturday.cut?.right?.date).toEqual(day('2026-02-07'));
        // Every non-working run is inside the capped window.
        for (const run of friday.timeline.nonWorking ?? []) {
            expect(run.x).toBeLessThanOrEqual(friday.cut?.right?.x ?? 0);
        }
    });

    it('draws the weekend under non-working:show', async () => {
        const source = CROSSINGS.replace('calendar:full', 'calendar:business');
        const { file, resolved } = await parseAndResolve(source);
        const friday = layoutRoadmap(file, resolved, {
            until: day('2026-02-06'),
            nonWorking: 'show',
        });
        const saturday = layoutRoadmap(file, resolved, {
            until: day('2026-02-07'),
            nonWorking: 'show',
        });
        expect(saturday.cut?.right?.x).toBeGreaterThan(
            friday.cut?.right?.x ?? Number.POSITIVE_INFINITY,
        );
        expect(saturday.timeline.endDate).toEqual(day('2026-02-08'));
        // The run straddling the cut is clamped to the axis.
        for (const run of saturday.timeline.nonWorking ?? []) {
            expect(run.x + run.width).toBeLessThanOrEqual((saturday.cut?.right?.x ?? 0) + 1e-6);
        }
    });

    it('caps a `length:` past the cutoff', async () => {
        const source = CROSSINGS.replace('calendar:full', 'calendar:full length:26w');
        const { full, cut } = await both(source, CUTOFF);
        expect(full.timeline.endDate).toEqual(day('2026-07-06'));
        expect(cut.timeline.endDate).toEqual(day('2026-02-07'));
        expect(axisEndX(cut)).toBeCloseTo(CUT_X, 9);
    });

    it('caps a window that `today` extends', async () => {
        const today = day('2026-06-01');
        const { full, cut } = await both(CROSSINGS, CUTOFF, { today });
        expect(full.timeline.endDate.getTime()).toBeGreaterThanOrEqual(today.getTime());
        expect(cut.timeline.endDate).toEqual(day('2026-02-07'));
    });
});

describe('the cutoff and the natural end', () => {
    it('keeps the model deep-equal on or after the natural end', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        const today = day('2026-01-20');
        const full = layoutRoadmap(file, resolved, { today });
        const end = full.timeline.endDate;
        const lastDay = new Date(end.getTime() - 86_400_000);
        for (const until of [lastDay, end, day('2027-01-01')]) {
            expect(layoutRoadmap(file, resolved, { today, until })).toEqual(full);
        }
    });

    it('keeps the model deep-equal when f2 extends the axis for a caption', async () => {
        // A spilled caption on the last item grows the axis past the window
        // (decision 12); a cutoff at or past that end changes nothing.
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "A" duration:3w
  item b "A very long caption that spills past the end" duration:1d
`;
        const { file, resolved } = await parseAndResolve(source);
        const full = layoutRoadmap(file, resolved);
        const extended = full.timeline.endDate;
        const lastDay = new Date(extended.getTime() - 86_400_000);
        expect(layoutRoadmap(file, resolved, { until: lastDay })).toEqual(full);
        // One day short of it cuts.
        const before = new Date(lastDay.getTime() - 86_400_000);
        expect(layoutRoadmap(file, resolved, { until: before }).cut).toBeDefined();
    });

    it('throws a typed error for a cutoff before the start', async () => {
        const { file, resolved } = await parseAndResolve(CROSSINGS);
        let error: unknown;
        try {
            layoutRoadmap(file, resolved, { until: day('2026-01-01') });
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(CutoffBeforeStartError);
        const typed = error as CutoffBeforeStartError;
        expect(typed.until).toEqual(day('2026-01-01'));
        expect(typed.start).toEqual(day('2026-01-05'));
        expect(typed.message).toBe(
            "the cutoff 2026-01-01 is before the roadmap's start, 2026-01-05",
        );
        // The start comes from `today` when the roadmap has no `start:`.
        const noStart = CROSSINGS.replace(' start:2026-01-05', '');
        const parsed = await parseAndResolve(noStart);
        expect(() =>
            layoutRoadmap(parsed.file, parsed.resolved, {
                today: day('2026-03-02'),
                until: day('2026-03-01'),
            }),
        ).toThrow(CutoffBeforeStartError);
        // The start day itself is a cutoff.
        expect(
            layoutRoadmap(file, resolved, { until: day('2026-01-05') }).cut?.right?.x,
        ).toBeCloseTo(132 + 40 / 7, 9);
    });
});

describe('D4: what draws at the cut', () => {
    it('items: leaves out a bar past the cutoff and clips one across it', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(byId(cut, 'late-item')).toBeUndefined();
        const a = item(cut, 'a');
        expect(a).toEqual(item(full, 'a'));
        expect(a.cutRight).toBeUndefined();
        const b = item(cut, 'b');
        const bFull = item(full, 'b');
        expect(b.box.x).toBe(bFull.box.x);
        expect(b.box.x + b.box.width).toBeCloseTo(CUT_X, 9);
        expect(b.cutRight).toEqual({ width: bFull.box.width });
        expect(b.progressFraction).toBe(bFull.progressFraction);
        expect(b.dateSpan.endX).toBeCloseTo(CUT_X, 9);
    });

    it('items: an empty lane stays, so the lane list never changes', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(cut.swimlanes.map((l) => l.id)).toEqual(full.swimlanes.map((l) => l.id));
        const empty = cut.swimlanes.find((l) => l.id === 'empty-later');
        expect(empty?.children).toEqual([]);
        for (const lane of cut.swimlanes) expect(lane.cutRight).toBe(true);
        for (const lane of full.swimlanes) expect(lane.cutRight).toBeUndefined();
        // Rows are not repacked: every lane keeps its box.
        expect(cut.swimlanes.map((l) => l.box.height)).toEqual(
            full.swimlanes.map((l) => l.box.height),
        );
    });

    it('items: an item dated past the cut is left out, never placed before it', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

anchor launch "Launch" date:2026-03-02

swimlane s "S"
  item early "Early" duration:1w
  item pinned "Pinned" duration:1w after:2026-03-09
  item anchored "Anchored" duration:1w after:launch
`;
        const { full, cut } = await both(source, '2026-02-13');
        expect(item(full, 'pinned').box.x).toBeGreaterThan(cut.cut?.right?.x ?? 0);
        expect(item(full, 'anchored').box.x).toBeGreaterThan(cut.cut?.right?.x ?? 0);
        expect(byId(cut, 'pinned')).toBeUndefined();
        expect(byId(cut, 'anchored')).toBeUndefined();
        expect(cut.anchors).toEqual([]);
        for (const c of children(cut.swimlanes)) {
            expect(c.box.x + c.box.width).toBeLessThanOrEqual((cut.cut?.right?.x ?? 0) + 1e-6);
        }
    });

    it('items: a spilled caption overhangs the cut within the budget, then the cut slices it', async () => {
        const title = 'A caption far too long to fit in the overhang budget past the cut line';
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "A" duration:3w
  item tiny "${title}" duration:2d
  item z "Z" duration:4w
`;
        // `tiny` spans Mon-Tue Jan 26-27; a cutoff on Fri Jan 30 keeps it whole.
        const { full, cut } = await both(source, '2026-01-30');
        const tiny = item(cut, 'tiny');
        const cutX = cut.cut?.right?.x ?? 0;
        expect(tiny.textSpills).toBe(true);
        expect(tiny.cutRight).toBeUndefined();
        // Past the budget the caption is not ellipsized: the cut line slices it.
        expect(tiny.titleTruncated).toEqual(item(full, 'tiny').titleTruncated);
        expect(tiny.titleLines).toEqual(item(full, 'tiny').titleLines);
        expect(tiny.captionCut).toEqual({ toX: cutX });
        // A caption that fits the budget overhangs whole, unsliced.
        const short = await both(source.replace(title, 'Short caption'), '2026-01-30');
        const fits = item(short.cut, 'tiny');
        expect(fits.captionCut).toBeUndefined();
        expect(fits.decorationsRightX).toBeLessThanOrEqual(
            cutX + CAPTION_OVERHANG_BUDGET_PX + 1e-6,
        );
        expect(fits.decorationsRightX).toBeGreaterThan(cutX);
        // The canvas grows for the overhang; the axis doesn't.
        expect(short.cut.width).toBeGreaterThanOrEqual(fits.decorationsRightX);
        expect(axisEndX(short.cut)).toBeCloseTo(cutX, 9);
    });

    describe('items: an in-bar caption of a clipped bar is refitted to its visible width', () => {
        const title = 'Build the platform and its release tooling';
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "Alpha" duration:1w
  item wrap "${title}" duration:6w status:in-progress
`;

        /** The right end of a title line, and the left end the status dot (plus its gap) leaves. */
        function firstLineClearance(i: PositionedItem): { end: number; limit: number } {
            const lines = i.titleLines ?? [i.title];
            const x = i.box.x + itemCaptionInsetX(false);
            return {
                end: x + estimateTextWidth(lines[0], ITEM_CAPTION_TITLE_FONT_SIZE_PX),
                limit:
                    i.box.x +
                    i.box.width -
                    ITEM_STATUS_DOT_INSET_RIGHT_PX -
                    ITEM_STATUS_DOT_RADIUS_PX -
                    ITEM_DECORATION_SPILL_GAP_PX,
            };
        }

        it('rewraps to clear the re-anchored dot, with no more lines than the bar had', async () => {
            // `wrap` runs Jan 12 to Feb 20; Feb 16 cuts it in its sixth week.
            const { full, cut } = await both(source, '2026-02-16');
            const whole = item(full, 'wrap');
            const clipped = item(cut, 'wrap');
            expect(clipped.cutRight).toBeDefined();
            expect(clipped.textSpills).toBe(false);
            // The uncut caption wraps to two lines, line 1 running under the cut dot.
            expect(whole.titleLines).toHaveLength(2);
            expect(firstLineClearance({ ...whole, box: clipped.box }).end).toBeGreaterThan(
                firstLineClearance(clipped).limit,
            );
            const lines = clipped.titleLines ?? [];
            expect(lines.length).toBeGreaterThan(0);
            expect(lines.length).toBeLessThanOrEqual(whole.titleLines?.length ?? 0);
            const { end, limit } = firstLineClearance(clipped);
            expect(end).toBeLessThanOrEqual(limit + 1e-6);
            // Every word survives when nothing is ellipsized.
            if (!clipped.titleTruncated) expect(lines.join(' ')).toBe(title);
            // The bar's height and the row's packing are the uncut ones.
            expect(clipped.box.height).toBe(whole.box.height);
            expect(clipped.box.y).toBe(whole.box.y);
        });

        it('slices the caption at the cut when neither the bar nor the overhang can hold it', async () => {
            // Jan 30 leaves the bar a fifth the width, and the whole title is
            // wider than the overhang budget.
            const { full, cut } = await both(source, '2026-01-30');
            const whole = item(full, 'wrap');
            const clipped = item(cut, 'wrap');
            const cutX = cut.cut?.right?.x ?? 0;
            expect(clipped.cutRight).toBeDefined();
            expect(clipped.textSpills).toBe(false);
            expect(clipped.titleTruncated).toBeUndefined();
            expect(clipped.titleLines).toEqual(whole.titleLines);
            // Bar-start caption stays put: the cut slices it at the cut line.
            expect(clipped.captionCut).toMatchObject({ toX: cutX });
            expect(clipped.captionCut?.fromX).toBeUndefined();
        });

        it('spills a caption the bar cannot hold into the overhang when it fits the budget', async () => {
            const short = source.replace(title, 'Build tooling');
            const { cut } = await both(short, '2026-01-14');
            const clipped = item(cut, 'wrap');
            const cutX = cut.cut?.right?.x ?? 0;
            expect(clipped.cutRight).toBeDefined();
            expect(clipped.textSpills).toBe(true);
            expect(clipped.titleTruncated).toBeUndefined();
            expect(clipped.captionCut).toBeUndefined();
            expect(clipped.decorationsRightX).toBeGreaterThan(cutX);
            expect(clipped.decorationsRightX).toBeLessThanOrEqual(
                cutX + CAPTION_OVERHANG_BUDGET_PX + 1e-6,
            );
        });

        it('leaves a bar the cut keeps whole untouched', async () => {
            const { full, cut } = await both(source, '2026-02-06');
            expect(item(cut, 'a').titleLines).toEqual(item(full, 'a').titleLines);
            expect(item(cut, 'a').cutRight).toBeUndefined();
        });
    });

    it('items: a crossing bar moves its spill column to its new end', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "Narrow bar caption" duration:2d
  item b "B" duration:4w
`;
        const { full, cut } = await both(source, '2026-01-05');
        const a = item(cut, 'a');
        const aFull = item(full, 'a');
        expect(aFull.textSpills).toBe(true);
        expect(a.cutRight).toEqual({ width: aFull.box.width });
        const delta = a.box.x + a.box.width - (aFull.box.x + aFull.box.width);
        expect(delta).toBeLessThan(0);
        expect(a.decorationsRightX).toBeCloseTo(aFull.decorationsRightX + delta, 9);
        expect(a.titleTruncated).toBeUndefined();
        expect(aFull.dotSpills).toBe(true);
        expect(a.dotSpillCx).toBeCloseTo((aFull.dotSpillCx ?? 0) + delta, 9);
    });

    it('items: clips a break stretch and leaves out the stretches past the cut', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "Paused work" duration:6w
    break after:1w before:2026-01-26
    break after:4w before:2026-03-02
`;
        const full = await layout(source);
        const stretches = item(full, 'a').stretches ?? [];
        expect(stretches.length).toBe(3);
        // Cut inside the second stretch: two stretches, the second clipped.
        const midSecond = await layout(source, { until: day('2026-02-04') });
        const a = item(midSecond, 'a');
        const cutX = midSecond.cut?.right?.x ?? 0;
        expect(a.stretches?.length).toBe(2);
        expect((a.stretches?.[1].x ?? 0) + (a.stretches?.[1].width ?? 0)).toBeCloseTo(cutX, 9);
        expect(a.cutRight?.stretches).toEqual(stretches);
        // Cut inside the first stretch: a plain bar.
        const midFirst = await layout(source, { until: day('2026-01-07') });
        const plain = item(midFirst, 'a');
        expect(plain.stretches).toBeUndefined();
        expect(plain.captionPlacement).toBeUndefined();
        expect(plain.box.x + plain.box.width).toBeCloseTo(midFirst.cut?.right?.x ?? 0, 9);
    });

    it('items: a cut inside a break gap keeps the last stretch closed and runs the gap to the cut', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "Paused work" duration:8w
    break after:2w duration:3w
swimlane t "T"
  item b "Two pauses" duration:8w
    break after:1w duration:1w
    break after:3w duration:2w
`;
        const full = await layout(source);
        // The first gap: Mon 2026-01-19 to Mon 2026-02-09 for `a`.
        const firstGap = await layout(source, { until: day('2026-01-26') });
        const a = item(firstGap, 'a');
        const cutX = firstGap.cut?.right?.x ?? Number.NaN;
        const aStretches = item(full, 'a').stretches ?? [];
        // One stretch is left, so a plain bar, ended where the stretch ends
        // and not at the cut; the gap's line runs from there to the cut.
        expect(a.stretches).toBeUndefined();
        expect(a.cutRight).toBeDefined();
        expect(a.box.x + a.box.width).toBeCloseTo(aStretches[0].x + aStretches[0].width, 9);
        expect(a.trailGapToX).toBeCloseTo(cutX, 9);
        expect(a.box.x + a.box.width).toBeLessThan(cutX);
        // A cutoff on the last day of the stretch (Sun 2026-01-18) ends it
        // exactly at the cut: whole, so closed, with a gap line of no length.
        const onEdge = await layout(source, { until: day('2026-01-18') });
        const edge = item(onEdge, 'a');
        expect(edge.trailGapToX).toBeCloseTo(onEdge.cut?.right?.x ?? Number.NaN, 9);
        expect(edge.box.x + edge.box.width).toBeCloseTo(edge.trailGapToX ?? Number.NaN, 6);
        // A later gap: `b` has two stretches left, the last one closed.
        const bStretches = item(full, 'b').stretches ?? [];
        expect(bStretches.length).toBe(3);
        // The second gap runs Mon 2026-02-02 to Mon 2026-02-16.
        const laterGap = await layout(source, { until: day('2026-02-09') });
        const b = item(laterGap, 'b');
        const bCutX = laterGap.cut?.right?.x ?? Number.NaN;
        expect(b.stretches?.length).toBe(2);
        const last = b.stretches?.[1];
        expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(
            bStretches[1].x + bStretches[1].width,
            9,
        );
        expect(b.trailGapToX).toBeCloseTo(bCutX, 9);
        expect(b.trailGapToX).toBeGreaterThan((last?.x ?? 0) + (last?.width ?? 0));
    });

    it('items: a cut through a stretch keeps the open end and no trailing gap', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "Paused work" duration:8w
    break after:1w duration:1w
`;
        const model = await layout(source, { until: day('2026-01-26') });
        const a = item(model, 'a');
        expect(a.cutRight).toBeDefined();
        expect(a.trailGapToX).toBeUndefined();
        expect((a.stretches?.[1].x ?? 0) + (a.stretches?.[1].width ?? 0)).toBeCloseTo(
            model.cut?.right?.x ?? 0,
            9,
        );
        // No cut at all, and a start bound, set no trailing gap.
        expect(item(await layout(source), 'a').trailGapToX).toBeUndefined();
        expect(
            item(await layout(source, { from: day('2026-01-26') }), 'a').trailGapToX,
        ).toBeUndefined();
    });

    it('items: clips the `before:` overrun tail and leaves it out when it starts past the cut', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

anchor freeze date:2026-01-26

swimlane s "S"
  item a "Long work with a cap" duration:8w before:freeze
`;
        const full = await layout(source);
        const tail = item(full, 'a').overflowBox;
        expect(tail).toBeDefined();
        const crossing = await layout(source, { until: day('2026-02-13') });
        const clipped = item(crossing, 'a');
        expect(clipped.overflowBox?.x).toBe(tail?.x);
        expect((clipped.overflowBox?.x ?? 0) + (clipped.overflowBox?.width ?? 0)).toBeCloseTo(
            crossing.cut?.right?.x ?? 0,
            9,
        );
        const before = await layout(source, { until: day('2026-01-20') });
        expect(item(before, 'a').overflowBox).toBeUndefined();
        expect(item(before, 'a').overflowLabel).toBeUndefined();
        // The insight still reports the overrun of the whole roadmap.
        expect(collectLayoutInsights(before).map((i) => i.code)).toContain('NL.I1003');
    });

    it('groups and parallels: left out past the cut, clipped across it with the header kept', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(byId(cut, 'p')).toBeUndefined();
        expect(byId(cut, 'e')).toBeUndefined();
        const g = container(cut, 'g');
        const gFull = container(full, 'g');
        expect(g.cutRight).toBe(true);
        expect(g.box.x + g.box.width).toBeCloseTo(CUT_X, 9);
        expect(g.headerHeight).toBe(gFull.headerHeight);
        expect(g.title).toBe(gFull.title);
        // Its header footnote run moves left with the box's end.
        const delta = g.box.x + g.box.width - (gFull.box.x + gFull.box.width);
        expect(g.headerFootnotes?.rightX).toBeCloseTo(
            (gFull.headerFootnotes?.rightX ?? 0) + delta,
            9,
        );
        expect(g.children.map((c) => c.id)).toEqual(['c']);
        expect(gFull.cutRight).toBeUndefined();
    });

    it('milestones and anchors: left out past the cut, one dated on the cutoff drawn', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(full.milestones.map((m) => m.id)).toEqual(['on-cut', 'late-ms', 'after-b']);
        expect(cut.milestones.map((m) => m.id)).toEqual(['on-cut']);
        expect(full.anchors.map((a) => a.id)).toEqual(['kickoff', 'late-anchor']);
        expect(cut.anchors.map((a) => a.id)).toEqual(['kickoff']);
        const onCut = cut.milestones[0];
        expect(onCut.center.x).toBe(full.milestones[0].center.x);
        expect(onCut.center.x).toBeLessThan(CUT_X);
    });

    it('milestones: a slip past the cut is left out, the milestone kept at its date', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

milestone beta "Beta" date:2026-01-26 after:build

swimlane s "S"
  item build "Build" duration:6w
`;
        const full = await layout(source);
        expect(full.milestones[0].slip).toBeDefined();
        const cut = await layout(source, { until: day('2026-02-04') });
        expect(cut.milestones.map((m) => m.id)).toEqual(['beta']);
        expect(cut.milestones[0].slip).toBeUndefined();
        expect(cut.milestones[0].isOverrun).toBe(true);
        expect(cut.milestones[0].labelBox.x + cut.milestones[0].labelBox.width).toBeLessThanOrEqual(
            cut.width,
        );
    });

    it('dependency arrows: left out when the source is past, a headless stub across the cut', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

anchor kickoff "Kickoff" date:2026-01-12

swimlane s1 "S1"
  item a "Alpha" duration:2w
  item cross "Cross" duration:4w
swimlane s2 "S2"
  item spacer "Spacer" duration:5w
  item b "Bravo" duration:1w after:a
  item c "Charlie" duration:1w after:kickoff
swimlane s3 "S3"
  item late "Late" duration:1w after:2026-03-02
  item later "Later" duration:1w after:late
swimlane s4 "S4"
  item wait "Wait" duration:7w
  item tgt "Target" duration:1w after:cross
`;
        const { full, cut } = await both(source, '2026-01-28');
        const cutX = cut.cut?.right?.x ?? 0;
        const edgeIds = (m: PositionedRoadmap): string[] =>
            m.edges.map((e) => `${e.fromId}>${e.toId}`);
        expect(edgeIds(full)).toEqual(
            expect.arrayContaining(['a>b', 'kickoff>c', 'late>later', 'cross>tgt']),
        );
        // A source past the cut, or one the cut clipped, takes its edges along.
        expect(edgeIds(cut)).not.toContain('late>later');
        expect(edgeIds(cut)).not.toContain('cross>tgt');
        expect(item(cut, 'cross').cutRight).toBeDefined();
        const ab = cut.edges.find((e) => e.fromId === 'a' && e.toId === 'b');
        expect(ab?.head).toBe('none');
        expect(ab?.waypoints.at(-1)?.x).toBeCloseTo(cutX, 9);
        // Left of the cut the stub takes the uncut route.
        const abFull = full.edges.find((e) => e.fromId === 'a' && e.toId === 'b');
        const kept = (ab?.waypoints.length ?? 0) - 1;
        expect(ab?.waypoints.slice(0, kept)).toEqual(abFull?.waypoints.slice(0, kept));
        expect(ab?.waypoints.at(-1)?.y).toBe(abFull?.waypoints[kept]?.y);
        for (const e of cut.edges) {
            for (const p of e.waypoints) expect(p.x).toBeLessThanOrEqual(cutX + 1e-6);
        }
        for (const e of full.edges) expect(e.head).not.toBe('none');
    });

    it('items: a bar ending on the cutoff day draws closed, whatever floating point does to its end', async () => {
        // `Prep 4d` then `Ship it 13d` from 2026-01-05 on a 1w scale: the
        // chain ends on 2026-01-21, and `Ship it`'s right end overshoots the
        // cutoff's x by float noise. That noise is not a crossing.
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item prep "Prep" duration:4d
  item ship "Ship it" duration:13d after:prep
  item after "After" duration:1w after:ship
`;
        const { full, cut } = await both(source, '2026-01-21');
        const cutX = cut.cut?.right?.x ?? Number.NaN;
        const shipFull = item(full, 'ship');
        // The premise: the uncut right end is not exactly the cut, so a
        // strict compare reads it as a crossing.
        const rightEnd = Math.max(shipFull.dateSpan.endX, shipFull.box.x + shipFull.box.width);
        expect(rightEnd).toBeGreaterThan(cutX);
        expect(rightEnd - cutX).toBeLessThan(1e-6);
        expect(item(cut, 'ship').cutRight).toBeUndefined();
        expect(item(cut, 'prep').cutRight).toBeUndefined();
        // Not clipped, so `cutEdges` has no reason to take its edges along:
        // `prep>ship` stays, drawn as the uncut chart draws it, and the edge
        // to `after` (which starts on the cutoff day) has nothing left of
        // the view to draw.
        const prepShip = cut.edges.find((e) => e.fromId === 'prep' && e.toId === 'ship');
        const prepShipFull = full.edges.find((e) => e.fromId === 'prep' && e.toId === 'ship');
        expect(prepShip).toEqual(prepShipFull);
        expect(prepShip?.head).not.toBe('none');
    });

    it('now-line: not drawn past the cutoff, and NL.W1000 not raised for it', async () => {
        const today = day('2026-02-20');
        const { full, cut } = await both(CROSSINGS, CUTOFF, { today });
        expect(full.nowline).not.toBeNull();
        expect(cut.nowline).toBeNull();
        expect(cut.timeline.pillRowHeight).toBe(0);
        const codes = (m: PositionedRoadmap): string[] =>
            collectLayoutInsights(m, { today }).map((i) => i.code);
        expect(codes(cut)).not.toContain('NL.W1000');
        // A now-line out of range of the whole roadmap still warns.
        const length = CROSSINGS.replace('calendar:full', 'calendar:full length:8w');
        const late = day('2026-09-01');
        const capped = await layout(length, { today: late, until: day(CUTOFF) });
        const w1000 = collectLayoutInsights(capped, { today: late }).find(
            (i) => i.code === 'NL.W1000',
        );
        expect(w1000?.data.args.end).toBe(
            capped.cut?.right?.naturalEndDate.toISOString().slice(0, 10),
        );
        // A now-line left of the cut stays.
        const early = await layout(CROSSINGS, { today: day('2026-01-20'), until: day(CUTOFF) });
        expect(early.nowline?.x).toBeLessThan(CUT_X);
    });

    it('waves: left out of the strip and columns past the cut, clipped across it', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave w1 "One"
wave w2 "Two"
wave w3 "Three"

footnote on-w3 "On the third wave" on:w3

swimlane s "S"
  item a "A" duration:3w wave:w1
  item b "B" duration:3w wave:w2
  item c "C" duration:2w wave:w3
`;
        // w2 spans Jan 26 to Feb 16; a cutoff on Feb 4 crosses it.
        const { full, cut } = await both(source, '2026-02-04');
        const cutX = cut.cut?.right?.x ?? 0;
        expect(full.waves?.map((w) => w.id)).toEqual(['w1', 'w2', 'w3']);
        expect(cut.waves?.map((w) => w.id)).toEqual(['w1', 'w2']);
        const w2 = cut.waves?.[1];
        expect(w2?.cutRight).toBe(true);
        expect((w2?.columnBox.x ?? 0) + (w2?.columnBox.width ?? 0)).toBeCloseTo(cutX, 9);
        expect((w2?.strip.box.x ?? 0) + (w2?.strip.box.width ?? 0)).toBeCloseTo(cutX, 9);
        expect(w2?.endX).toBe(full.waves?.[1].endX);
        const cell = w2?.strip.cell;
        if (cell) expect(cell.x + cell.width).toBeLessThanOrEqual(cutX);
        expect(cut.waves?.[0].cutRight).toBeUndefined();
        for (const b of cut.waveBoundaries ?? []) expect(b.x).toBeLessThan(cutX);
        // The footnote only on the third wave goes; the insights still see it.
        expect(cut.footnotes.entries).toEqual([]);
        expect(collectLayoutInsights(cut)).toEqual(collectLayoutInsights(full));
    });

    it('non-working bands and working exceptions: past the cut left out, across it clipped', async () => {
        const source = `nowline v1

config

non-working winter-break "Winter break" start:2026-02-02 end:2026-02-13

working crunch "Release crunch" date:2026-03-07

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane s "S"
  item a "A" duration:12w
`;
        const { full, cut } = await both(source, '2026-02-05', { nonWorking: 'show' });
        const cutX = cut.cut?.right?.x ?? 0;
        expect(full.timeline.workingExceptions?.length).toBe(1);
        expect(cut.timeline.workingExceptions).toBeUndefined();
        const titled = (m: PositionedRoadmap) =>
            (m.timeline.nonWorking ?? []).filter((r) => r.titles !== undefined);
        expect(titled(full).length).toBe(1);
        const crossing = titled(cut)[0];
        expect(crossing.x + crossing.width).toBeCloseTo(cutX, 9);
        expect(titled(full)[0].x + titled(full)[0].width).toBeGreaterThan(cutX);
        for (const run of cut.timeline.nonWorking ?? []) {
            expect(run.x + run.width).toBeLessThanOrEqual(cutX + 1e-6);
        }
    });

    it('swimlanes: utilization segments and the lane overrun tint clipped', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

anchor cap date:2026-01-26

swimlane busy "Busy" capacity:2 before:cap
  item a "A" duration:6w capacity:3
`;
        const { full, cut } = await both(source, '2026-02-04');
        const cutX = cut.cut?.right?.x ?? 0;
        const segs = cut.swimlanes[0].utilization?.segments ?? [];
        expect(full.swimlanes[0].utilization?.segments.some((s) => s.endX > cutX)).toBe(true);
        expect(segs.length).toBeGreaterThan(0);
        for (const s of segs) expect(s.endX).toBeLessThanOrEqual(cutX);
        const tint = cut.swimlanes[0].overflowBox;
        expect(tint).toBeDefined();
        expect((tint?.x ?? 0) + (tint?.width ?? 0)).toBeCloseTo(cutX, 9);
        const early = await layout(source, { until: day('2026-01-20') });
        expect(early.swimlanes[0].overflowBox).toBeUndefined();
    });

    it('include regions: kept, the box ended at the cut and open on the right', async () => {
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
  item alpha "Plugin alpha" duration:4w after:kickoff
  item beta "Plugin beta" duration:2w after:alpha
`,
        };
        const { file, resolved } = await parseAndResolveFiles(files);
        const full = layoutRoadmap(file, resolved);
        const cut = layoutRoadmap(file, resolved, { until: day('2026-01-21') });
        const cutX = cut.cut?.right?.x ?? 0;
        expect(cut.includes.length).toBe(1);
        const region = cut.includes[0];
        expect(region.cutRight).toBe(true);
        expect(region.box.x + region.box.width).toBeCloseTo(cutX, 9);
        for (const lane of region.nestedSwimlanes) {
            expect(lane.box.width).toBe(region.box.width);
            expect(lane.cutRight).toBe(true);
        }
        expect(children(region.nestedSwimlanes).map((c) => c.id)).toEqual(['alpha']);
        expect(full.includes[0].anchors?.map((a) => a.id)).toEqual(['kickoff', 'late']);
        expect(region.anchors?.map((a) => a.id)).toEqual(['kickoff']);
        expect(full.includes[0].cutRight).toBeUndefined();
    });

    it('footnotes: an entry goes when every host is left out; the others keep their numbers', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(full.footnotes.entries.map((e) => e.number)).toEqual([1, 2, 3]);
        expect(cut.footnotes.entries.map((e) => e.number)).toEqual([2, 3]);
        expect(item(cut, 'a').footnoteIndicators).toEqual([2]);
        expect(cut.footnotes.box.height).toBeLessThan(full.footnotes.box.height);
        expect(cut.height).toBeLessThan(full.height);
    });
});

describe('the cut keeps the placement', () => {
    it('keeps the x of every kept entity left of the cut, without a width', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        const cutX = cut.cut?.right?.x ?? 0;
        for (const c of children(cut.swimlanes)) {
            const before = byId(full, c.id ?? '');
            if (!c.id || !before) continue;
            expect(c.box.x, c.id).toBe(before.box.x);
            if (c.box.x + c.box.width < cutX - 1e-6)
                expect(c.box.width, c.id).toBe(before.box.width);
        }
        for (const m of cut.milestones) {
            expect(m.center.x).toBe(full.milestones.find((f) => f.id === m.id)?.center.x);
        }
        for (const a of cut.anchors) {
            expect(a.center.x).toBeCloseTo(
                full.anchors.find((f) => f.id === a.id)?.center.x ?? 0,
                9,
            );
        }
        expect(cut.timeline.box.x).toBe(full.timeline.box.x);
        expect(cut.timeline.pixelsPerDay).toBe(full.timeline.pixelsPerDay);
    });

    it('fits `width` to the visible window', async () => {
        const width = 300;
        const { full, cut } = await both(CROSSINGS, CUTOFF, { width });
        // The cut window is narrower, so it keeps more pixels per day, and
        // the axis ends a gutter short of the width.
        expect(cut.timeline.pixelsPerDay).toBeGreaterThan(full.timeline.pixelsPerDay);
        expect(axisEndX(cut)).toBeCloseTo(width - 12, 6);
        expect(cut.cut?.right?.x).toBeCloseTo(width - 12, 6);
        // Without a cut inside the window, the width fit is the uncut one.
        const late = await layout(CROSSINGS, { width, until: day('2030-01-01') });
        expect(late).toEqual(full);
    });

    it('reports the insights of the whole roadmap', async () => {
        const { full, cut } = await both(CROSSINGS, CUTOFF);
        expect(cut.cut?.insights.length).toBeGreaterThan(0);
        expect(collectLayoutInsights(cut)).toEqual(collectLayoutInsights(full));
        expect(collectLayoutInsights(cut, { locale: 'fr' })).toEqual(
            collectLayoutInsights(full, { locale: 'fr' }),
        );
    });

    it('draws nothing past the canvas', async () => {
        const { cut } = await both(CROSSINGS, CUTOFF);
        for (const c of children(cut.swimlanes)) {
            expect(c.box.x + c.box.width).toBeLessThanOrEqual(cut.width);
        }
        for (const m of [...cut.milestones, ...cut.anchors]) {
            expect(m.labelBox.x + m.labelBox.width).toBeLessThanOrEqual(cut.width);
        }
    });
});

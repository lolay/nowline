// specs/break.md §6 (m3.s1): `PositionedItem.stretches`, the caption cluster's
// three places and the row footprint, checked against engine C's stretches.

import { describe, expect, it } from 'vitest';
import {
    collectLayoutInsights,
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { ITEM_SPILL_GUTTER_PX, ITEM_STATUS_DOT_RADIUS_PX } from '../src/item-bar-geometry.js';
import { FILE_A, FILE_W, FILE_W_NO_WALLET_BREAK, FULL_HEADER } from './break-roadmaps.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 1, 2));
// Stretch ends are not snapped to a working day, so ends compare with a tolerance.
const TOL = 1e-3;
// One seam at each OUTER end (specs/true-width-layout.md §3.1).
const SEAM = 1;

async function laidOut(source: string) {
    const { file, resolved } = await parseAndResolve(source);
    const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    const schedule = scheduleRoadmap(file, resolved, { today: TODAY });
    return { file, model, schedule };
}

function itemsOf(model: PositionedRoadmap): Map<string, PositionedItem> {
    const out = new Map<string, PositionedItem>();
    const walk = (children: PositionedTrackChild[]): void => {
        for (const child of children) {
            if (child.kind === 'item') {
                if (child.id) out.set(child.id, child);
            } else {
                walk(child.children);
            }
        }
    };
    for (const lane of model.swimlanes) walk(lane.children);
    return out;
}

function xOf(
    model: PositionedRoadmap,
    schedule: ReturnType<typeof scheduleRoadmap>,
    date: Date,
): number {
    const { originX, pixelsPerDay } = model.timeline;
    return (
        originX + schedule.calendar.working.workingIndexOf(schedule.startDate, date) * pixelsPerDay
    );
}

describe('PositionedItem.stretches', () => {
    it('has one bar per stretch, on the dates engine C gives', async () => {
        const { model, schedule } = await laidOut(FILE_W);
        const item = itemsOf(model).get('search')!;
        const dates = schedule.items.get('search')!.stretches!;
        expect(dates).toHaveLength(3);
        expect(item.stretches).toHaveLength(3);
        const bars = item.stretches!;
        dates.forEach((d, k) => {
            const left = xOf(model, schedule, d.start);
            const right = xOf(model, schedule, d.end);
            // An outer end keeps its seam; a side that faces a gap is exactly on the date.
            expect(bars[k].x).toBeCloseTo(k === 0 ? left + SEAM : left, 3);
            const barRight = bars[k].x + bars[k].width;
            expect(
                Math.abs(barRight - (k === dates.length - 1 ? right - SEAM : right)),
            ).toBeLessThan(TOL);
        });
    });

    it('keeps box as the hull and the model sorted left to right with gaps between', async () => {
        const { model } = await laidOut(FILE_W);
        const item = itemsOf(model).get('search')!;
        const bars = item.stretches!;
        expect(item.box.x).toBeCloseTo(bars[0].x, 6);
        const last = bars[bars.length - 1];
        expect(item.box.x + item.box.width).toBeCloseTo(last.x + last.width, 6);
        for (let k = 1; k < bars.length; k += 1) {
            expect(bars[k].x).toBeGreaterThan(bars[k - 1].x + bars[k - 1].width);
        }
    });

    it('positions an item whose breaks all collapse exactly like a plain item', async () => {
        const withBreak = itemsOf((await laidOut(FILE_W)).model).get('wallet')!;
        const plain = itemsOf((await laidOut(FILE_W_NO_WALLET_BREAK)).model).get('wallet')!;
        expect(withBreak.stretches).toBeUndefined();
        expect(withBreak.captionPlacement).toBeUndefined();
        expect(withBreak.pauseTooltips).toBeUndefined();
        expect(withBreak.box).toEqual(plain.box);
        expect(withBreak.textSpills).toBe(plain.textSpills);
    });

    it('gives a plain item no stretches', async () => {
        const item = itemsOf((await laidOut(FILE_W)).model).get('auth')!;
        expect(item.stretches).toBeUndefined();
        expect(item.captionPlacement).toBeUndefined();
    });

    it('lists one pause line per gap, from engine C dates', async () => {
        const { model } = await laidOut(FILE_A);
        const item = itemsOf(model).get('warehouse')!;
        expect(item.pauseTooltips).toEqual([
            'Paused 2026-01-19 to 2026-02-23',
            'Paused 2026-03-09 to 2026-04-13',
        ]);
    });
});

describe('pause tooltips on a weekday calendar', () => {
    const WEEKDAYS = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item work "Work" duration:4w
    break after:1w duration:2w
`;

    it('starts the pause on the first working day not worked, not the Saturday', async () => {
        const item = itemsOf((await laidOut(WEEKDAYS)).model).get('work')!;
        // Work ran Mon 01-05 to Fri 01-09; the stretch's exclusive end is Sat 01-10.
        expect(item.pauseTooltips).toEqual(['Paused 2026-01-12 to 2026-01-26']);
    });

    it('is unchanged on a full calendar', async () => {
        const item = itemsOf(
            (await laidOut(WEEKDAYS.replace('calendar:business', 'calendar:full'))).model,
        ).get('work')!;
        expect(item.pauseTooltips).toEqual(['Paused 2026-01-12 to 2026-01-26']);
    });
});

describe('a pause that holds no working day under non-working:show', () => {
    // mocks ends Friday 01-09 and review starts Monday 01-12: the break stops
    // build at Friday's end and resumes it on Monday, a pause of no working
    // day. Engine C collapses it (specs/break.md §4.2), and so must the chart
    // when it draws the weekend (r3.f8).
    const PAUSE = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item mocks "Mocks" duration:1w
  item review "Review" duration:1w

swimlane b "B"
  item build "Build" duration:3w
    break after:mocks before:review
`;
    const PLAIN = PAUSE.replace('\n    break after:mocks before:review', '');

    async function buildIn(source: string, nonWorking: 'hide' | 'show') {
        const { file, resolved } = await parseAndResolve(source);
        const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY, nonWorking });
        return itemsOf(model).get('build')!;
    }

    for (const nonWorking of ['hide', 'show'] as const) {
        it(`draws one bar, as a plain item (${nonWorking})`, async () => {
            const withBreak = await buildIn(PAUSE, nonWorking);
            const plain = await buildIn(PLAIN, nonWorking);
            expect(withBreak.stretches).toBeUndefined();
            expect(withBreak.pauseTooltips).toBeUndefined();
            expect(withBreak.box).toEqual(plain.box);
        });
    }

    it('matches engine C, which opens no gap', async () => {
        const { schedule } = await laidOut(PAUSE);
        const build = schedule.items.get('build')!;
        expect(build.stretches).toBeUndefined();
        expect(build.breakWindows).toBeUndefined();
    });
});

describe('caption cluster', () => {
    it('wraps a title inside the first stretch when it fits there', async () => {
        const item = itemsOf((await laidOut(FILE_W)).model).get('search')!;
        expect(item.captionPlacement).toBe('inside');
        expect(item.textSpills).toBe(false);
        expect(item.titleLines).toEqual(['Search', 'rebuild']);
        // The status dot is in the first stretch, not at the hull's right edge.
        expect(item.dotSpills).toBe(false);
    });

    it('spills into the first gap when it ends before the second stretch', async () => {
        const { model } = await laidOut(FILE_A);
        const item = itemsOf(model).get('warehouse')!;
        expect(item.captionPlacement).toBe('gap');
        expect(item.textSpills).toBe(true);
        const [first, second] = item.stretches!;
        expect(item.decorationsRightX).toBeGreaterThanOrEqual(item.box.x + item.box.width);
        // The spill cluster the layout reserved is the one in the first gap.
        const firstRight = first.x + first.width;
        expect(firstRight).toBeLessThan(second.x);
        const insights = collectLayoutInsights(model, { locale: 'en-US' });
        expect(insights.some((i) => i.code === 'NL.I1000' && i.entityId === 'warehouse')).toBe(
            false,
        );
    });

    it('spills right of the last stretch, with NL.I1000, when the gap is too small', async () => {
        const source = `${FULL_HEADER}
swimlane a "A"
  item long "A rather long item title that cannot fit anywhere" duration:2w
    break after:1w duration:1w
  item next "Next" duration:2w
`;
        const { model } = await laidOut(source);
        const items = itemsOf(model);
        const item = items.get('long')!;
        expect(item.captionPlacement).toBe('last');
        expect(item.textSpills).toBe(true);
        expect(item.stretches).toHaveLength(2);
        expect(item.decorationsRightX).toBeGreaterThan(item.box.x + item.box.width);
        const insights = collectLayoutInsights(model, { locale: 'en-US' });
        expect(insights.some((i) => i.code === 'NL.I1000' && i.entityId === 'long')).toBe(true);
        // The row packer's footprint covers the spill: the next item drops a row.
        expect(items.get('next')!.box.y).toBeGreaterThan(item.box.y);
    });
});

describe('caption clearance in the first gap', () => {
    // A cluster in the gap keeps the gutter a spill keeps before the next bar
    // elsewhere (ITEM_SPILL_GUTTER_PX): one exactly as wide as the gap must not
    // touch the next stretch. Sweep the title width finely (an `i` is a few px)
    // so some title ends within the gutter of the second stretch. The first
    // stretch is a day wide, so the status dot spills and trails the cluster.
    it('never places a caption closer to the next stretch than the spill gutter', async () => {
        const placements: Array<string | undefined> = [];
        let tightest = Number.POSITIVE_INFINITY;
        for (let n = 1; n <= 110; n += 1) {
            const source = `${FULL_HEADER}
swimlane a "A"
  item w "${'i'.repeat(n)}" duration:3d
    break after:1d duration:8w
`;
            const item = itemsOf((await laidOut(source)).model).get('w')!;
            const [, second] = item.stretches!;
            placements.push(item.captionPlacement);
            if (item.captionPlacement === 'gap') {
                const clusterRight = item.dotSpillCx! + ITEM_STATUS_DOT_RADIUS_PX;
                expect(clusterRight + ITEM_SPILL_GUTTER_PX, `${n} chars`).toBeLessThanOrEqual(
                    second.x + TOL,
                );
                tightest = Math.min(tightest, second.x - clusterRight);
            }
        }
        // The sweep covers both placements, in order: the title moves to `last`
        // once it is within the gutter of the second stretch, not only past it.
        expect(placements).toContain('gap');
        expect(placements).toContain('last');
        expect(placements.lastIndexOf('gap')).toBeLessThan(placements.indexOf('last'));
        expect(tightest).toBeGreaterThanOrEqual(ITEM_SPILL_GUTTER_PX - TOL);
    });
});

describe('row footprint', () => {
    it('reserves only the hull for a caption in the first gap', async () => {
        const items = itemsOf((await laidOut(FILE_A)).model);
        const warehouse = items.get('warehouse')!;
        const dashboards = items.get('dashboards')!;
        // Dashboards starts where Warehouse ends and shares its row.
        expect(dashboards.box.y).toBe(warehouse.box.y);
        expect(dashboards.box.x).toBeGreaterThan(warehouse.box.x + warehouse.box.width);
    });

    it('lands no item inside a gap of the same row', async () => {
        const source = `${FULL_HEADER}
swimlane a "A"
  item gappy "Gappy" duration:3w
    break after:1w duration:1w
  parallel
    item p1 "P1" duration:1w
    item p2 "P2" duration:1w
`;
        const items = itemsOf((await laidOut(source)).model);
        const gappy = items.get('gappy')!;
        for (const other of [items.get('p1')!, items.get('p2')!]) {
            const overlapsRow = other.box.y < gappy.box.y + gappy.box.height;
            const overlapsX =
                other.box.x < gappy.box.x + gappy.box.width &&
                other.box.x + other.box.width > gappy.box.x;
            expect(overlapsRow && overlapsX).toBe(false);
        }
    });
});

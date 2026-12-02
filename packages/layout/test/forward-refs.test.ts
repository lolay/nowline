// Forward references (specs/dsl.md "Dependencies and Anchoring"): an
// `after:` naming work placed later (a later swimlane, a later parallel
// track) is honoured, so swimlane order stays a presentation choice. Engine C
// settles the walk (`settleForwardRefs`) and engine A reads C's spans for the
// work it has not placed yet; both must agree, and the dependency arrow must
// run forward in time. A loop that closes through lane order is a validation
// error; layout then ignores the forward references, as it did before.

import type { ResolveResult } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedSwimlane,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { ITEM_SEAM_PX } from '../src/themes/shared.js';
import { parseAndResolve, parseAndResolveFiles } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));

function collectItems(children: PositionedTrackChild[], out: PositionedItem[]): void {
    for (const child of children) {
        if (child.kind === 'item') out.push(child);
        else collectItems(child.children, out);
    }
}

/** The chart's logical `[start, end]` of every named item in `lanes`, in weeks. */
function chartWeeks(
    model: PositionedRoadmap,
    lanes: PositionedSwimlane[] = model.swimlanes,
): Record<string, [number, number]> {
    const items: PositionedItem[] = [];
    for (const lane of lanes) collectItems(lane.children, items);
    const { originX, pixelsPerDay } = model.timeline;
    const weeks = (x: number): number => Math.round(((x - originX) / pixelsPerDay / 7) * 100) / 100;
    const out: Record<string, [number, number]> = {};
    for (const it of items) {
        if (!it.id) continue;
        out[it.id] = [
            weeks(it.box.x - ITEM_SEAM_PX),
            weeks(it.box.x + it.box.width + ITEM_SEAM_PX),
        ];
    }
    return out;
}

function scheduleOf(file: Parameters<typeof scheduleRoadmap>[0], resolved: ResolveResult) {
    return scheduleRoadmap(file, resolved, { today: TODAY });
}

async function weeksOf(source: string) {
    const { file, resolved } = await parseAndResolve(source);
    const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    const schedule = scheduleOf(file, resolved);
    const weeks = (d: Date): number =>
        Math.round(((d.getTime() - schedule.startDate.getTime()) / 86_400_000 / 7) * 100) / 100;
    const days: Record<string, [number, number]> = {};
    for (const [id, s] of schedule.items) days[id] = [weeks(s.start), weeks(s.end)];
    return { model, chart: chartWeeks(model), schedule: days, raw: schedule, resolved };
}

const HEADER = `nowline v1

roadmap r "R" start:2026-01-05 calendar:full scale:1w
`;

describe('forward references', () => {
    it('starts an item after work in a later swimlane (the issue repro)', async () => {
        const { model, chart, schedule } = await weeksOf(`${HEADER}
swimlane data "Data"
  item a "A" duration:2w
  item b "B" duration:2w after:p

swimlane partner "Partner"
  item p "P" duration:10w
`);
        expect(schedule).toEqual({ a: [0, 2], b: [10, 12], p: [0, 10] });
        expect(chart).toEqual(schedule);
        // The arrow runs forward in time: from p's end to b's start.
        const edge = model.edges.find((e) => e.fromId === 'p' && e.toId === 'b');
        expect(edge).toBeDefined();
        const first = edge!.waypoints[0];
        const last = edge!.waypoints[edge!.waypoints.length - 1];
        expect(last.x).toBeGreaterThanOrEqual(first.x);
    });

    it('lays out the same whichever lane is declared first', async () => {
        const forward = await weeksOf(`${HEADER}
swimlane data "Data"
  item a "A" duration:2w
  item b "B" duration:2w after:p

swimlane partner "Partner"
  item p "P" duration:10w
`);
        const backward = await weeksOf(`${HEADER}
swimlane partner "Partner"
  item p "P" duration:10w

swimlane data "Data"
  item a "A" duration:2w
  item b "B" duration:2w after:p
`);
        expect(forward.schedule).toEqual(backward.schedule);
        expect(forward.chart).toEqual(backward.chart);
    });

    it('honours references both ways between two lanes when there is no loop', async () => {
        const { chart, schedule } = await weeksOf(`${HEADER}
swimlane x "X"
  item a "A" duration:1w
  item b "B" duration:1w after:q

swimlane y "Y"
  item q "Q" duration:3w after:a
  item r "R" duration:1w
`);
        expect(schedule).toEqual({ a: [0, 1], b: [4, 5], q: [1, 4], r: [4, 5] });
        expect(chart).toEqual(schedule);
    });

    it('settles a chain of forward references across three lanes', async () => {
        const { chart, schedule } = await weeksOf(`${HEADER}
swimlane one "One"
  item a "A" duration:1w after:b

swimlane two "Two"
  item b "B" duration:2w after:c

swimlane three "Three"
  item c "C" duration:3w
`);
        expect(schedule).toEqual({ a: [5, 6], b: [3, 5], c: [0, 3] });
        expect(chart).toEqual(schedule);
    });

    it('waits for a group and a parallel in a later lane', async () => {
        const { chart, schedule } = await weeksOf(`${HEADER}
swimlane s "Subject"
  item a "A" duration:1w after:g
  item b "B" duration:1w after:pp

swimlane refs "Refs"
  group g "G"
    item g1 "G1" duration:2w
    item g2 "G2" duration:2w
  parallel pp
    item t1 "T1" duration:1w
    item t2 "T2" duration:6w
`);
        expect(schedule.a).toEqual([4, 5]);
        expect(schedule.b).toEqual([10, 11]);
        expect(chart).toEqual(schedule);
    });

    it('waits for a later track of the same parallel', async () => {
        const { chart, schedule } = await weeksOf(`${HEADER}
swimlane s "Subject"
  parallel pp
    item t1 "T1" duration:1w after:t2
    item t2 "T2" duration:3w
`);
        expect(schedule).toEqual({ t1: [3, 4], t2: [0, 3] });
        expect(chart).toEqual(schedule);
    });

    it('caps a before: at the start of work in a later lane', async () => {
        const { model } = await weeksOf(`${HEADER}
swimlane s "Subject"
  item a "A" duration:4w before:p

swimlane refs "Refs"
  item x "X" duration:2w
  item p "P" duration:1w
`);
        const items: PositionedItem[] = [];
        for (const lane of model.swimlanes) collectItems(lane.children, items);
        const a = items.find((i) => i.id === 'a')!;
        expect(a.hasOverflow).toBe(true);
        expect(a.overflowAnchorId).toBe('p');
    });

    it('caps a forward before: at a group where its delayed first child starts', async () => {
        // g opens at week 0 but its first child waits for x (week 3); the
        // chart opens g's box at week 3, and so must a forward cap.
        const lanes = {
            s: 'swimlane s "Subject"\n  item a "A" duration:6w before:g',
            r: 'swimlane r "Group"\n  group g "G"\n    item g1 "G1" duration:1w after:x',
            q: 'swimlane q "Refs"\n  item x "X" duration:3w',
        };
        const capOf = async (order: Array<keyof typeof lanes>): Promise<number> => {
            const { model } = await weeksOf(
                `${HEADER}\n${order.map((k) => lanes[k]).join('\n\n')}\n`,
            );
            const items: PositionedItem[] = [];
            for (const lane of model.swimlanes) collectItems(lane.children, items);
            const a = items.find((i) => i.id === 'a')!;
            expect(a.overflowAnchorId).toBe('g');
            return Math.round((a.overflowBox!.x - model.timeline.originX) * 100) / 100;
        };
        expect(await capOf(['s', 'r', 'q'])).toBe(await capOf(['q', 'r', 's']));
    });

    // Engine C's working-day offsets are fractional: effort 1w at capacity 2
    // is 2.5 working days. A forward reference must land on the same
    // fractional x a backward one does, not on the floored day (r3.f5).
    describe('to work with a fractional duration', () => {
        const FRACTIONAL = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w

size med effort:1w
`;
        const xOf = async (
            lanes: string[],
            nonWorking: 'hide' | 'show',
        ): Promise<{ starts: Record<string, number>; overflow?: number }> => {
            // Each named item's logical start, and the overrun's left edge, in px from the origin.
            const { file, resolved } = await parseAndResolve(
                `${FRACTIONAL}\n${lanes.join('\n\n')}\n`,
            );
            const model = layoutRoadmap(file, resolved, {
                theme: 'light',
                today: TODAY,
                nonWorking,
            });
            const items: PositionedItem[] = [];
            for (const lane of model.swimlanes) collectItems(lane.children, items);
            const px = (x: number): number =>
                Math.round((x - model.timeline.originX) * 1000) / 1000;
            const starts: Record<string, number> = {};
            let overflow: number | undefined;
            for (const it of items) {
                if (it.id) starts[it.id] = px(it.box.x - ITEM_SEAM_PX);
                if (it.overflowBox) overflow = px(it.overflowBox.x);
            }
            return { starts, ...(overflow !== undefined ? { overflow } : {}) };
        };

        for (const nonWorking of ['hide', 'show'] as const) {
            it(`starts an after: at the same x in both lane orders (${nonWorking})`, async () => {
                const web = 'swimlane web "Web"\n  item ship "Ship" duration:1w after:build';
                const platform =
                    'swimlane platform "Platform"\n  item build "Build" size:med capacity:2';
                const forward = await xOf([web, platform], nonWorking);
                const backward = await xOf([platform, web], nonWorking);
                expect(forward.starts.ship).toBe(backward.starts.ship);
                expect(forward.starts.ship).toBeGreaterThan(forward.starts.build);
            });

            it(`caps a before: at the same x in both lane orders (${nonWorking})`, async () => {
                const web = 'swimlane web "Web"\n  item w "W" duration:1w before:deploy';
                const platform =
                    'swimlane platform "Platform"\n  item build "Build" size:med capacity:2\n  item deploy "Deploy" duration:1w';
                const forward = await xOf([web, platform], nonWorking);
                const backward = await xOf([platform, web], nonWorking);
                expect(forward.overflow).toBeDefined();
                expect(forward.overflow).toBe(backward.overflow);
                expect(forward.overflow).toBe(backward.starts.deploy);
            });

            it(`does not overrun a cap it ends exactly on, in either lane order (${nonWorking})`, async () => {
                // w3 and deploy's start are both 15/7 working days in: a
                // forward cap is one product, a backward one a sum of spans,
                // so they differ in the last bit and need the edge tolerance.
                const web =
                    'swimlane web "Web"\n  item w1 "W1" size:med capacity:7\n  item w2 "W2" size:med capacity:7\n  item w3 "W3" size:med capacity:7 before:deploy';
                const platform =
                    'swimlane platform "P"\n  item b1 "B1" size:med capacity:7\n  item b2 "B2" size:med capacity:7\n  item b3 "B3" size:med capacity:7\n  item deploy "D" duration:1w';
                for (const order of [
                    [web, platform],
                    [platform, web],
                ]) {
                    const { overflow } = await xOf(order, nonWorking);
                    expect(overflow).toBeUndefined();
                }
            });
        }
    });

    it('paints the overrun of a before: on the enclosing parallel', async () => {
        // A before: that closes a loop is soft (not a validation error): the
        // item cannot finish before its own parallel starts, so it overruns.
        const { model } = await weeksOf(`${HEADER}
swimlane s "Subject"
  item x "X" duration:1w
  parallel pp
    item a "A" duration:2w before:pp
    item b "B" duration:1w
`);
        const items: PositionedItem[] = [];
        for (const lane of model.swimlanes) collectItems(lane.children, items);
        const a = items.find((i) => i.id === 'a')!;
        expect(a.hasOverflow).toBe(true);
        expect(a.overflowAnchorId).toBe('pp');
    });

    it('lays out a before: on a lane whose work the item waits for, painting the overrun', async () => {
        // `x` waits for `a`, inside lane `s`, and must end before `s` starts:
        // the loop needs the `before:` to close, so it is an overrun, not an error.
        const { model } = await weeksOf(`${HEADER}
swimlane s "S"
  item a "A" duration:1w

swimlane t "T"
  item x "X" duration:1w after:a before:s
`);
        const items: PositionedItem[] = [];
        for (const lane of model.swimlanes) collectItems(lane.children, items);
        const x = items.find((i) => i.id === 'x')!;
        expect(x.hasOverflow).toBe(true);
        expect(x.overflowAnchorId).toBe('s');
    });

    it('lays out two items that name each other in before:, painting an overrun', async () => {
        const { model } = await weeksOf(`${HEADER}
swimlane s "S"
  item a "A" duration:1w before:b

swimlane t "T"
  item b "B" duration:1w before:a
`);
        const items: PositionedItem[] = [];
        for (const lane of model.swimlanes) collectItems(lane.children, items);
        expect(items.some((i) => i.hasOverflow)).toBe(true);
    });

    it('honours a forward reference in a roadmap with waves', async () => {
        const { chart, schedule } = await weeksOf(`${HEADER}
wave w1 "W1"
wave w2 "W2"

swimlane data "Data"
  item a "A" duration:2w wave:w1
  item b "B" duration:2w after:p wave:w2

swimlane partner "Partner"
  item p "P" duration:5w wave:w1
  item q "Q" duration:1w wave:w2
`);
        expect(schedule).toEqual({ a: [0, 2], b: [5, 7], p: [0, 5], q: [5, 6] });
        expect(chart).toEqual(schedule);
    });

    it('honours a forward reference inside an isolated region', async () => {
        const { file, resolved } = await parseAndResolveFiles({
            'main.nowline': `nowline v1

include "./partner.nowline" roadmap:isolate

roadmap r "R" start:2026-01-05 calendar:full scale:1w

swimlane host "Host"
  item h "H" duration:1w
`,
            'partner.nowline': `nowline v1

roadmap p "Partner"

swimlane data "Data"
  item a "A" duration:2w
  item b "B" duration:2w after:p

swimlane partner "Partner"
  item p "P" duration:6w
`,
        });
        const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
        const chart = chartWeeks(model, model.includes[0].nestedSwimlanes);
        expect(chart).toEqual({ a: [0, 2], b: [6, 8], p: [0, 6] });
    });

    it('schedules a large roadmap with a loop in one walk per barrier pass', async () => {
        // A loop the validator reports must not make the settle walk until
        // its cap: 2,000 items took seconds before `hasScheduleLoop`.
        const items = Array.from(
            { length: 2000 },
            (_, i) =>
                `  item i${i} "I${i}" duration:1d wave:${i < 1000 ? 'w1' : 'w2'}${i === 0 ? ' after:i1999' : ''}`,
        );
        const { file, resolved } = await parseAndResolve(`${HEADER}
wave w1 "W1"
wave w2 "W2"

swimlane s "S"
${items.join('\n')}
`);
        const started = performance.now();
        const schedule = scheduleOf(file, resolved);
        expect(performance.now() - started).toBeLessThan(2000);
        expect(schedule.spansByContent.get(resolved.content)).toBeUndefined();
    });

    it('ignores the forward references of a loop through lane order', async () => {
        // a1 waits for q, q waits for a2, and a2 follows a1 in lane x: the
        // validator reports the loop, and layout ignores a1's after:q.
        const { chart, schedule, raw, resolved } = await weeksOf(`${HEADER}
swimlane x "X"
  item a1 "A1" duration:1w after:q
  item a2 "A2" duration:1w

swimlane y "Y"
  item q "Q" duration:1w after:a2
`);
        expect(schedule).toEqual({ a1: [0, 1], a2: [1, 2], q: [2, 3] });
        expect(chart).toEqual(schedule);
        expect(raw.spansByContent.get(resolved.content)).toBeUndefined();
    });
});

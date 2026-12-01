// `before:` on a group or parallel (specs/dsl.md "Dependencies and
// Anchoring", specs/rendering.md "Before Constraints"): the container
// overruns when its end in time (a group's last child end, a parallel's
// latest track end) passes the earliest cap, resolved the way an item's is
// (an inline date, placed work, or work not placed yet through engine C's
// span). Layout records the overrun on the container and NL.I1003 reports it.

import { describe, expect, it } from 'vitest';
import { containerOverrun } from '../src/container-header-geometry.js';
import {
    collectLayoutInsights,
    layoutRoadmap,
    type PositionedGroup,
    type PositionedParallel,
    type PositionedRoadmap,
    type PositionedTrackChild,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));
const HEADER = 'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w calendar:full\n';

async function layoutOf(body: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(`${HEADER}\n${body}`);
    return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
}

function containers(
    children: PositionedTrackChild[],
    out: Array<PositionedGroup | PositionedParallel> = [],
): Array<PositionedGroup | PositionedParallel> {
    for (const child of children) {
        if (child.kind === 'item') continue;
        out.push(child);
        containers(child.children, out);
    }
    return out;
}

function containerById(model: PositionedRoadmap, id: string): PositionedGroup | PositionedParallel {
    const all = model.swimlanes.flatMap((lane) => containers(lane.children));
    const found = all.find((c) => c.id === id);
    if (!found) throw new Error(`no container "${id}"`);
    return found;
}

/** Weeks from the chart's origin to `x`. */
function weeksAt(model: PositionedRoadmap, x: number): number {
    const { originX, pixelsPerDay } = model.timeline;
    return Math.round(((x - originX) / pixelsPerDay / 7) * 100) / 100;
}

describe('before: on a group', () => {
    it('overruns from an inline date cap to its last child end', async () => {
        const model = await layoutOf(`swimlane s "S"
  group g "G" before:2026-02-02
    item a "A" duration:2w
    item b "B" duration:4w
`);
        const g = containerById(model, 'g');
        expect(g.overrun).toBeDefined();
        expect(g.overrun!.anchorId).toBe('2026-02-02');
        expect(weeksAt(model, g.overrun!.x)).toBe(4);
        expect(g.overrun!.caption?.text).toBe('past 2026-02-02');
    });

    it('meets a cap its last child end reaches exactly', async () => {
        const model = await layoutOf(`swimlane s "S"
  group g "G" before:2026-02-02
    item a "A" duration:2w
    item b "B" duration:2w
`);
        expect(containerById(model, 'g').overrun).toBeUndefined();
    });

    it('caps on work in a later lane at its scheduled start, whatever the lane order', async () => {
        const lanes = {
            s: 'swimlane s "S"\n  group g "G" before:p\n    item a "A" duration:6w',
            q: 'swimlane q "Q"\n  item x "X" duration:2w\n  item p "P" duration:1w',
        };
        const capWeeks = async (order: Array<keyof typeof lanes>): Promise<number> => {
            const model = await layoutOf(`${order.map((k) => lanes[k]).join('\n\n')}\n`);
            const g = containerById(model, 'g');
            expect(g.overrun?.anchorId).toBe('p');
            return weeksAt(model, g.overrun!.x);
        };
        expect(await capWeeks(['s', 'q'])).toBe(2);
        expect(await capWeeks(['q', 's'])).toBe(2);
    });

    it('takes the earliest of several caps', async () => {
        const model = await layoutOf(`anchor late date:2026-03-02
anchor early date:2026-01-26

swimlane s "S"
  group g "G" before:[late, early]
    item a "A" duration:6w
`);
        const g = containerById(model, 'g');
        expect(g.overrun?.anchorId).toBe('early');
        expect(weeksAt(model, g.overrun!.x)).toBe(3);
    });

    it('starts the red at its own start when the cap falls before it', async () => {
        const model = await layoutOf(`swimlane s "S"
  item first "First" duration:4w
  group g "G" before:2026-01-19
    item a "A" duration:2w
`);
        const g = containerById(model, 'g');
        expect(g.overrun?.x).toBe(g.box.x);
    });

    it('drops the caption when it would reach the title', async () => {
        const model = await layoutOf(`swimlane s "S"
  group g "A title long enough to fill the header row" before:2026-01-12
    item a "A" duration:3w
`);
        const g = containerById(model, 'g');
        expect(g.overrun).toBeDefined();
        expect(g.overrun!.caption).toBeUndefined();
    });

    it('puts the caption left of the before: date glyph', async () => {
        const model = await layoutOf(`swimlane s "S"
  group g "G" before:2026-02-02
    item a "A" duration:8w
`);
        const g = containerById(model, 'g');
        const glyph = g.inlineDatePins?.find((p) => p.side === 'before');
        expect(glyph).toBeDefined();
        expect(g.overrun!.caption!.rightX).toBeLessThan(glyph!.glyphTopLeft.x);
    });
});

describe('containerOverrun caption fit', () => {
    // A one-letter title ends at 5.8 px (0.58 em of 10 px), so the caption must
    // start past 9.8 px. 'past 2026-02-02' is 78.3 px at the regular estimate
    // and about 90 px bold; with no glyph or footnotes its right end sits 6 px
    // short of the box's end.
    const at = (width: number) =>
        containerOverrun({
            box: { x: 0, y: 0, width, height: 60 },
            headerHeight: 18,
            endX: width,
            hasChildren: true,
            cap: { x: 10, ref: '2026-02-02' },
            title: 'T',
            hasAfterGlyph: false,
            hasBeforeGlyph: false,
            footnoteNumbers: [],
        });

    it('drops a bold caption that only the regular-weight estimate would fit', () => {
        // rightX 94: 94 - 78.3 clears 9.8, 94 - 90 does not.
        expect(at(100)?.caption).toBeUndefined();
    });

    it('keeps the caption when the bold width fits', () => {
        expect(at(120)?.caption).toEqual({ text: 'past 2026-02-02', rightX: 114, baselineY: 10 });
    });
});

describe('before: on a parallel', () => {
    it('overruns when its latest track ends past the cap', async () => {
        const model = await layoutOf(`anchor freeze date:2026-03-02

swimlane s "S"
  parallel p "P" before:freeze
    item us "US" duration:4w
    item eu "EU" duration:10w
`);
        const p = containerById(model, 'p');
        expect(p.overrun?.anchorId).toBe('freeze');
        expect(weeksAt(model, p.overrun!.x)).toBe(8);
    });

    it('meets the cap when every track ends before it', async () => {
        const model = await layoutOf(`anchor freeze date:2026-03-02

swimlane s "S"
  parallel p "P" before:freeze
    item us "US" duration:4w
    item eu "EU" duration:6w
`);
        expect(containerById(model, 'p').overrun).toBeUndefined();
    });
});

describe('a zero-width container', () => {
    it('still overruns when it has children', async () => {
        const model = await layoutOf(`swimlane s "S"
  item a "A" duration:4w
  group g "G" before:2026-01-12
    item m "M" duration:0d
`);
        const g = containerById(model, 'g');
        expect(g.box.width).toBe(0);
        expect(g.overrun?.anchorId).toBe('2026-01-12');
    });
});

describe('an empty container', () => {
    it('has no work to overrun, even placed after its cap', async () => {
        const model = await layoutOf(`swimlane s "S"
  item a "A" duration:4w
  parallel p "P" before:2026-01-12
`);
        expect(containerById(model, 'p').overrun).toBeUndefined();
    });
});

describe('NL.I1003 on a container', () => {
    it('names the group or parallel and the cap it passes', async () => {
        const model = await layoutOf(`anchor freeze date:2026-02-02

swimlane s "S"
  group g "G" before:freeze
    item a "A" duration:6w
  parallel p "P" before:2026-02-02
    item b "B" duration:1w
`);
        const messages = collectLayoutInsights(model, { locale: 'en-US' })
            .filter((i) => i.code === 'NL.I1003')
            .map((i) => i.message);
        expect(messages).toEqual([
            'Group "g" extends past its "before:" anchor "freeze".',
            'Parallel "p" extends past its "before:" anchor "2026-02-02".',
        ]);
    });

    it('names an id-less container by its title on one line', async () => {
        const model = await layoutOf(`swimlane s "S"
  group "Phase\\none" before:2026-01-12
    item a "A" duration:3w
`);
        const insight = collectLayoutInsights(model, { locale: 'en-US' }).find(
            (i) => i.code === 'NL.I1003',
        );
        expect(insight?.message).toBe(
            'Group "Phase one" extends past its "before:" anchor "2026-01-12".',
        );
        expect(insight?.entityId).toBe('Phase one');
    });
});

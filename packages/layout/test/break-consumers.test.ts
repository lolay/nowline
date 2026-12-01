// specs/break.md §4.3, §6 (m3.s3): every consumer of `PositionedItem.box`
// either reads the hull, or must read a stretch. The verdict for each is
// recorded in the spec's decision 38; this file pins the ones that read a
// stretch: wave crossing marks, the `before:` overflow tail and the
// milestone slack line's way out.

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
} from '../src/index.js';
import { FULL_HEADER } from './break-roadmaps.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 1, 2));

async function laidOut(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
}

function itemsOf(model: PositionedRoadmap): Map<string, PositionedItem> {
    const out = new Map<string, PositionedItem>();
    const walk = (children: PositionedTrackChild[]): void => {
        for (const child of children) {
            if (child.kind === 'item') {
                if (child.id) out.set(child.id, child);
            } else walk(child.children);
        }
    };
    for (const lane of model.swimlanes) walk(lane.children);
    return out;
}

// Boundaries: Jan 26 (W1 ends), Feb 16 (W2 ends), Mar 9 (W3 ends). `bg` is
// background work with stretches Jan 5-19 and Feb 2-Mar 16, so Jan 26 falls
// in its gap and the other two inside its second stretch.
const WAVES = `${FULL_HEADER}
wave w1 "W1"
wave w2 "W2"
wave w3 "W3"

swimlane a "A"
  item a1 duration:3w wave:w1
  item a2 duration:3w wave:w2
  item a3 duration:3w wave:w3
swimlane b "B"
  item bg duration:8w
    break after:2w duration:2w
`;

describe('wave crossing marks (data-layer wave-cross)', () => {
    it('are drawn on the stretch they cross and never across a gap', async () => {
        const model = await laidOut(WAVES);
        const bg = itemsOf(model).get('bg')!;
        expect(bg.stretches).toHaveLength(2);
        const [first, second] = bg.stretches!;
        const gapLeft = first.x + first.width;
        const gapRight = second.x;
        const xs = (model.waveCrossings ?? []).map((c) => c.x);
        expect(xs).toHaveLength(2);
        for (const x of xs) {
            expect(x).toBeGreaterThan(second.x);
            expect(x).toBeLessThan(second.x + second.width);
            expect(x < gapLeft || x > gapRight).toBe(true);
        }
    });

    it('still marks every stretch a boundary crosses', async () => {
        // Stretches Jan 5-Feb 2 and Feb 16-Mar 16: the boundary at Jan 26 lies
        // inside the first, the one at Mar 9 inside the second, and the one
        // on Feb 16 is the second stretch's own edge, so it gets no mark.
        const source = WAVES.replace('after:2w duration:2w', 'after:4w duration:2w');
        const model = await laidOut(source);
        const bg = itemsOf(model).get('bg')!;
        const [first, second] = bg.stretches!;
        const inside = (x: number, bar: { x: number; width: number }) =>
            x > bar.x && x < bar.x + bar.width;
        const xs = (model.waveCrossings ?? []).map((c) => c.x);
        expect(xs.filter((x) => inside(x, first))).toHaveLength(1);
        expect(xs.filter((x) => inside(x, second))).toHaveLength(1);
        expect(xs).toHaveLength(2);
    });
});

describe('the before: overflow tail belongs to the last stretch', () => {
    // `x` ends Feb 23 (stretches Jan 5-12 and Jan 26-Feb 23) against a cap on
    // Jan 19: the cap falls in the gap, so the tail starts where the last
    // stretch does, never across the gap.
    const source = `${FULL_HEADER}
anchor cap date:2026-01-19

swimlane a "A"
  item x duration:5w before:cap
    break after:1w duration:2w
`;

    it('starts at the last stretch when the cap falls in a gap', async () => {
        const x = itemsOf(await laidOut(source)).get('x')!;
        expect(x.hasOverflow).toBe(true);
        const [, last] = x.stretches!;
        expect(x.overflowBox!.x).toBeCloseTo(last.x, 6);
        expect(x.overflowBox!.x + x.overflowBox!.width).toBeCloseTo(x.dateSpan.endX, 6);
    });

    it('starts at the cap when it falls inside the last stretch', async () => {
        const inside = source.replace('2026-01-19', '2026-02-09');
        const model = await laidOut(inside);
        const x = itemsOf(model).get('x')!;
        const cap = model.anchors.find((a) => a.id === 'cap')!.center.x;
        expect(x.overflowBox!.x).toBeCloseTo(cap, 6);
        expect(x.overflowBox!.x).toBeGreaterThan(x.stretches![1].x);
    });
});

describe('milestone slack line', () => {
    // `warehouse` has a gap and its caption spills into it (`gap`); the
    // milestone's slack arrow leaves the last stretch at its end date, on the
    // row's midline, since no caption sits right of the last stretch to run
    // under. The same item with no room in the gap (`last`) keeps the
    // progress strip, as a plain spilled bar does.
    const source = (pause: string) => `${FULL_HEADER}
swimlane a "A"
  item warehouse "Warehouse migration" duration:5w
    break after:2w duration:${pause}
swimlane b "B"
  item other duration:24w
milestone m "M" after:[warehouse, other]
`;

    it('leaves the last stretch on the row midline when the caption is in the gap', async () => {
        const model = await laidOut(source('6w'));
        const x = itemsOf(model).get('warehouse')!;
        expect(x.captionPlacement).toBe('gap');
        const m = model.milestones.find((s) => s.id === 'm')!;
        expect(m.slackArrows).toHaveLength(1);
        const arrow = m.slackArrows![0];
        expect(arrow.x).toBeCloseTo(x.dateSpan.endX, 6);
        expect(arrow.y).toBeCloseTo(x.box.y + x.box.height / 2, 6);
    });

    it('leaves under the caption when it spilled right of the last stretch', async () => {
        const model = await laidOut(source('1w'));
        const x = itemsOf(model).get('warehouse')!;
        expect(x.captionPlacement).toBe('last');
        const arrow = model.milestones.find((s) => s.id === 'm')!.slackArrows![0];
        expect(arrow.x).toBeCloseTo(x.dateSpan.endX, 6);
        expect(arrow.y).toBeGreaterThan(x.box.y + x.box.height / 2);
    });
});

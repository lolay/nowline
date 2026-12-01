// specs/break.md §6, §7 and decision 37: a stretch under the 1 px floor never
// covers paused time. A floored stretch grows only at the item's outer end, or
// by at most half of each adjacent gap when it has a gap on both sides, and a
// pause left under 1 px merges its two stretches into one bar.

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
} from '../src/index.js';
import { MIN_DRAWN_GAP_PX, planStretches } from '../src/nodes/item-node.js';
import { MIN_ITEM_WIDTH } from '../src/themes/shared.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 1, 2));

type Bar = { x: number; width: number; work: number };

/** No two bars overlap or run out of order. */
function expectOrdered(bars: readonly Bar[]): void {
    for (let k = 1; k < bars.length; k += 1) {
        expect(bars[k].x).toBeGreaterThanOrEqual(bars[k - 1].x + bars[k - 1].width);
    }
}

describe('planStretches', () => {
    // Hull from x=100 to x=300, stretches in px.
    const BOX_X = 100;
    const BOX_W = 200;

    it('(a) grows the first and last stretch only at the outer end', () => {
        const { boxes, gaps } = planStretches(
            [
                { start: 100, end: 100.2, work: 1 },
                { start: 299.8, end: 300, work: 1 },
            ],
            BOX_X,
            BOX_W,
        );
        expect(boxes).toHaveLength(2);
        expect(gaps).toEqual([0]);
        // The gap-facing sides sit exactly on the stop and resume dates.
        expect(boxes[0].x + boxes[0].width).toBeCloseTo(100.2, 9);
        expect(boxes[1].x).toBeCloseTo(299.8, 9);
        for (const b of boxes) expect(b.width).toBeGreaterThanOrEqual(MIN_ITEM_WIDTH);
        expectOrdered(boxes);
    });

    it('(a) keeps the last stretch from moving its left edge before the resume date', () => {
        const { boxes } = planStretches(
            [
                { start: 100, end: 150, work: 5 },
                { start: 250, end: 250.3, work: 1 },
            ],
            BOX_X,
            // The hull ends at 250.3, so the old floor moved x to 249.3.
            150.3,
        );
        expect(boxes[1].x).toBe(250);
        expect(boxes[1].width).toBeGreaterThanOrEqual(MIN_ITEM_WIDTH);
    });

    it('(b) keeps a middle stretch centred and inside half of each gap', () => {
        const { boxes } = planStretches(
            [
                { start: 100, end: 120, work: 3 },
                { start: 200, end: 200.2, work: 1 },
                { start: 280, end: 300, work: 3 },
            ],
            BOX_X,
            BOX_W,
        );
        expect(boxes).toHaveLength(3);
        expect(boxes[1].width).toBeCloseTo(1, 9);
        expect(boxes[1].x + boxes[1].width / 2).toBeCloseTo(200.1, 9);
        expectOrdered(boxes);
    });

    it('(b) caps the growth at half of a narrow gap, never touching a neighbour', () => {
        // Gaps of 1.2 px: half is 0.6, so the 0.2 px middle stretch can reach 0.2 + 1.0 = 1.0 only
        // by taking 0.4 per side, within the cap; a 0.01 px gap per side is capped at 0.005.
        const { boxes } = planStretches(
            [
                { start: 100, end: 190, work: 3 },
                { start: 191.2, end: 191.4, work: 1 },
                { start: 192.6, end: 300, work: 3 },
            ],
            BOX_X,
            BOX_W,
        );
        expectOrdered(boxes);
        const tight = planStretches(
            [
                { start: 100, end: 190, work: 3 },
                { start: 191.2, end: 191.3, work: 1 },
                { start: 191.4, end: 300, work: 3 },
            ],
            BOX_X,
            BOX_W,
        );
        // The 0.1 px pauses on both sides are too narrow to draw: one bar.
        expect(tight.boxes).toHaveLength(1);
        expect(tight.boxes[0].x).toBe(100);
        expect(tight.boxes[0].x + tight.boxes[0].width).toBe(300);
        expect(tight.boxes[0].work).toBe(7);
        expect(tight.gaps).toEqual([]);
    });

    it('(c) paints two stretches as one bar when the pause is under 1 px', () => {
        const { boxes, gaps } = planStretches(
            [
                { start: 100, end: 150, work: 4 },
                { start: 150.5, end: 220, work: 5 },
                { start: 260, end: 300, work: 2 },
            ],
            BOX_X,
            BOX_W,
        );
        expect(boxes).toHaveLength(2);
        // The 0.5 px pause merged; the 40 px pause stays, and is gap index 1.
        expect(gaps).toEqual([1]);
        expect(boxes[0]).toEqual({ x: 100, width: 120, work: 9 });
        expect(boxes[1]).toEqual({ x: 260, width: 40, work: 2 });
        expect(MIN_DRAWN_GAP_PX).toBe(1);
    });

    it('is unchanged for stretches over the floor with a drawn gap', () => {
        const { boxes, gaps } = planStretches(
            [
                { start: 100, end: 150, work: 4 },
                { start: 200, end: 300, work: 5 },
            ],
            BOX_X,
            BOX_W,
        );
        expect(boxes).toEqual([
            { x: 100, width: 50, work: 4 },
            { x: 200, width: 100, work: 5 },
        ]);
        expect(gaps).toEqual([0]);
    });
});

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

// A multi-year roadmap at year scale, so a day is a fraction of a pixel.
const HEADER = `nowline v1

roadmap r "R" start:2026-01-05 scale:1y calendar:full
`;

describe('sub-pixel stretches in a laid-out roadmap', () => {
    it('keeps a sliver next to a wide pause on its stop and resume dates', async () => {
        const model = await laidOut(`${HEADER}
swimlane a "A"
  item x "X" duration:2d
    break after:1d duration:700d
`);
        const x = itemsOf(model).get('x')!;
        expect(x.stretches).toHaveLength(2);
        const bars = x.stretches!;
        expectOrdered(bars);
        for (const b of bars) expect(b.width).toBeGreaterThanOrEqual(MIN_ITEM_WIDTH);
        // The pause is the gap between the bars, nothing is painted over it.
        const { pixelsPerDay } = model.timeline;
        const stop = bars[0].x + bars[0].width;
        expect(bars[1].x - stop).toBeCloseTo(700 * pixelsPerDay, 3);
        expect(x.pauseTooltips).toHaveLength(1);
    });

    it('keeps a middle sliver centred and inside its gaps', async () => {
        const model = await laidOut(`${HEADER}
swimlane a "A"
  item x "X" duration:3d
    break after:1d duration:700d
    break after:1d duration:700d
`);
        const x = itemsOf(model).get('x')!;
        expect(x.stretches).toHaveLength(3);
        const bars = x.stretches!;
        expectOrdered(bars);
        for (const b of bars) expect(b.width).toBeGreaterThanOrEqual(MIN_ITEM_WIDTH);
    });

    it('paints a pause under 1 px as one bar, with no connector and no tooltip line', async () => {
        const model = await laidOut(`${HEADER}
swimlane a "A"
  item x "X" duration:3d
    break after:1d duration:1d
    break after:1d duration:900d
`);
        const x = itemsOf(model).get('x')!;
        // The 1d pause (a fraction of a pixel) merged its stretches; the long one stays.
        expect(x.stretches).toHaveLength(2);
        expectOrdered(x.stretches!);
        expect(x.pauseTooltips).toHaveLength(1);
        expect(x.pauseTooltips![0]).toContain('Paused');
    });

    it('paints a plain bar when every pause is under 1 px', async () => {
        const model = await laidOut(`${HEADER}
swimlane a "A"
  item x "X" duration:3d
    break after:1d duration:1d
    break after:1d duration:1d
`);
        const x = itemsOf(model).get('x')!;
        expect(x.stretches).toBeUndefined();
        expect(x.pauseTooltips).toBeUndefined();
        expect(x.box.width).toBeGreaterThanOrEqual(MIN_ITEM_WIDTH);
    });
});

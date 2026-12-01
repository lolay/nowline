// A swimlane's own `after:` delays its first child, as a group's does, and
// only ever delays (specs/dsl.md "Dependencies and Anchoring"). The pixel
// layout and engine C agree on every date.

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));

const HEADER = `nowline v1

roadmap r "Probe" start:2026-01-05 scale:1w calendar:full length:12w

milestone beta "Beta" date:2026-01-19
`;

async function laidOut(body: string) {
    const { file, resolved } = await parseAndResolve(HEADER + body);
    const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    const schedule = scheduleRoadmap(file, resolved, { today: TODAY });
    return { model, schedule };
}

function dayAt(model: PositionedRoadmap, x: number): number {
    const { originX, pixelsPerDay } = model.timeline;
    return Math.round(((x - originX) / pixelsPerDay) * 100) / 100;
}

function dayOf(date: Date | undefined): number {
    if (!date) throw new Error('no date');
    return (date.getTime() - TODAY.getTime()) / 86_400_000;
}

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const walk = (children: PositionedTrackChild[]): PositionedItem | undefined => {
        for (const child of children) {
            if (child.kind === 'item') {
                if (child.id === id) return child;
            } else {
                const found = walk(child.children);
                if (found) return found;
            }
        }
        return undefined;
    };
    for (const lane of model.swimlanes) {
        const found = walk(lane.children);
        if (found) return found;
    }
    throw new Error(`no item ${id}`);
}

/** Both engines' start day for `id`. */
function starts(laid: Awaited<ReturnType<typeof laidOut>>, id: string): [number, number] {
    return [
        dayAt(laid.model, item(laid.model, id).dateSpan.startX),
        dayOf(laid.schedule.items.get(id)?.start),
    ];
}

describe('swimlane after:', () => {
    it("delays the lane's first child and chains the rest", async () => {
        const laid = await laidOut(`
swimlane docs "Docs" after:beta
  item d "D" duration:1w
  item e "E" duration:1w
`);
        expect(starts(laid, 'd')).toEqual([14, 14]);
        expect(starts(laid, 'e')).toEqual([21, 21]);
    });

    it("only delays: a child's own later after: still wins", async () => {
        const laid = await laidOut(`
swimlane core "Core"
  item a "A" duration:4w

swimlane docs "Docs" after:beta
  item d "D" duration:1w after:a
`);
        expect(starts(laid, 'd')).toEqual([28, 28]);
    });

    it('waits for work in a later lane (a forward reference)', async () => {
        const laid = await laidOut(`
swimlane docs "Docs" after:late
  item d "D" duration:1w

swimlane core "Core"
  item a "A" duration:1w
  item late "Late" duration:2w
`);
        expect(starts(laid, 'd')).toEqual([21, 21]);
    });

    it('takes the latest of a list', async () => {
        const laid = await laidOut(`
swimlane core "Core"
  item a "A" duration:5w

swimlane docs "Docs" after:[beta, a]
  item d "D" duration:1w
`);
        expect(starts(laid, 'd')).toEqual([35, 35]);
    });
});

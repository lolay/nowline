// Every item bar on a visual row is as tall as the tallest one, across
// container nesting, and grows downward only (specs/rendering.md § Row bar
// heights, `row-equalize.ts`).

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedGroup,
    type PositionedItem,
    type PositionedParallel,
    type PositionedTrackChild,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const WRAPPED = 'Capture Flywheel TBD 1, TBD 2';

async function lane(body: string) {
    const src = `nowline v1

roadmap r "R" start:2026-04-06 scale:2w calendar:business

swimlane s "S"
${body}
`;
    const { file, resolved } = await parseAndResolve(src);
    return layoutRoadmap(file, resolved, { theme: 'light' }).swimlanes[0];
}

function bars(children: readonly PositionedTrackChild[]): PositionedItem[] {
    return children.flatMap((c) => (c.kind === 'item' ? [c] : bars(c.children)));
}

function bar(children: readonly PositionedTrackChild[], title: string): PositionedItem {
    const found = bars(children).find((b) => b.title === title);
    if (!found) throw new Error(`no bar titled ${title}`);
    return found;
}

describe('row bar heights', () => {
    it('a short bar grows to its wrapped row-mate, keeping its top', async () => {
        const { children } = await lane(`  item "${WRAPPED}" duration:3w
  item "Billing" duration:1w`);
        const tall = bar(children, WRAPPED);
        const short = bar(children, 'Billing');
        expect(tall.box.height).toBe(72);
        expect(short.box.height).toBe(72);
        expect(short.box.y).toBe(tall.box.y);
        // Its caption still spills: only the bar grew.
        expect(short.textSpills).toBe(true);
    });

    it('leaves a lane no taller than before: the row already held the tallest bar', async () => {
        const one = await lane(`  item "${WRAPPED}" duration:3w`);
        const two = await lane(`  item "${WRAPPED}" duration:3w
  item "Billing" duration:1w`);
        expect(two.box.height).toBe(one.box.height);
    });

    it('a bar alone on its row keeps its own height', async () => {
        const { children } = await lane(`  item "Billing" duration:1w
  item "Checkout" duration:1w`);
        expect(bar(children, 'Billing').box.height).toBe(56);
        expect(bar(children, 'Checkout').box.height).toBe(56);
    });

    it('an item after a group grows to the group first-row bar', async () => {
        const { children } = await lane(`  group g "Onboarding"
    item "${WRAPPED}" duration:3w
  item "Billing" duration:1w`);
        const tall = bar(children, WRAPPED);
        const short = bar(children, 'Billing');
        expect(short.box.y).toBe(tall.box.y);
        expect(short.box.height).toBe(tall.box.height);
        expect(tall.box.height).toBe(72);
    });

    it('a taller item after a parallel grows the parallel first row and pushes its next track down', async () => {
        const before = await lane(`  parallel
    group ios "iOS"
      item "SDK" duration:2w
    group android "Android"
      item "Kit" duration:2w`);
        const { children } = await lane(`  parallel
    group ios "iOS"
      item "SDK" duration:2w
    group android "Android"
      item "Kit" duration:2w
  item "Technology Selection" duration:2w`);
        const tech = bar(children, 'Technology Selection');
        const sdk = bar(children, 'SDK');
        const kit = bar(children, 'Kit');
        expect(tech.box.height).toBe(72);
        expect(sdk.box.y).toBe(tech.box.y);
        expect(sdk.box.height).toBe(72);
        // Only the first row is on the item's row; the stacked track is not.
        expect(kit.box.height).toBe(56);
        expect(kit.box.y - bar(before.children, 'Kit').box.y).toBe(16);
        // The iOS group body grew to hold the taller bar.
        const parallel = children[0] as PositionedParallel;
        const ios = parallel.children[0] as PositionedGroup;
        expect(ios.box.y + ios.box.height).toBeGreaterThanOrEqual(sdk.box.y + sdk.box.height);
    });

    it('a parallel whose first track is an item grows that bar to a taller item beside it', async () => {
        const { children } = await lane(`  parallel
    item "SDK" duration:2w
    item "Kit" duration:2w
  item "Technology Selection" duration:2w`);
        const tech = bar(children, 'Technology Selection');
        const sdk = bar(children, 'SDK');
        expect(sdk.box.y).toBe(tech.box.y);
        expect(sdk.box.height).toBe(72);
        expect(bar(children, 'Kit').box.height).toBe(56);
    });

    it('carries the floor through a group nested in a group', async () => {
        const { children } = await lane(`  group outer "Outer"
    group inner "Inner"
      item "SDK" duration:2w
  item "Technology Selection" duration:2w`);
        const tech = bar(children, 'Technology Selection');
        const sdk = bar(children, 'SDK');
        expect(sdk.box.y).toBe(tech.box.y);
        expect(sdk.box.height).toBe(72);
        const outer = children[0] as PositionedGroup;
        expect(outer.box.y + outer.box.height).toBeGreaterThanOrEqual(sdk.box.y + sdk.box.height);
    });

    it('records the stretched box in the placed-item model, so arrows read the new bottom', async () => {
        const src = `nowline v1

roadmap r "R" start:2026-04-06 scale:2w calendar:business

swimlane top "Top"
  item "${WRAPPED}" duration:3w
  item billing "Billing" duration:1w

swimlane bottom "Bottom"
  item next "Next" duration:2w after:billing
`;
        const { file, resolved } = await parseAndResolve(src);
        const model = layoutRoadmap(file, resolved, { theme: 'light' });
        const billing = bar(model.swimlanes[0].children, 'Billing');
        expect(billing.box.height).toBe(72);
        const edge = model.edges.find((e) => e.fromId === 'billing' && e.toId === 'next');
        expect(edge).toBeDefined();
        expect(edge?.waypoints[0].y).toBeCloseTo(billing.box.y + billing.box.height, 6);
    });
});

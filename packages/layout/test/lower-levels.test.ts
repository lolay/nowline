// A child that does not fit beside the one before it drops to the first
// level below that fits: a lower track of a block already on the row,
// where its painted footprint is clear, before a fresh row opens
// (specs/true-width-layout.md §3.2).

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedGroup,
    type PositionedItem,
    type PositionedParallel,
    type PositionedTrackChild,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

async function lane(body: string) {
    const src = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
${body}
`;
    const { file, resolved } = await parseAndResolve(src);
    return layoutRoadmap(file, resolved, { theme: 'light' }).swimlanes[0].children;
}

function bars(child: PositionedTrackChild): PositionedItem[] {
    if (child.kind === 'item') return [child];
    return child.children.flatMap(bars);
}

function bottom(child: PositionedTrackChild): number {
    return child.box.y + child.box.height;
}

// A two-track parallel whose tracks wrap to two lines (an 80 px pitch), then
// an item whose caption spills past its bar.
const tallRow = `  parallel p "P"
    item a "Alpha\\nwrapped" duration:2w
    item b "Bravo\\nwrapped" duration:2w
  item c "Charlie spills its caption" duration:1w`;

describe('a child drops to a lower level of the row', () => {
    it('a titled group after a spilling item sits level with the lower track', async () => {
        const children = await lane(`${tallRow}
  group g "Golf"
    item g1 "G1" duration:2w
    item g2 "G2" duration:2w`);
        const [p, c, g] = children as [PositionedParallel, PositionedItem, PositionedGroup];
        const lowerTrack = p.children[1] as PositionedItem;
        expect(g.box.x).toBeLessThan(c.decorationsRightX);
        for (const bar of bars(g)) expect(bar.box.y).toBe(lowerTrack.box.y);
        expect(g.box.y).toBeGreaterThan(c.box.y);
    });

    it('an item after a spilling item sits level with the lower track', async () => {
        const children = await lane(`${tallRow}
  item d "D" duration:2w`);
        const [p, , d] = children as [PositionedParallel, PositionedItem, PositionedItem];
        expect(d.box.y).toBe((p.children[1] as PositionedItem).box.y);
    });

    it('bars on the lower level grow to the track already there', async () => {
        const children = await lane(`${tallRow}
  item d "D" duration:2w`);
        const [p, , d] = children as [PositionedParallel, PositionedItem, PositionedItem];
        expect(d.box.height).toBe((p.children[1] as PositionedItem).box.height);
    });

    it('the next child stays on that level and never moves back up', async () => {
        const children = await lane(`${tallRow}
  item d "D" duration:2w
  item e "E" duration:2w`);
        const [, , d, e] = children as PositionedItem[];
        expect(e.box.y).toBe(d.box.y);
    });

    it('opens a fresh row when the lower track paints under it', async () => {
        const children = await lane(`  parallel p "P"
    item a "Alpha\\nwrapped" duration:2w
    item b "Bravo spills a long caption\\nwrapped" duration:1w
  item c "Charlie spills its caption" duration:1w
  item d "D" duration:2w`);
        const [p, , d] = children as [PositionedParallel, PositionedItem, PositionedItem];
        expect(d.box.y).toBeGreaterThanOrEqual(bottom(p));
    });

    it('opens a fresh row when its header would meet the caption above', async () => {
        // One-line tracks pitch 64 px: a header band below the spilled
        // caption's meta line has no room left.
        const children = await lane(`  parallel p "P"
    item a "A" duration:2w
    item b "B" duration:2w
  item c "Charlie spills its caption" duration:1w
  group g "Golf"
    item g1 "G1" duration:2w`);
        const [p, , g] = children as [PositionedParallel, PositionedItem, PositionedGroup];
        expect(g.box.y).toBeGreaterThanOrEqual(bottom(p));
    });

    it('a group body places a child on its lower level and grows to hold it', async () => {
        const children = await lane(`  group outer
${tallRow.replace(/^/gm, '  ')}
    item d "D" duration:2w`);
        const outer = children[0] as PositionedGroup;
        const [p, , d] = outer.children as [PositionedParallel, PositionedItem, PositionedItem];
        expect(d.box.y).toBe((p.children[1] as PositionedItem).box.y);
        expect(bottom(outer)).toBeGreaterThanOrEqual(bottom(d));
    });
});

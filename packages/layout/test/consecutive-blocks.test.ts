// A group or parallel joins the row before it when it fits there
// (specs/true-width-layout.md §3.2): it starts past the row's right edge,
// caption spill and header text, and its first bar lands level with the
// row's bars. Otherwise it opens a fresh row below.

import { describe, expect, it } from 'vitest';
import {
    CONTAINER_BRACKET_SEAM_PX,
    containerBracketEndsX,
    layoutRoadmap,
    type PositionedGroup,
    type PositionedItem,
    type PositionedParallel,
    type PositionedTrackChild,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

async function lane(body: string, preamble = '') {
    const src = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full
${preamble}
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

describe('consecutive blocks share a row', () => {
    it('three back-to-back titled groups sit on one row, their bars level', async () => {
        const children = await lane(`  group a "Research, Specs, Setup"
    item a1 "A1" duration:4w
    item a2 "A2" duration:4w
  group b "v1 (MVP)"
    item b1 "B1" duration:4w
    item b2 "B2" duration:4w
  group c "v2"
    item c1 "C1" duration:4w`);
        const [a, b, c] = children as PositionedGroup[];
        expect(b.box.y).toBe(a.box.y);
        expect(c.box.y).toBe(a.box.y);
        expect(b.box.x).toBeGreaterThanOrEqual(a.box.x + a.box.width);
        const tops = new Set(children.flatMap(bars).map((bar) => bar.box.y));
        expect(tops.size).toBe(1);
    });

    it('a titled parallel after a titled group joins its row', async () => {
        const children = await lane(`  group g "Handoff"
    item a "A" duration:3w
  parallel p "Tracks"
    item b "B" duration:2w
    item c "C" duration:2w`);
        const g = children[0] as PositionedGroup;
        const p = children[1] as PositionedParallel;
        expect(p.box.y).toBe(g.box.y);
    });

    it('a gap between the groups still shares the row', async () => {
        const children = await lane(`  group a "First"
    item a1 "A1" duration:2w
  group b "Second" after:2026-03-02
    item b1 "B1" duration:2w`);
        expect(children[1].box.y).toBe(children[0].box.y);
    });

    it('bars on the shared row grow to the tallest one', async () => {
        const children = await lane(`  group a "First"
    item a1 "A1\\nwith\\nthree lines" duration:3w
  group b "Second"
    item b1 "B1" duration:3w`);
        const [a1, b1] = children.flatMap(bars);
        expect(b1.box.height).toBe(a1.box.height);
    });
});

describe('a block that does not fit drops a row', () => {
    it('a group whose right-aligned overrun caption sits where the next title would start', async () => {
        const children = await lane(`  group a "Calibrate" before:2026-02-02
    item a1 "Bench tests" duration:6w
  group b "Deploy"
    item b1 "Pilot" duration:4w`);
        const a = children[0] as PositionedGroup;
        expect(a.overrun?.caption).toBeDefined();
        expect(children[1].box.y).toBeGreaterThan(a.box.y);
    });

    it('a caption spilled past the previous group', async () => {
        const children = await lane(`  group a "A"
    item a1 "A caption much wider than its one week bar" duration:1w
  group b "B"
    item b1 "B1" duration:4w`);
        expect(children[1].box.y).toBeGreaterThan(children[0].box.y);
    });

    it('a slack arrow running through the row from the previous group', async () => {
        // `a1` is a non-binding predecessor of `m`, so its slack arrow runs
        // right on its row to the milestone, across where group b would join.
        const children = await lane(`  group a "A"
    item a1 "A1" duration:5w
  group b "B"
    item b1 "B1" duration:5w
swimlane t "T"
  item long "Long" duration:20w
milestone m "M" after:[a1, long]`);
        expect(children[1].box.y).toBeGreaterThan(children[0].box.y);
    });

    it('a titled group after an item whose title spills past its bar', async () => {
        const children = await lane(`  item k "Kickoff" duration:2w
  group g "Support"
    item rb "Runbook" duration:4w`);
        expect(children[1].box.y).toBeGreaterThan(children[0].box.y);
    });

    it('a wave-only group after an item draws no header, so its bars sit level and it joins', async () => {
        const children = await lane(
            `  item k "Vendor eval" duration:4w wave:w1
  group wave:w2
    item i "Integrate" duration:2w`,
            '\nwave w1 "W1"\nwave w2 "W2"\n',
        );
        const integrate = children.flatMap(bars).find((b) => b.id === 'i');
        expect(integrate?.box.y).toBe(children[0].box.y);
    });
});

describe('bare items lower to meet a titled block', () => {
    it('a titled group after an item joins its row; the item drops to the group bars', async () => {
        const [k, g] = await lane(`  item k "Kickoff" duration:4w
  group g "Support"
    item rb "Runbook" duration:4w`);
        expect(g.box.y).toBeLessThan(k.box.y);
        expect(bars(g)[0].box.y).toBe(k.box.y);
    });

    it('every item already on the row drops, and one after the group sits level too', async () => {
        const [a, b, g, c] = await lane(`  item a "Alpha" duration:4w
  item b "Bravo" duration:4w
  group g "Support"
    item rb "Runbook" duration:4w
  item c "Charlie" duration:4w`);
        const level = bars(g)[0].box.y;
        expect([a.box.y, b.box.y, c.box.y]).toEqual([level, level, level]);
    });
});

describe('parallel tracks share a row', () => {
    async function tracks(body: string) {
        const [par] = await lane(`  parallel p
${body}`);
        return (par as PositionedParallel).children;
    }

    it('a titled group that starts after an item track ends joins its row, bars level', async () => {
        const [item, group] = await tracks(`    item a "A" duration:2w
    group g "Later"
      item g1 "G1" duration:2w after:2026-01-26`);
        const [g1] = bars(group);
        expect(group.box.x).toBeGreaterThanOrEqual(item.box.x + item.box.width);
        // The item moves down to the group's bars, under its header band.
        expect(item.box.y).toBe(g1.box.y);
        expect(group.box.y).toBeLessThan(item.box.y);
    });

    it('an item track after a titled group lowers itself to the group bars', async () => {
        const [group, item] = await tracks(`    group g "First"
      item g1 "G1" duration:2w
    item b "B" duration:2w after:2026-02-02`);
        expect(item.box.y).toBe(bars(group)[0].box.y);
    });

    it('a track that starts while the last row runs opens its own row', async () => {
        const [a, b] = await tracks(`    item a "A" duration:4w
    item b "B" duration:2w after:2026-01-12`);
        expect(b.box.y).toBeGreaterThan(a.box.y + a.box.height);
    });

    it('bars on a shared row grow to the tallest one', async () => {
        const [a, group] = await tracks(`    item a "A\\nwith\\nthree lines" duration:4w
    group g "Later"
      item g1 "G1" duration:4w after:2026-02-09`);
        expect(bars(group)[0].box.y).toBe(a.box.y);
        expect(bars(group)[0].box.height).toBe((a as PositionedItem).box.height);
    });

    it('a track joins the topmost row it fits on, above a track written before it', async () => {
        const [a, b, c] = await tracks(`    item a "A" duration:2w
    item b "B" duration:6w
    item c "C" duration:2w after:2026-01-26`);
        expect(b.box.y).toBeGreaterThan(a.box.y);
        expect(c.box.y).toBe(a.box.y);
    });

    it('a titled group joining the top row moves the rows below it down', async () => {
        const [a, b, g] = await tracks(`    item a "A" duration:2w
    item b "B" duration:6w
    group g "Later"
      item g1 "G1" duration:2w after:2026-01-26`);
        expect(bars(g)[0].box.y).toBe(a.box.y);
        expect(b.box.y).toBeGreaterThanOrEqual(a.box.y + a.box.height);
    });
});

describe('container bracket ends', () => {
    it('sit one seam inside the dates', () => {
        expect(containerBracketEndsX({ x: 100, width: 80 })).toEqual({
            x0: 100 + CONTAINER_BRACKET_SEAM_PX,
            x1: 180 - CONTAINER_BRACKET_SEAM_PX,
        });
    });

    it('shrink their seams on a box too narrow for both, staying centred', () => {
        expect(containerBracketEndsX({ x: 100, width: 4 })).toEqual({ x0: 101.5, x1: 102.5 });
        expect(containerBracketEndsX({ x: 100, width: 0.5 })).toEqual({ x0: 100, x1: 100.5 });
    });
});

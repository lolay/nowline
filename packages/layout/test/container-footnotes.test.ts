// Footnote superscripts on group and parallel headers (issue #280,
// specs/rendering.md § Parallel and Group Rendering). A footnote whose `on:` names a
// container sits at the right end of its title row, with any `before:`
// glyph one gap to its left; both come from `containerHeaderRightSlots`.

import { describe, expect, it } from 'vitest';
import { layoutRoadmap } from '../src/index.js';
import type {
    PositionedGroup,
    PositionedItem,
    PositionedParallel,
    PositionedRoadmap,
} from '../src/types.js';
import { parseAndResolve } from './helpers.js';

// Restated rather than imported, so a drift in the shared constants shows up.
const INSET_RIGHT = 6;
/** Width of a run of `n` characters at the header's 8 px footnote size. */
const runW = (n: number) => n * 8 * 0.58;
const GAP = 4;
const TILE = 12;
const TITLE_EM = 10 * 0.58;

async function lay(src: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(src);
    return layoutRoadmap(file, resolved, { theme: 'light' });
}

function firstGroup(model: PositionedRoadmap): PositionedGroup {
    const g = model.swimlanes[0].children.find((c) => c.kind === 'group');
    expect(g).toBeDefined();
    return g as PositionedGroup;
}

function firstParallel(model: PositionedRoadmap): PositionedParallel {
    const p = model.swimlanes[0].children.find((c) => c.kind === 'parallel');
    expect(p).toBeDefined();
    return p as PositionedParallel;
}

describe('footnote superscripts on container headers', () => {
    it('puts a group footnote at the right end of its title row (#280 repro)', async () => {
        const model = await lay(`nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1m

swimlane work "Work"
  group research "Research"
    item a "Spike A" duration:2w
    item b "Spike B" duration:2w
  item c "Other item" duration:2w

footnote staffing "Waiting on staffing" on:research
footnote other "Item note" on:c
`);
        const group = firstGroup(model);
        const { box } = group;
        expect(group.headerFootnotes).toBeDefined();
        expect(group.headerFootnotes!.numbers).toEqual([1]);
        expect(group.headerFootnotes!.rightX).toBeCloseTo(box.x + box.width - INSET_RIGHT);
        // In the title row (baseline 8 px down, above the 13 px bracket line),
        // in the chart's final frame.
        expect(group.headerFootnotes!.baselineY).toBeCloseTo(box.y + 8);
        expect(group.headerHeight).toBe(18);
    });

    it('puts a parallel footnote at the right end of its title row', async () => {
        const model = await lay(`nowline v1
roadmap r "R" start:2026-01-05 scale:1w
swimlane s "S"
  parallel launch "Launch"
    item a "A" duration:3w
    item b "B" duration:2w
footnote f1 "Note" on:launch
footnote f2 "Other" on:[launch]
`);
        const par = firstParallel(model);
        expect(par.headerFootnotes?.numbers).toEqual([1, 2]);
        expect(par.headerFootnotes?.text).toBe('1,2');
        expect(par.headerFootnotes!.rightX).toBeCloseTo(par.box.x + par.box.width - INSET_RIGHT);
    });

    it('moves the before: glyph one gap left of the superscripts', async () => {
        const model = await lay(`nowline v1
roadmap r "R" start:2026-01-05 scale:1w
swimlane s "S"
  group research "Research" before:2026-03-02
    item a "Spike A" duration:2w
    item b "Spike B" duration:2w
footnote f1 "One" on:research
footnote f2 "Two" on:research
`);
        const group = firstGroup(model);
        const right = group.box.x + group.box.width - INSET_RIGHT;
        expect(group.headerFootnotes!.rightX).toBeCloseTo(right);
        const before = group.inlineDatePins!.find((p) => p.side === 'before')!;
        expect(before.glyphTopLeft.x).toBeCloseTo(right - runW(3) - GAP - TILE);
    });

    it('slides the whole cluster past a title wider than the container', async () => {
        const model = await lay(`nowline v1
roadmap r "R" start:2026-01-05 length:14w
swimlane s "S"
  parallel p "Regional rollout waves" before:2026-02-02
    item a "A" duration:2w
  item next "Next" duration:2w
footnote f1 "Note" on:p
`);
        const lane = model.swimlanes[0];
        const par = firstParallel(model);
        const titleEnd = par.box.x + 22 * TITLE_EM;
        // Precondition: the flush-right slot would land on the title.
        expect(par.box.x + par.box.width - INSET_RIGHT - runW(1) - GAP - TILE).toBeLessThan(
            titleEnd,
        );
        const before = par.inlineDatePins!.find((p) => p.side === 'before')!;
        expect(before.glyphTopLeft.x).toBeCloseTo(titleEnd + GAP);
        expect(par.headerFootnotes!.rightX).toBeCloseTo(titleEnd + GAP + TILE + GAP + runW(1));
        // The row keeps the overhang: the next item drops below the block.
        const next = lane.children.find((c): c is PositionedItem => c.kind === 'item')!;
        expect(next.box.y).toBeGreaterThanOrEqual(par.box.y + par.box.height);
    });

    it('holds the footnote in a bracket:none group titled by its id', async () => {
        // `on:` needs an id, and outside a wave-only group the id titles the
        // container, so a footnoted container always has a title row.
        const model = await lay(`nowline v1
roadmap r "R" start:2026-01-05 length:14w
swimlane s "S"
  group g bracket:none
    item a "A" duration:2w
footnote f "Note" on:g
`);
        const group = firstGroup(model);
        expect(group.title).toBe('g');
        expect(group.headerHeight).toBe(18);
        expect(group.headerFootnotes?.numbers).toEqual([1]);
    });

    it('gives a wave-only group chrome when a footnote names it', async () => {
        const src = (footnote: string) => `nowline v1
roadmap r "R" start:2026-01-05 scale:1w

wave w1 "One"
wave w2 "Two"

swimlane a
  item a1 duration:1w wave:w1
  group g1 wave:w2
    item a2 duration:1w
${footnote}`;
        const waveOnly = firstGroup(await lay(src('')));
        expect(waveOnly.waveOnly).toBe(true);
        expect(waveOnly.headerFootnotes).toBeUndefined();
        const noted = firstGroup(await lay(src('footnote f "Note" on:g1\n')));
        expect('waveOnly' in noted).toBe(false);
        expect(noted.headerHeight).toBe(18);
        expect(noted.headerFootnotes?.numbers).toEqual([1]);
    });

    it('leaves a container without footnotes unchanged', async () => {
        const model = await lay(`nowline v1
roadmap r "R" start:2026-01-05 scale:1w
swimlane s "S"
  group g "G" before:2026-03-02
    item a "A" duration:2w
`);
        const group = firstGroup(model);
        expect('headerFootnotes' in group).toBe(false);
        const before = group.inlineDatePins!.find((p) => p.side === 'before')!;
        expect(before.glyphTopLeft.x).toBeCloseTo(
            group.box.x + group.box.width - INSET_RIGHT - TILE,
        );
    });
});

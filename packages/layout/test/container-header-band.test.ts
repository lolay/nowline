// The header band a group or parallel reserves above its body
// (specs/rendering.md § Parallel and Group Rendering). A container with
// something in its title row keeps the full band; one whose header holds only
// its bracket keeps just the bracket's height, so an untitled container has no
// empty title row above its content. `bracket:none` with nothing else reserves
// no header at all (inline-date-pins.test.ts).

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
const FULL_BAND = 18;
const BRACKET_ONLY_BAND = 6;
const BODY_PAD = 6;

async function lay(lane: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(`nowline v1

roadmap r "R" start:2026-01-05 scale:1w

anchor freeze date:2026-01-12

swimlane s "S"
${lane}`);
    return layoutRoadmap(file, resolved, { theme: 'light' });
}

function firstContainer(model: PositionedRoadmap): PositionedGroup | PositionedParallel {
    const c = model.swimlanes[0].children.find((x) => x.kind !== 'item');
    if (!c || c.kind === 'item') throw new Error('no container');
    return c;
}

function firstItemY(c: PositionedGroup | PositionedParallel): number {
    return (c.children[0] as PositionedItem).box.y;
}

describe('container header band', () => {
    it('keeps only the bracket for an anonymous parallel', async () => {
        const c = firstContainer(
            await lay('  parallel\n    item a "A" duration:2w\n    item b "B" duration:2w\n'),
        );
        expect(c.headerHeight).toBe(BRACKET_ONLY_BAND);
        expect(firstItemY(c)).toBeCloseTo(c.box.y + BRACKET_ONLY_BAND + BODY_PAD);
    });

    it('keeps only the bracket for an anonymous group', async () => {
        const c = firstContainer(await lay('  group\n    item a "A" duration:2w\n'));
        expect(c.headerHeight).toBe(BRACKET_ONLY_BAND);
        expect(firstItemY(c)).toBeCloseTo(c.box.y + BRACKET_ONLY_BAND + BODY_PAD);
    });

    it('keeps the full band for a titled container', async () => {
        const c = firstContainer(await lay('  parallel p "Streams"\n    item a "A" duration:2w\n'));
        expect(c.headerHeight).toBe(FULL_BAND);
        expect(firstItemY(c)).toBeCloseTo(c.box.y + FULL_BAND + BODY_PAD);
    });

    it('keeps a bracket-only band past a `before:` anchor, with no caption', async () => {
        // Two weeks from 2026-01-05 run past the 2026-01-12 anchor. With no
        // title row the `past freeze` caption has nowhere to sit; the red
        // bracket and the tail fill still show the overrun.
        const c = firstContainer(
            await lay('  parallel before:freeze\n    item a "A" duration:2w\n'),
        );
        expect(c.headerHeight).toBe(BRACKET_ONLY_BAND);
        expect(c.overrun).toBeDefined();
        expect(c.overrun?.caption).toBeUndefined();
    });

    it('keeps the caption in a titled container past a `before:` anchor', async () => {
        const c = firstContainer(
            await lay('  parallel p "Streams" before:freeze\n    item a "A" duration:10w\n'),
        );
        expect(c.headerHeight).toBe(FULL_BAND);
        expect(c.overrun?.caption?.text).toBe('past freeze');
    });
});

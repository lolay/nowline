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

anchor freeze date:2026-03-02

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

    it('keeps the full band for an untitled container with a `before:` anchor', async () => {
        // No glyph, but a `past freeze` caption would sit in the title row.
        const c = firstContainer(
            await lay('  parallel before:freeze\n    item a "A" duration:2w\n'),
        );
        expect(c.headerHeight).toBe(FULL_BAND);
    });
});

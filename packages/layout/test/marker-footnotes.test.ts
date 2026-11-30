// Footnote numbers on anchors and milestones: a superscript run after the
// label (specs/rendering.md § Footnotes). The run widens the label box, so
// the marker-row pack and the canvas make room for it.

import { describe, expect, it } from 'vitest';
import { layoutRoadmap } from '../src/index.js';
import type { PositionedRoadmap } from '../src/types.js';
import { parseAndResolve } from './helpers.js';

async function lay(src: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(src);
    return layoutRoadmap(file, resolved, { theme: 'light' });
}

const SOURCE = (footnotes: string) => `nowline v1

roadmap r "Markers" start:2026-01-05 scale:1w length:12w

anchor kickoff "Kickoff" date:2026-01-12

swimlane work "Work"
  item a "Build" duration:3w after:kickoff
  item b "Test" duration:2w

milestone beta "Beta" after:b
milestone ga "GA" date:2026-03-30
${footnotes}`;

describe('footnote runs on anchors and milestones', () => {
    it('carries the run on an anchor and widens its label box by gap + run', async () => {
        const bare = await lay(SOURCE(''));
        const noted = await lay(
            SOURCE('footnote f1 "One" on:kickoff\nfootnote f2 "Two" on:kickoff\n'),
        );
        const before = bare.anchors.find((a) => a.id === 'kickoff');
        const after = noted.anchors.find((a) => a.id === 'kickoff');
        expect(before?.footnoteRun).toBeUndefined();
        expect(after?.footnoteRun).toEqual({ text: '1,2', width: 3 * 8 * 0.58 });
        expect(after!.labelBox.width).toBeCloseTo(before!.labelBox.width + 2 + 3 * 8 * 0.58, 10);
    });

    it('carries the run on dated and after-only milestones', async () => {
        const model = await lay(SOURCE('footnote f1 "One" on:[beta, ga]\n'));
        for (const id of ['beta', 'ga']) {
            const m = model.milestones.find((x) => x.id === id);
            expect(m?.footnoteRun?.text).toBe('1');
        }
        const bare = await lay(SOURCE(''));
        const beta = bare.milestones.find((x) => x.id === 'beta');
        const noted = model.milestones.find((x) => x.id === 'beta');
        expect(noted!.labelBox.width).toBeCloseTo(beta!.labelBox.width + 2 + 8 * 0.58, 10);
    });

    it('counts the run when an isolated region sizes its box to the content edge', async () => {
        // A dated milestone at the chart's right end is the rightmost
        // content; the region box reaches past it by its pad, so the run
        // widens the box by exactly its reserve.
        const host = (footnotes: string) => `nowline v1

include "./child.nowline" roadmap:isolate

roadmap r "R" start:2026-01-05 scale:1w length:8w

swimlane core "Core"
  item api "API" duration:2w

milestone ship "Shipping milestone" date:2026-02-23
${footnotes}`;
        const child = `nowline v1

roadmap child "Child" start:2026-01-05 scale:1w

swimlane a "A"
  item alpha "Alpha" duration:1w
`;
        const regionRight = async (footnotes: string) => {
            const { file, resolved } = await parseAndResolve(
                host(footnotes),
                '/virtual/test.nowline',
                async () => child,
            );
            const box = layoutRoadmap(file, resolved, { theme: 'light' }).includes[0].box;
            return box.x + box.width;
        };
        const bare = await regionRight('');
        const noted = await regionRight('footnote f1 "One" on:ship\nfootnote f2 "Two" on:ship\n');
        expect(noted - bare).toBeCloseTo(2 + 3 * 8 * 0.58, 10);
    });
});

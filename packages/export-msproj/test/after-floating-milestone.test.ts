import { describe, expect, it } from 'vitest';
import { exportMsProjXml } from '../src/index.js';
import { parseTasks } from './forward-pass.js';
import { buildExportInputs } from './helpers.js';

// Layout places a milestone with no `date:` after all work, so an `after:` on
// an item, group, parallel or swimlane that names one reads nothing (NL.W1101).
// The export adds no link for it and counts it as lossy (r1.f14). A
// milestone's own `after:` is read, so it keeps its link, unless it names a
// floating milestone declared after it: layout resolves milestones in
// declaration order, so that term reads nothing and the milestone sits on the
// roadmap start. The export drops it and writes that day.

const BODY = `swimlane a
  item x "X" duration:2w
swimlane b after:fl
  item y "Y" duration:1w after:fl
  group g after:fl
    item z "Z" duration:1w
  parallel p after:fl
    item q "Q" duration:1w
    item r "R" duration:1w

milestone fl "Floating" after:x
milestone m2 "M2" after:fl
`;

const NO_WAVES = `nowline v1

roadmap plan "Plan" start:2026-03-02

${BODY}`;

const WITH_WAVES = `nowline v1

roadmap plan "Plan" start:2026-03-02

wave w1 "W1"
wave w2 "W2"

swimlane a
  item x "X" duration:2w wave:w1
swimlane b after:fl
  item y "Y" duration:1w after:fl wave:w2
milestone fl "Floating" after:x
`;

async function run(src: string) {
    const messages: string[] = [];
    const xml = exportMsProjXml(await buildExportInputs(src), {
        onLossy: (m: string) => messages.push(m),
    });
    const tasks = parseTasks(xml);
    const uid = (name: string) => tasks.find((t) => t.name === name)!.uid;
    const preds = (name: string) => tasks.find((t) => t.name === name)!.preds;
    return { tasks, uid, preds, summary: messages.join('\n') };
}

describe('exportMsProjXml: after: a floating milestone (r1.f14)', () => {
    it.each([
        ['without waves', NO_WAVES],
        ['with waves', WITH_WAVES],
    ])('links no work to the milestone, %s', async (_label, src) => {
        const { tasks, uid } = await run(src);
        for (const t of tasks) {
            if (['X', 'Floating', 'M2'].includes(t.name)) continue;
            expect(t.preds).not.toContain(uid('Floating'));
        }
    });

    it('keeps the lane chain and counts each written term once', async () => {
        const { uid, preds, summary } = await run(NO_WAVES);
        // The group's summary task carries the lane link; its first child links to nothing.
        expect(preds('g')).toEqual([uid('Y')]);
        // swimlane b, y, group g, parallel p.
        expect(summary).toContain('after-floating-milestone (4)');
    });

    it("keeps a milestone's own `after:` on a floating milestone", async () => {
        const { uid, preds, summary } = await run(NO_WAVES);
        expect(preds('M2')).toEqual([uid('Floating')]);
        expect(summary).toContain('after-floating-milestone (4)');
    });

    it('a dated milestone is still linked and nothing is counted', async () => {
        const { uid, preds, summary } = await run(`nowline v1

roadmap plan "Plan" start:2026-03-02

swimlane a
  item x "X" duration:1w
  item y "Y" duration:1w after:d

milestone d "D" date:2026-03-16
`);
        expect(preds('Y')).toContain(uid('D'));
        expect(summary).not.toContain('after-floating-milestone');
    });
});

describe('exportMsProjXml: a milestone after: a floating milestone declared later (r1.f14)', () => {
    const HEAD = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

swimlane a
  item x "X" duration:2w

`;
    const FORWARD = `${HEAD}milestone m1 "Beta" after:m2
milestone m2 "Code freeze" after:x
`;
    const ORDERED = `${HEAD}milestone m2 "Code freeze" after:x
milestone m1 "Beta" after:m2
`;

    it('links nothing and writes the roadmap start the chart gives it', async () => {
        const { tasks, preds, summary } = await run(FORWARD);
        expect(preds('Beta')).toEqual([]);
        expect(tasks.find((t) => t.name === 'Beta')?.start).toBe('2026-01-05');
        expect(summary).toContain('after-floating-milestone (1)');
    });

    it('keeps the link when the floating milestone is declared first', async () => {
        const { uid, preds, tasks, summary } = await run(ORDERED);
        expect(preds('Beta')).toEqual([uid('Code freeze')]);
        expect(tasks.find((t) => t.name === 'Beta')?.start).toBeUndefined();
        expect(summary).not.toContain('after-floating-milestone');
    });

    it('keeps the other terms and drops only the later milestone', async () => {
        const { tasks, uid, preds, summary } = await run(`${HEAD}milestone m1 "Beta" after:[x,m2]
milestone m2 "Code freeze" after:x
`);
        expect(preds('Beta')).toEqual([uid('X')]);
        // The chart's day (X ends Jan 19), written whatever links remain.
        expect(tasks.find((t) => t.name === 'Beta')?.start).toBe('2026-01-19');
        expect(summary).toContain('after-floating-milestone (1)');
    });

    it('still writes the chart day when the only other term is a non-target', async () => {
        const { tasks, preds } = await run(`nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

person sam "Sam"

swimlane a
  item x "X" duration:2w

milestone m1 "Beta" after:[m2, sam]
milestone m2 "Code freeze" after:x
`);
        expect(preds('Beta')).toEqual([]);
        expect(tasks.find((t) => t.name === 'Beta')?.start).toBe('2026-01-05');
    });
});

import { describe, expect, it } from 'vitest';
import { exportMsProjXml } from '../src/index.js';
import { parseTasks } from './forward-pass.js';
import { buildExportInputs } from './helpers.js';

// Layout places a milestone with no `date:` after all work, so an `after:` on
// an item, group, parallel or swimlane that names one reads nothing (NL.W1101).
// The export adds no link for it and counts it as lossy (r1.f14). A
// milestone's own `after:` is read, so it keeps its link.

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
        expect(summary).not.toContain('after-floating-milestone (5)');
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

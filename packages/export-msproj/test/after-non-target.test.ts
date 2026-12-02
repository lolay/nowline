import { describe, expect, it } from 'vitest';
import { exportMsProjXml } from '../src/index.js';
import { parseTasks } from './forward-pass.js';
import { buildExportInputs } from './helpers.js';

// An `after:` naming a declared id with no task (a person, team, label, size,
// status, footnote or the roadmap) links to nothing, and the lossy summary
// counts it (r3.f4).

const FIXTURE = `nowline v1

roadmap plan "Plan" start:2026-03-02

person sam "Sam"
team ops "Ops"

swimlane s "S"
  item a "A" duration:1w
  item b "B" duration:1w after:[a, sam, plan]
  item c "C" duration:1w after:ops
`;

describe('exportMsProjXml: after: a declared id that is not a schedule target', () => {
    it('adds no link for it and counts it in the drop summary', async () => {
        const messages: string[] = [];
        const xml = exportMsProjXml(await buildExportInputs(FIXTURE), {
            onLossy: (m: string) => messages.push(m),
        });
        const tasks = parseTasks(xml);
        const uid = (name: string) => tasks.find((t) => t.name === name)!.uid;
        expect(tasks.find((t) => t.name === 'B')!.preds).toEqual([uid('A')]);
        // c follows b through the lane only.
        expect(tasks.find((t) => t.name === 'C')!.preds).toEqual([uid('B')]);
        expect(messages.join('\n')).toContain('after-non-target (3)');
    });
});

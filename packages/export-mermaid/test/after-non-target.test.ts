import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

// An `after:` naming a declared id that no schedule reads (a person, team,
// label, size, status, footnote or the roadmap) is no task. Layout ignores it,
// so the export drops it instead of writing it as a task id (r3.f4).

const FIXTURE = `nowline v1

roadmap plan "Plan" start:2026-03-02

person sam "Sam"
team ops "Ops"

swimlane s "S"
  item a "A" duration:1w
  item b "B" duration:1w after:sam
  item c "C" duration:1w after:[a, ops, plan]

milestone m "M" after:sam
milestone m2 "M2" after:[ops, 2026-03-30]
`;

describe('exportMermaid: after: a declared id that is not a schedule target', () => {
    it('writes no non-target id into an after token', async () => {
        const md = exportMermaid(await buildExportInputs(FIXTURE));
        expect(md).not.toMatch(/\bafter [^\n]*\b(sam|ops|plan)\b/);
    });

    it('keeps the targets of a mixed list and falls back to the chain or start for an empty one', async () => {
        const md = exportMermaid(await buildExportInputs(FIXTURE));
        const line = (name: string) => md.split('\n').find((l) => l.includes(`${name} :`)) ?? '';
        // b follows a through the lane; c keeps its target `a`.
        expect(line('B')).toContain('after a');
        expect(line('C')).toContain('after a');
        // A milestone with only a non-target has no predecessors: it takes the roadmap start.
        expect(line('M')).toContain('2026-03-02');
        expect(line('M')).not.toContain('after');
    });

    it('keeps a real task whose id a person also declares', async () => {
        const md = exportMermaid(
            await buildExportInputs(
                `nowline v1

roadmap plan "Plan" start:2026-03-02

person sam "Sam"

swimlane s "S"
  item sam "Sam work" duration:1w
swimlane t "T"
  item b "B" duration:1w after:sam
`,
            ),
        );
        expect(md.split('\n').find((l) => l.includes('B :'))).toContain('after sam');
    });
});

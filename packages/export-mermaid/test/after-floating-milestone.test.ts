import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

// Layout places a milestone with no `date:` after all work, so an `after:` on
// an item, group, parallel or swimlane that names one reads nothing (NL.W1101).
// The export drops it and counts it as lossy instead of writing `after fl`
// (r1.f14). A milestone's own `after:` is read, so it keeps its link.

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

const line = (md: string, name: string) =>
    md.split('\n').find((l) => l.includes(`${name} :`)) ?? '';

describe('exportMermaid: after: a floating milestone (r1.f14)', () => {
    it.each([
        ['without waves', NO_WAVES],
        ['with waves', WITH_WAVES],
    ])('writes no `after fl` on work, %s', async (_label, src) => {
        const md = exportMermaid(await buildExportInputs(src));
        for (const name of ['Y', 'Z', 'Q', 'R']) {
            expect(line(md, name)).not.toMatch(/\bfl\b/);
        }
    });

    it('starts the dropped work on the lane chain, not on the milestone', async () => {
        const md = exportMermaid(await buildExportInputs(NO_WAVES));
        // y leads lane b: with fl dropped it anchors on the roadmap start.
        expect(line(md, 'Y')).toContain('2026-03-02');
        // z follows y through the lane.
        expect(line(md, 'Z')).toContain('after y');
    });

    it("keeps a milestone's own `after:` on a floating milestone", async () => {
        const md = exportMermaid(await buildExportInputs(NO_WAVES));
        expect(line(md, 'M2')).toContain('after fl');
    });

    it('counts each written term once in the lossy comment', async () => {
        const md = exportMermaid(await buildExportInputs(NO_WAVES));
        // swimlane b, y, group g, parallel p.
        expect(md).toContain('after-floating-milestone (4)');
    });

    it('a dated milestone is still linked', async () => {
        const md = exportMermaid(
            await buildExportInputs(`nowline v1

roadmap plan "Plan" start:2026-03-02

swimlane a
  item x "X" duration:1w
  item y "Y" duration:1w after:d

milestone d "D" date:2026-03-16
`),
        );
        expect(line(md, 'Y')).toContain('after d x');
        expect(md).not.toContain('after-floating-milestone');
    });
});

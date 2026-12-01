import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

// A swimlane's own `after:` delays its first child, as a group's does
// (specs/dsl.md "Dependencies and Anchoring"), so the lane's first task
// joins it. A `before:` on a lane, group or parallel paints an overrun in
// the chart that Mermaid cannot show, so the lossy report counts it.

const FIXTURE = `nowline v1

roadmap r "Lanes" start:2026-01-05

milestone beta "Beta" date:2026-02-02

swimlane core "Core"
  item a "A" duration:2w

swimlane docs "Docs" after:beta before:beta
  item d "D" duration:2w
  item e "E" duration:1w
  group g "G" before:beta
    item f "F" duration:1w
`;

describe('exportMermaid — swimlane after: and container before:', () => {
    it("starts the lane's first task after the lane's after: target", async () => {
        const md = exportMermaid(await buildExportInputs(FIXTURE));
        expect(md).toContain('D :d, after beta, 10d');
        expect(md).toContain('E :e, after d, 5d');
    });

    it('counts each lane and container before: as dropped', async () => {
        const md = exportMermaid(await buildExportInputs(FIXTURE));
        expect(md).toMatch(/before \(2\)/);
    });
});

describe('exportMermaid — a reference to a swimlane id', () => {
    it('links to nothing, as in the chart', async () => {
        const md = exportMermaid(
            await buildExportInputs(`nowline v1

roadmap r "Lanes" start:2026-01-05

swimlane platform "Platform"
  item p "P" duration:2w

swimlane docs "Docs" after:platform
  item d "D" duration:1w after:platform
`),
        );
        expect(md).not.toMatch(/after platform/);
        expect(md).toContain('D :d, 2026-01-05, 5d');
    });
});

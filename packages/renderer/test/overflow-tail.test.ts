// A `before:` overflow tail paints behind the item's caption and
// decorations, so an item wholly past its cap keeps its title readable
// (specs/rendering.md "Before Constraints").

import { describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { parseFilesToModel, parseToModel } from './helpers.js';

const SOURCE = `nowline v1

roadmap r "Probe" start:2026-01-05 scale:1w calendar:full length:8w

anchor freeze date:2026-01-19

swimlane s "Team"
  item a "Design" duration:3w
  item b "Build" duration:2w before:freeze
`;

describe('overflow tail', () => {
    it('paints before the title and the status dot', async () => {
        const model = await parseToModel(SOURCE, { theme: 'light' });
        const svg = await renderSvg(model, { theme: 'light' });
        const start = svg.indexOf('data-id="b" data-layer="item"');
        expect(start).toBeGreaterThan(-1);
        const markup = svg.slice(start, svg.indexOf('</g>', start));
        const tail = markup.indexOf('fill="#fee2e2"');
        expect(tail).toBeGreaterThan(-1);
        expect(tail).toBeLessThan(markup.indexOf('>Build</text>'));
        expect(tail).toBeLessThan(markup.indexOf('<circle'));
    });
});

describe('swimlane before: overrun in an isolated region', () => {
    it('paints the region lane tint under its items', async () => {
        const model = await parseFilesToModel(
            {
                'host.nowline': `nowline v1

include "./team.nowline" roadmap:isolate

roadmap host "Host" start:2026-01-05 length:10w

swimlane core "Core"
  item api "API" duration:1w
`,
                'team.nowline': `nowline v1

roadmap team "Team" start:2026-01-05

anchor freeze date:2026-01-19

swimlane docs "Docs" before:freeze
  item d "Write" duration:2w
  item e "Publish" duration:2w
`,
            },
            'host.nowline',
        );
        const lane = model.includes[0].nestedSwimlanes[0];
        const box = lane.overflowBox;
        if (!box) throw new Error('no overrun');
        const svg = await renderSvg(model);
        const start = svg.indexOf('<g data-layer="include">');
        const region = svg.slice(start);
        const tint = region.indexOf(`height="${box.height}" stroke="#ef4444"`);
        expect(tint).toBeGreaterThan(-1);
        expect(tint).toBeLessThan(region.indexOf('data-layer="item"'));
    });
});

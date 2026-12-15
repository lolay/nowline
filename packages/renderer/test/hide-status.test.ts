// `hide:status` leaves the item's status dot out of the SVG; the status
// still tints the bar (specs/rendering.md "Status dot").

import { describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { parseToModel } from './helpers.js';

const SOURCE = `nowline v1

roadmap r "Probe" start:2026-01-05 scale:1w length:8w

swimlane s "Team"
  item a "Shown" duration:2w status:done
  item b "Hidden" duration:2w status:done hide:status
`;

function itemMarkup(svg: string, id: string): string {
    const start = svg.indexOf(`data-id="${id}" data-layer="item"`);
    expect(start).toBeGreaterThan(-1);
    return svg.slice(start, svg.indexOf('</g>', start));
}

describe('hide:status', () => {
    it('draws no status dot on an item that hides it', async () => {
        const model = await parseToModel(SOURCE, { theme: 'light' });
        const svg = await renderSvg(model, { theme: 'light' });
        expect(itemMarkup(svg, 'a')).toContain('<circle');
        expect(itemMarkup(svg, 'b')).not.toContain('<circle');
    });
});

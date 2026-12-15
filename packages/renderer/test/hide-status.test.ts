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

    it("moves the footnote run into the dot's place", async () => {
        const model = await parseToModel(`${SOURCE}\nfootnote f1 "Note" on:[a, b]\n`, {
            theme: 'light',
        });
        const svg = await renderSvg(model, { theme: 'light' });
        // The run's right end: 22 px in, left of the dot, or 7 px in, where
        // the dot's right edge was.
        const inset = (id: string) => {
            const markup = itemMarkup(svg, id);
            const bar = markup.match(/<rect[^>]* width="([\d.]+)" x="([\d.]+)"/);
            const run = markup.match(/<text[^>]*font-size="10"[^>]* x="([\d.]+)"/);
            if (!bar || !run) throw new Error(`no bar or run on ${id}`);
            return Number(bar[1]) + Number(bar[2]) - Number(run[1]);
        };
        expect(inset('a')).toBe(22);
        expect(inset('b')).toBe(7);
    });
});

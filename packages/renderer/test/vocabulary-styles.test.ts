// Styles on vocabulary and markers (specs/rendering.md "Styles on vocabulary
// and markers"): the renderer draws an entity's authored keys over the
// theme's own tokens, and draws an unstyled file exactly as before.

import { beforeAll, describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { footnoteRunMarkup } from '../src/svg/authored.js';
import { parseToModel } from './helpers.js';

function group(svg: string, layer: string, id: string): string {
    const open = `<g data-id="${id}" data-layer="${layer}">`;
    const start = svg.indexOf(open);
    if (start < 0) throw new Error(`no ${layer} ${id}`);
    return svg.slice(start, svg.indexOf('</g>', start) + 4);
}

const SOURCE = `nowline v1

config

style ink
  text: purple
  weight: bold

style gate
  bg: orange
  fg: orange
  text: orange
  border: solid
  shadow: soft
  italic: true

style note
  fg: purple
  text: purple
  italic: true

style hold
  bg: #fef3c7
  fg: #b45309

roadmap r start:2026-01-05 length:10w

size med "M" effort:1w style:ink
person sam "Sam" style:ink
team core "Core" style:ink
status on-hold style:hold

anchor k "Kickoff" date:2026-01-05 style:gate
milestone m "GA" date:2026-02-16 style:gate

swimlane s owner:core
  item a "A long enough title" size:med owner:sam status:on-hold
  item b duration:2w after:a

footnote "Vendor" on:[b, m] style:note
  description "Waiting on the contract."
`;

let svg = '';
beforeAll(async () => {
    svg = await renderSvg(await parseToModel(SOURCE));
});

describe('styled markers', () => {
    it('fills, outlines and shadows the anchor diamond and styles its label', () => {
        const g = group(svg, 'anchor', 'k');
        // `shadow: soft` draws as subtle: a shadow group right before the
        // anchor's own, whose diamond names the shadow.
        expect(svg).toMatch(
            /<g data-layer="shadow">(<path [^>]*\/>){3}<\/g><g data-id="k" data-layer="anchor">/,
        );
        expect(g).toContain('data-shadow="subtle" fill="#fb8c00"');
        expect(g).toContain('stroke="#fb8c00"');
        expect(g).toMatch(/<text fill="#fb8c00"[^>]*font-style="italic"[^>]*>Kickoff/);
    });

    it('draws a solid anchor cut line in its fg', () => {
        expect(svg).toMatch(/<line stroke="#fb8c00" stroke-width="1" x1=/);
    });

    it('colours the milestone diamond, label and cut line', () => {
        const g = group(svg, 'milestone', 'm');
        expect(g).toContain('fill="#fb8c00"');
        expect(g).toMatch(/<text fill="#fb8c00"[^>]*>GA/);
        expect(svg).toMatch(/<line stroke="#fb8c00" stroke-linecap="round" stroke-width="2"/);
    });

    it('inks the footnote number on its hosts and in the panel', () => {
        expect(group(svg, 'milestone', 'm')).toContain('<tspan fill="#8e24aa">1</tspan>');
        expect(group(svg, 'item', 'b')).toContain('<tspan fill="#8e24aa">1</tspan>');
        expect(svg).toMatch(/<text fill="#8e24aa"[^>]*font-weight="700"[^>]*>1<\/text>/);
        expect(svg).toMatch(/<text fill="#8e24aa"[^>]*font-style="italic"[^>]*>Vendor<\/text>/);
    });
});

describe('styled vocabulary', () => {
    it('draws styled size and owner tokens as their own runs', () => {
        expect(group(svg, 'item', 'a')).toContain(
            '<tspan fill="#8e24aa" font-weight="700">M</tspan> <tspan fill="#8e24aa" font-weight="700">Sam</tspan>',
        );
    });

    it('tints the bar and colours the dot and border from the status', () => {
        const g = group(svg, 'item', 'a');
        expect(g).toMatch(/<rect [^>]*fill="#fef3c7"[^>]*stroke="#b45309"/);
        expect(g).toMatch(/<circle [^>]*fill="#b45309"/);
    });

    it('styles the lane tab owner', () => {
        expect(svg).toMatch(/<text fill="#8e24aa"[^>]*font-weight="700"[^>]*>Core<\/text>/);
        expect(svg).toContain('style="color:#8e24aa"');
    });
});

describe('footnoteRunMarkup', () => {
    it('keeps a run with no inked number as plain text', () => {
        expect(footnoteRunMarkup('1,2,+', new Map([['3', 'red']]))).toBe('1,2,+');
        expect(footnoteRunMarkup('1,2', new Map())).toBe('1,2');
    });

    it('wraps each inked number in its own tspan', () => {
        expect(footnoteRunMarkup('1,2,+', new Map([['2', 'red']]))).toBe(
            '1,<tspan fill="red">2</tspan>,+',
        );
    });
});

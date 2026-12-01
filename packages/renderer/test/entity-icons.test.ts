// `icon:` drawn in every entity's slot (specs/rendering.md "Entity icons"):
// the library has a drawing for every built-in name, each slot paints the
// icon layout placed, and an entity without one renders exactly as before.

import { ENTITY_ICON_SVG_NAMES } from '@nowline/layout';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { BUILTIN_ICON_SVG } from '../src/svg/icons.js';
import { parseToModel } from './helpers.js';

function group(svg: string, layer: string, id: string): string {
    const open = `<g data-id="${id}" data-layer="${layer}">`;
    const start = svg.indexOf(open);
    if (start < 0) throw new Error(`no ${layer} ${id}`);
    return svg.slice(start, svg.indexOf('</g>', start) + 4);
}

/** The `<svg>` drawing of library icon `name`, as the renderer inlines it. */
function drawing(name: string): string {
    return BUILTIN_ICON_SVG[name].body;
}

describe('the curated library', () => {
    it.each([...ENTITY_ICON_SVG_NAMES])('draws %s on a 24x24 box in currentColor', (name) => {
        const glyph = BUILTIN_ICON_SVG[name];
        expect(glyph?.viewBox).toBe('0 0 24 24');
        expect(glyph?.body).toContain('currentColor');
        expect(glyph?.body).toMatch(/<(path|circle|line|polygon|rect)\b/);
    });

    it('gives shield, warning and lock their ASCII fallbacks', () => {
        expect(BUILTIN_ICON_SVG.shield.ascii).toBe('S');
        expect(BUILTIN_ICON_SVG.warning.ascii).toBe('!');
        expect(BUILTIN_ICON_SVG.lock.ascii).toBe('L');
    });
});

const SOURCE = `nowline v1

config

symbol budget unicode:"💰" ascii:"$"

style secure
  icon: shield

style money
  icon: budget

style hold
  icon: warning

style hidden
  icon: lock
  text: none

roadmap r "Icons" start:2026-01-05 scale:1w length:12w style:secure

status on-hold "On hold" style:hold
size xl "XL" effort:1w style:hidden
label sox "SOX" style:money
person sam "Sam" style:secure

anchor freeze "Freeze" date:2026-02-02 style:hold
milestone ga "GA" date:2026-03-02 style:secure

wave one "First" style:hold

swimlane platform "Platform" owner:sam style:secure
  item auth "Auth" duration:3w style:secure labels:[sox] wave:one
  item held "Held" size:xl owner:sam status:on-hold wave:one
  group rollout "Rollout" style:hold owner:sam
    item canary "Canary" duration:2w wave:one

footnote vendor "Vendor" on:auth style:money
`;

let svg = '';
beforeAll(async () => {
    svg = await renderSvg(await parseToModel(SOURCE));
});

describe('icon slots', () => {
    it('leads the item title, which starts one icon and gap further right', () => {
        const g = group(svg, 'item', 'auth');
        expect(g).toContain(drawing('shield'));
        const icon = /<svg x="([\d.]+)"[^>]*width="12"/.exec(g);
        const title = /<text[^>]*x="([\d.]+)"[^>]*>Auth<\/text>/.exec(g);
        expect(Number(title?.[1]) - Number(icon?.[1])).toBeCloseTo(16);
    });

    it('draws the status icon in place of the dot', () => {
        const g = group(svg, 'item', 'held');
        expect(g).toContain(drawing('warning'));
        expect(g).not.toContain('<circle');
    });

    it('draws an icon-only size token and the owner icon in the meta line', () => {
        const g = group(svg, 'item', 'held');
        // The size hides its token (`text:none`) and keeps its lock.
        expect(g).toContain(drawing('lock'));
        expect(g).not.toContain('>XL<');
        expect(g).toMatch(/<tspan x="[\d.]+">Sam<\/tspan>/);
    });

    it('draws a symbol icon as text inside the label chip and the footnote entry', () => {
        expect(group(svg, 'item', 'auth')).toMatch(/<text[^>]*>💰<\/text>/);
        const panel = svg.slice(svg.indexOf('data-layer="footnotes"'));
        expect(panel).toMatch(/<text[^>]*>💰<\/text>/);
    });

    it('leads the lane tab, group header, roadmap header and marker labels', () => {
        const shields = svg.split(drawing('shield')).length - 1;
        // Header title, lane tab, lane owner glyph, auth's title, the meta
        // owner on `held`, the group's owner glyph and the GA milestone.
        expect(shields).toBe(7);
        expect(group(svg, 'anchor', 'freeze')).toContain(drawing('warning'));
        expect(group(svg, 'milestone', 'ga')).toContain(drawing('shield'));
    });

    it('leads the wave strip label', () => {
        const strip = svg.slice(svg.indexOf('data-layer="wave-labels"'));
        expect(strip.slice(0, strip.indexOf('</g>'))).toContain(drawing('warning'));
    });
});

describe('an entity without icon:', () => {
    const PLAIN = `nowline v1

config

style tint
  bg: blue

roadmap r "Plain" start:2026-01-05 length:8w

swimlane s style:tint
  item a "A" duration:2w style:tint
  group g "G" style:tint
    item b duration:1w
`;

    it('renders byte-identical with icon:none', async () => {
        const plain = await renderSvg(await parseToModel(PLAIN));
        const none = await renderSvg(
            await parseToModel(
                PLAIN.replace('style tint\n  bg: blue', 'style tint\n  bg: blue\n  icon: none'),
            ),
        );
        expect(none).toBe(plain);
    });
});

describe('an owner with icon:none', () => {
    it('draws no glyph in a group header and puts the name in its slot', async () => {
        const source = `nowline v1

config

style bare
  icon: none

roadmap r start:2026-01-05 length:8w

person sam "Sam" style:bare

swimlane s
  group g "G" owner:sam
    item b duration:1w
`;
        const svg = await renderSvg(await parseToModel(source));
        const plain = await renderSvg(await parseToModel(source.replace(' style:bare', '')));
        expect(plain).toContain(BUILTIN_ICON_SVG.person.body);
        expect(svg).not.toContain(BUILTIN_ICON_SVG.person.body);
        const nameX = (out: string): number =>
            Number(/<text[^>]*x="([\d.]+)"[^>]*>Sam<\/text>/.exec(out)?.[1]);
        expect(nameX(svg)).toBeLessThan(nameX(plain));
    });
});

describe('an owner whose text:none keeps an icon', () => {
    it('draws the icon alone, with no empty name, in every owner surface', async () => {
        const svg = await renderSvg(
            await parseToModel(`nowline v1

config

style quiet
  icon: lock
  text: none

roadmap r "R" start:2026-01-05 length:8w owner:ana

person ana "Ana" style:quiet

swimlane s owner:ana
  group g "G" owner:ana
    item a duration:1w

footnote "N" on:a owner:ana
`),
        );
        // Lane tab, group header, roadmap header and footnote entry.
        expect(svg.split(BUILTIN_ICON_SVG.lock.body).length - 1).toBe(4);
        expect(svg).not.toContain('>Ana<');
        // Each icon keeps a colour of its own surface, never `none`.
        expect(svg).not.toContain('color:none');
        expect(svg).not.toMatch(/<text[^>]*\/>/);
    });
});

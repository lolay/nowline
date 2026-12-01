// `link:` drawn on the roadmap header, a swimlane frame tab and a footnote
// entry, and `owner:` drawn in the roadmap header and on group and parallel
// headers (specs/rendering.md). Each link wraps the title and the item's
// link tile in one <a>; `noLinks` drops both; a disallowed href never
// becomes an <a>.

import { describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { parseToModel } from './helpers.js';

const LINKED = `nowline v1

roadmap r "Linked roadmap" start:2026-01-05 length:12w link:https://example.com/roadmap

swimlane s "Linked lane" link:https://github.com/acme/platform
  item a "A" duration:2w

footnote n "Vendor contract" on:a link:https://example.com/contract
  description "Signed copy."
`;

const OWNED = `nowline v1

roadmap r "Owned roadmap" start:2026-01-05 length:12w author:"Planning" owner:sam

person sam "Sam Chen"
team platform-team "Platform Team"

swimlane s "S"
  group g "Discovery" owner:sam
    item a "A" duration:2w
  parallel p "Launch" owner:platform-team
    item b "B" duration:2w
    item c "C" duration:2w
`;

/** The SVG from the layer with `data-layer="<layer>"` to its end; callers cut it shorter when they must. */
function layer(svg: string, name: string): string {
    const start = svg.indexOf(`data-layer="${name}"`);
    expect(start).toBeGreaterThan(-1);
    return svg.slice(start);
}

function anchors(svg: string): string[] {
    return svg.match(/<a\b[^>]*>/g) ?? [];
}

describe('entity links', () => {
    it('opens every anchor in a new tab with rel="noopener noreferrer"', async () => {
        // An item, roadmap, swimlane and footnote link, plus the attribution mark.
        const svg = await renderSvg(
            await parseToModel(
                LINKED.replace(
                    'item a "A" duration:2w',
                    'item a "A" duration:2w link:https://example.com/item',
                ),
            ),
        );
        const tags = anchors(svg);
        expect(tags).toHaveLength(5);
        for (const a of tags) {
            expect(a).toContain('target="_blank"');
            expect(a).toContain('rel="noopener noreferrer"');
        }
    });

    it('wraps each linked title and its tile in one <a>', async () => {
        const svg = await renderSvg(await parseToModel(LINKED));
        const hrefs = anchors(svg).map((a) => a.match(/href="([^"]*)"/)?.[1]);
        expect(hrefs).toEqual(
            expect.arrayContaining([
                'https://example.com/roadmap',
                'https://github.com/acme/platform',
                'https://example.com/contract',
            ]),
        );
        // The anchor holds the title text and then the tile's rect.
        expect(svg).toMatch(
            /<a href="https:\/\/example\.com\/roadmap"[^>]*><text [^>]*>Linked roadmap<\/text><rect /,
        );
        expect(svg).toMatch(
            /<a href="https:\/\/github\.com\/acme\/platform"[^>]*><text [^>]*>Linked lane<\/text><rect [^>]*fill="#0f172a"/,
        );
        expect(layer(svg, 'footnotes')).toMatch(
            /<a href="https:\/\/example\.com\/contract"[^>]*><text [^>]*>Vendor contract<\/text><rect /,
        );
    });

    it('draws no tile and no <a> under noLinks', async () => {
        const model = await parseToModel(LINKED);
        const svg = await renderSvg(model, { noLinks: true });
        // The only anchor left is the attribution mark's.
        const left = anchors(svg);
        expect(left).toHaveLength(1);
        expect(left[0]).toContain('href="https://nowline.io"');
        expect(svg).toContain('>Linked roadmap</text>');
        expect(svg).toContain('>Linked lane</text>');
        expect(svg).toContain('>Vendor contract</text>');
    });

    it('never turns a disallowed href into an <a>', async () => {
        const model = await parseToModel(LINKED);
        // Layout already drops a non-web link; put one back to test the
        // renderer's own guard.
        const bad = 'javascript:alert(1)';
        if (model.header.link) model.header.link.href = bad;
        const lane = model.swimlanes[0];
        if (lane.link) lane.link.href = bad;
        const note = model.footnotes.entries[0];
        if (note.link) note.link.href = bad;
        const svg = await renderSvg(model);
        expect(svg).not.toContain('javascript:');
        expect(anchors(svg)).toHaveLength(1);
        // Still drawn, just not live.
        expect(svg).toContain('>Linked lane</text><rect ');
    });
});

describe('entity owners', () => {
    it('draws the roadmap owner under the author, after a person glyph', async () => {
        const svg = await renderSvg(await parseToModel(OWNED));
        const header = layer(svg, 'header');
        const author = header.indexOf('>Planning</text>');
        const owner = header.indexOf('>Sam Chen</text>');
        expect(author).toBeGreaterThan(-1);
        expect(owner).toBeGreaterThan(author);
        expect(header.slice(author, owner)).toContain('<svg ');
    });

    it('draws group and parallel owners after the header title', async () => {
        const svg = await renderSvg(await parseToModel(OWNED));
        const group = layer(svg, 'group');
        expect(group.indexOf('>Discovery</text>')).toBeLessThan(group.indexOf('>Sam Chen</text>'));
        const parallel = layer(svg, 'parallel');
        expect(parallel.indexOf('>Launch</text>')).toBeLessThan(
            parallel.indexOf('>Platform Team</text>'),
        );
    });

    it('draws a container owner at regular weight under a bold style', async () => {
        const svg = await renderSvg(
            await parseToModel(`nowline v1

config

style loud
  weight: bold

roadmap r "R" start:2026-01-05 length:12w

person sam "Sam Chen"

swimlane s "S"
  group g "Discovery" style:loud owner:sam
    item a "A" duration:2w
`),
        );
        const group = layer(svg, 'group');
        expect(group).toMatch(/<text [^>]*font-weight="400"[^>]*>Sam Chen<\/text>/);
    });

    it('draws nothing new for a container without an owner', async () => {
        const svg = await renderSvg(
            await parseToModel(OWNED.replace(' owner:sam\n    item a', '\n    item a')),
        );
        const group = layer(svg, 'group');
        const groupEnd = group.indexOf('data-layer="item"');
        expect(group.slice(0, groupEnd)).not.toContain('<svg ');
    });
});

// A person's or team's `style:` where `owner:` draws it beyond an item's
// meta line and a lane tab: group and parallel headers, the roadmap header
// and footnote entries. The renderer draws the owner's `text`, `font`,
// `weight`, `italic` and `icon` over the header's own ink, and an unstyled
// file draws exactly as before.

import { describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { parseToModel } from './helpers.js';

function source(declarations: string, roadmapProps = 'owner:sam'): string {
    return `nowline v1

config

style bold-ink
  text: purple
  weight: bold

style mono-ink
  text: green
  font: mono
  italic: true
  icon: time

style bare
  text: blue
  icon: none

style hidden
  text: none

roadmap r "Owners" start:2026-01-05 length:12w author:"Office" ${roadmapProps}

${declarations}

swimlane s
  group g "Group" owner:sam
    item a duration:2w
  parallel p "Par" owner:core
    item b duration:2w
    item c duration:2w

footnote "Vendor" on:a owner:sam
  description "Waiting on the vendor."
`;
}

async function svgOf(declarations: string, roadmapProps?: string): Promise<string> {
    return renderSvg(await parseToModel(source(declarations, roadmapProps)));
}

const DECLS = 'person sam "Sam Chen" style:bold-ink\nteam core "Core Team" style:mono-ink';

/** Every `<text>` carrying `name`, with its attributes. */
function texts(svg: string, name: string): string[] {
    return [...svg.matchAll(new RegExp(`<text [^>]*>${name}</text>`, 'g'))].map((m) => m[0]);
}

describe('styled owner name', () => {
    it('inks and sets the name in the roadmap header, a group header and the footnote panel', async () => {
        const svg = await svgOf(DECLS);
        const sam = texts(svg, 'Sam Chen');
        // Roadmap header (11 px), group header (10 px), footnote entry (11 px).
        expect(sam).toHaveLength(3);
        for (const t of sam) {
            expect(t).toContain('fill="#8e24aa"');
            expect(t).toContain('font-weight="700"');
        }
        // The glyph takes the owner's colour too.
        expect(svg.match(/style="color:#8e24aa" aria-hidden="true"/g)).toHaveLength(3);
    });

    it("sets a team's font, italic and icon in a parallel header", async () => {
        const svg = await svgOf(DECLS);
        const [core] = texts(svg, 'Core Team');
        expect(core).toContain('fill="#43a047"');
        expect(core).toContain('font-style="italic"');
        expect(core).toContain('monospace');
        // `icon:time` swaps the people glyph for the clock.
        expect(svg).toContain('style="color:#43a047" aria-hidden="true"><line x1="10"');
    });

    it('drops the glyph and moves the name left under icon:none', async () => {
        const plain = await svgOf('person sam "Sam Chen"\nteam core "Core"');
        const bare = await svgOf('person sam "Sam Chen" style:bare\nteam core "Core"');
        expect(plain.match(/aria-hidden="true"/g)?.length).toBeGreaterThan(
            bare.match(/aria-hidden="true"/g)?.length ?? 0,
        );
        const x = (svg: string): number =>
            Number(/x="([\d.]+)"[^>]*>Sam Chen<\/text>/.exec(texts(svg, 'Sam Chen')[1])?.[1]);
        expect(x(bare)).toBeLessThan(x(plain));
        expect(texts(bare, 'Sam Chen')[1]).toContain('fill="#1e88e5"');
    });

    it('hides the name under text:none, on a header and in the panel', async () => {
        const svg = await svgOf('person sam "Sam Chen" style:hidden\nteam core "Core"');
        expect(texts(svg, 'Sam Chen')).toEqual([]);
    });

    it('draws an unstyled owner as it always did', async () => {
        const svg = await svgOf('person sam "Sam Chen"\nteam core "Core Team"');
        for (const t of texts(svg, 'Sam Chen')) {
            expect(t).not.toContain('#8e24aa');
            expect(t).not.toContain('font-weight="700"');
        }
        expect(svg).not.toContain('#8e24aa');
        expect(svg).not.toContain('monospace');
    });
});

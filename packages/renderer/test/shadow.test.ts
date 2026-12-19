// Shadows without SVG filters (specs/rendering.md § Shadows): a shadow is a few
// black copies of the shape in a `<g data-layer="shadow">` ahead of the shape's
// own group, and the shape names its shadow in `data-shadow`. No `<filter>` is
// emitted, so the png rasterizer never runs one per shape.

import { SHADOW_PARAMS } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { parseToModel } from './helpers.js';

function source(kind: string, extra = ''): string {
    return `nowline v1

config

default item shadow:${kind}${extra}
default anchor shadow:${kind}
default milestone shadow:${kind}

roadmap r "R" start:2026-01-05

anchor kick "Kick" date:2026-01-12
milestone ship "Ship" date:2026-02-23

footnote n1 "Note" on:[a]

swimlane s "Lane"
  item a "Alpha" duration:3w
`;
}

const render = async (kind: string, extra = ''): Promise<string> =>
    renderSvg(await parseToModel(source(kind, extra)));

/** The shadow groups, each as its list of copies' attribute strings. */
function shadowGroups(svg: string): string[][] {
    return [...svg.matchAll(/<g data-layer="shadow">(.*?)<\/g>/g)].map((m) =>
        [...m[1].matchAll(/<path ([^>]*)\/>/g)].map((p) => p[1]),
    );
}

/** The x and y of the item bar, the first `<rect>` that names its shadow. */
function barOrigin(svg: string): { x: number; y: number } {
    const rect = svg.match(/<rect data-shadow="[a-z]+" [^>]*>/)?.[0] ?? '';
    const attr = (name: string): number =>
        Number(rect.match(new RegExp(` ${name}="([^"]+)"`))?.[1]);
    return { x: attr('x'), y: attr('y') };
}

/** The first path coordinate pair after `M`, the start of a copy's top edge. */
function topEdge(copy: string): number {
    return Number(copy.match(/d="M[\d.]+ ([\d.]+) H/)?.[1]);
}

/** The group of a layer, with the shadow group right before it (if any). */
function layerWithShadow(svg: string, layer: string, id: string): string {
    const open = new RegExp(`<g [^>]*data-id="${id}"[^>]*data-layer="${layer}"[^>]*>`).exec(svg);
    expect(open, `${layer} ${id}`).not.toBeNull();
    const at = open?.index ?? 0;
    const shadow = svg.slice(0, at).match(/<g data-layer="shadow">(?:(?!<g )[\s\S])*<\/g>$/);
    return (shadow?.[0] ?? '') + (open?.[0] ?? '');
}

describe('no filters', () => {
    it.each(['none', 'subtle', 'soft', 'hard'])(
        'emits no <filter> or filter= under shadow:%s',
        async (kind) => {
            const svg = await render(kind);
            expect(svg).not.toContain('<filter');
            expect(svg).not.toContain('filter=');
            expect(svg).not.toContain('<fe');
        },
    );
});

describe('hard', () => {
    it('is one black copy 2 px down and right at the old opacity, then the shape naming it', async () => {
        const svg = await render('hard');
        const item = layerWithShadow(svg, 'item', 'a');
        const [copy] = shadowGroups(item)[0];
        expect(shadowGroups(item)[0]).toHaveLength(1);
        expect(copy).toContain(`fill-opacity="${SHADOW_PARAMS.hard.opacity}"`);
        // The copy is the bar's outer edge (half the 1 px stroke) moved by
        // (2, 2): its top edge is 1.5 px below the bar's top.
        expect(topEdge(copy)).toBe(barOrigin(svg).y + 1.5);
        expect(svg).toContain('<rect data-shadow="hard" ');
    });
});

describe('subtle', () => {
    it('is three stacked copies 1 px down, each grown a pixel more and fainter', async () => {
        const svg = await render('subtle');
        const copies = shadowGroups(layerWithShadow(svg, 'item', 'a'))[0];
        expect(copies).toHaveLength(3);
        // Outermost first: each top edge is the bar's, less the growth (0.5 for
        // the stroke, then 2, 1 and 0), plus the 1 px drop.
        const top = barOrigin(svg).y;
        expect(copies.map(topEdge)).toEqual([top - 2.5 + 1, top - 1.5 + 1, top - 0.5 + 1]);
        const opacities = copies.map((c) => Number(c.match(/fill-opacity="([^"]+)"/)?.[1]));
        expect(opacities).toEqual([0.03, 0.05, 0.06]);
        expect(svg).toContain('<rect data-shadow="subtle" ');
    });

    it('is the theme default for an item, a footnote panel and the header card', async () => {
        const svg = await renderSvg(
            await parseToModel(source('subtle').replace('default item shadow:subtle\n', '')),
        );
        expect(shadowGroups(layerWithShadow(svg, 'item', 'a'))[0]).toHaveLength(3);
        // The footnote panel and the header card each carry a shadow group
        // right before their own group.
        const endsInShadowGroup = (before: string): boolean =>
            /<g data-layer="shadow">(?:(?!<g )[\s\S])*<\/g>$/.test(before);
        expect(endsInShadowGroup(svg.slice(0, svg.indexOf('<g data-layer="footnotes">')))).toBe(
            true,
        );
        expect(endsInShadowGroup(svg.slice(0, svg.indexOf('<g data-id="nl-0-root-header"')))).toBe(
            true,
        );
    });
});

describe('soft', () => {
    it('draws exactly as subtle', async () => {
        expect(await render('soft')).toBe(await render('subtle'));
    });
});

describe('none', () => {
    it('draws no shadow and names none', async () => {
        const svg = await render('none');
        const item = layerWithShadow(svg, 'item', 'a');
        expect(item).not.toContain('data-layer="shadow"');
        // The bar, right after the item's group opens, names none.
        const at = svg.indexOf('<g data-id="a" data-layer="item">');
        expect(svg.slice(at, at + 100)).not.toContain('data-shadow');
        // Anchors and milestones carry no shadow either.
        expect(layerWithShadow(svg, 'anchor', 'kick')).not.toContain('data-layer="shadow"');
        expect(layerWithShadow(svg, 'milestone', 'ship')).not.toContain('data-layer="shadow"');
    });
});

describe('markers', () => {
    it('shadow the diamond of an anchor and a milestone, copies grown along the diagonals', async () => {
        const svg = await render('hard');
        for (const [layer, id] of [
            ['anchor', 'kick'],
            ['milestone', 'ship'],
        ] as const) {
            const part = layerWithShadow(svg, layer, id);
            expect(shadowGroups(part)[0]).toHaveLength(1);
            expect(part).toContain(`<g data-id="${id}" data-layer="${layer}">`);
            expect(svg).toMatch(
                new RegExp(
                    `<g data-id="${id}" data-layer="${layer}">(<title>[^<]*</title>)?<path d="[^"]*" data-shadow="hard"`,
                ),
            );
        }
    });
});

describe('a bar with no fill', () => {
    it('casts only its outline, as the filter did, not a filled copy under it', async () => {
        const svg = await renderSvg(
            await parseToModel(
                source('hard')
                    .replace('config\n', 'config\n\nstyle clear\n  bg: none\n  shadow: hard\n')
                    .replace(
                        'item a "Alpha" duration:3w',
                        'item a "Alpha" duration:3w style:clear',
                    ),
            ),
        );
        const copies = shadowGroups(layerWithShadow(svg, 'item', 'a'))[0];
        expect(copies).toHaveLength(1);
        expect(copies[0]).toContain('fill="none"');
        expect(copies[0]).toContain('stroke="#000"');
        expect(copies[0]).toContain('stroke-opacity="0.45"');
    });
});

describe("the shadow's own geometry", () => {
    it("is a ring (the shape's outline cut out), so an opaque bar is not painted twice", async () => {
        const copies = shadowGroups(layerWithShadow(await render('subtle'), 'item', 'a'))[0];
        for (const c of copies) {
            expect(c).toContain('fill-rule="evenodd"');
            // Two closed subpaths: the grown copy, then the hole.
            expect(c.match(/Z/g)).toHaveLength(2);
        }
    });
});

describe('a bar the window cuts', () => {
    it('casts no shadow past the cut, though its closed sides still do', async () => {
        const model = await parseToModel(
            `nowline v1

config

default item shadow:hard

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item long "Long" duration:8w
`,
            { today: new Date('2026-01-12T00:00:00Z'), until: new Date('2026-02-01T00:00:00Z') },
        );
        const cutX = model.cut?.right?.x ?? Number.NaN;
        expect(cutX).not.toBeNaN();
        const svg = await renderSvg(model);
        const copies = shadowGroups(layerWithShadow(svg, 'item', 'long'))[0];
        expect(copies).toHaveLength(1);
        // The copy's edges run to the cut and no further, where a closed bar's
        // would reach 2.5 px past its right edge.
        const horizontal = [...copies[0].matchAll(/H(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
        expect(Math.max(...horizontal)).toBeCloseTo(cutX, 1);
    });
});

describe('a bar with no fill that the window cuts', () => {
    it('casts its open outline, with no edge on the cut', async () => {
        const model = await parseToModel(
            `nowline v1

config

style clear
  bg: none
  shadow: hard

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item long "Long" duration:8w style:clear
`,
            { today: new Date('2026-01-12T00:00:00Z'), until: new Date('2026-02-01T00:00:00Z') },
        );
        const cutX = model.cut?.right?.x ?? Number.NaN;
        const copies = shadowGroups(layerWithShadow(await renderSvg(model), 'item', 'long'))[0];
        expect(copies).toHaveLength(1);
        expect(copies[0]).toContain('stroke="#000"');
        // Top, left and bottom only: no `V` run down the cut edge, and nothing past the cut.
        const d = copies[0].match(/d="([^"]*)"/)?.[1] ?? '';
        expect(d).not.toMatch(/Z/);
        const horizontal = [...d.matchAll(/H(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
        expect(Math.max(...horizontal)).toBeCloseTo(cutX, 1);
    });
});

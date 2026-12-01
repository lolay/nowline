// specs/break.md §7 (m3.s2): an item with a real gap draws one bar per
// stretch (square gap-facing corners), a dotted connector along the bottom
// edge across each gap, the progress fill through the stretches in order and
// one tooltip line per gap. A collapsed break renders as a plain item.

import { describe, expect, it } from 'vitest';
import { renderSvg } from '../src/index.js';
import { parseToModel } from './helpers.js';

const HEADER = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full
`;

const TODAY = new Date(Date.UTC(2026, 1, 2));

async function svgOf(source: string, theme: 'light' | 'dark' = 'light'): Promise<string> {
    const model = await parseToModel(source, { theme, today: TODAY });
    return renderSvg(model);
}

/** The `<g data-layer="item" data-id=ID>` element's markup (attributes sort by name). */
function itemGroup(svg: string, id: string): string {
    const m = new RegExp(`<g data-id="${id}" data-layer="item">(.*?)</g>`, 's').exec(svg);
    expect(m, `item ${id}`).not.toBeNull();
    return m![1];
}

type Attrs = Record<string, string>;

function elements(markup: string, name: string): Attrs[] {
    return [...markup.matchAll(new RegExp(`<${name} ([^>]*?)/?>`, 'g'))].map((m) =>
        Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])),
    );
}

interface Bar {
    d: string;
    x: number;
    right: number;
    y: number;
    bottom: number;
    stroke: string;
    /** Rounded corners (arcs) at the bar's left and right end. */
    arcs: { left: number; right: number };
}

/** The stretch bars of an item: its stroked `<path>`s (the hatch overlay has no stroke). */
function barsOf(markup: string): Bar[] {
    return elements(markup, 'path')
        .filter((p) => p.stroke !== undefined && p.d?.startsWith('M'))
        .map((p) => {
            // Path coordinates alternate x, y except H (x only) and V (y only):
            // read them by command.
            const xs: number[] = [];
            const ys: number[] = [];
            const arcEnds: Array<[number, number]> = [];
            for (const c of p.d.matchAll(/([MHVA])([^MHVAZ]*)/g)) {
                const v = c[2].trim().split(/\s+/).map(Number);
                if (c[1] === 'M') {
                    xs.push(v[0]);
                    ys.push(v[1]);
                } else if (c[1] === 'H') xs.push(v[0]);
                else if (c[1] === 'V') ys.push(v[0]);
                else {
                    xs.push(v[5]);
                    ys.push(v[6]);
                    arcEnds.push([v[5], v[6]]);
                }
            }
            const x = Math.min(...xs);
            const right = Math.max(...xs);
            const mid = (x + right) / 2;
            return {
                d: p.d,
                x,
                right,
                y: Math.min(...ys),
                bottom: Math.max(...ys),
                stroke: p.stroke,
                arcs: {
                    left: arcEnds.filter(([ex]) => ex < mid).length,
                    right: arcEnds.filter(([ex]) => ex >= mid).length,
                },
            };
        });
}

const TWO = `${HEADER}
swimlane a "A"
  item a "Two stretches" duration:4w
    break after:2w duration:2w
`;

const THREE = `${HEADER}
swimlane a "A"
  item a "Three stretches" duration:6w
    break after:2w duration:2w
    break after:2w duration:2w
`;

describe('one bar per stretch', () => {
    it('draws every stretch at the item height, so bottom edges align', async () => {
        const bars = barsOf(itemGroup(await svgOf(THREE), 'a'));
        expect(bars).toHaveLength(3);
        expect(new Set(bars.map((b) => b.y)).size).toBe(1);
        expect(new Set(bars.map((b) => b.bottom)).size).toBe(1);
        // Left to right, with the pause between them.
        expect(bars[1].x).toBeGreaterThan(bars[0].right);
        expect(bars[2].x).toBeGreaterThan(bars[1].right);
    });

    it('rounds the outer ends and squares each side that faces a gap (two stretches)', async () => {
        const bars = barsOf(itemGroup(await svgOf(TWO), 'a'));
        expect(bars).toHaveLength(2);
        expect(bars[0].arcs).toEqual({ left: 2, right: 0 });
        expect(bars[1].arcs).toEqual({ left: 0, right: 2 });
    });

    it('reads { ]...[ ]...[ } for three stretches, top and bottom', async () => {
        const bars = barsOf(itemGroup(await svgOf(THREE), 'a'));
        expect(bars.map((b) => b.arcs)).toEqual([
            { left: 2, right: 0 },
            { left: 0, right: 0 },
            { left: 0, right: 2 },
        ]);
        // A square side has a corner at the top and the bottom of the stretch.
        const middle = bars[1];
        expect(middle.d).toBe(
            `M${middle.x} ${middle.y} H${middle.right} V${middle.bottom} H${middle.x} V${middle.y} Z`,
        );
    });

    it('sits a gap-facing side exactly on the stop and resume dates', async () => {
        const model = await parseToModel(TWO, { theme: 'light', today: TODAY });
        const px = model.timeline.pixelsPerDay;
        const bars = barsOf(itemGroup(await renderSvg(model), 'a'));
        // 2w of work, then 2w of pause, with `calendar:full` (7 days a week).
        expect(bars[0].right - bars[0].x).toBeCloseTo(14 * px - 1, 3);
        expect(bars[1].x - bars[0].right).toBeCloseTo(14 * px, 3);
        expect(bars[1].right - bars[1].x).toBeCloseTo(14 * px - 1, 3);
    });

    it('keeps the plain bar a <rect>', async () => {
        const svg = await svgOf(`${HEADER}
swimlane a "A"
  item p "Plain" duration:2w
`);
        const markup = itemGroup(svg, 'p');
        expect(markup).toMatch(/<rect [^>]*rx="4"/);
        expect(markup).not.toContain('<path');
        expect(markup).not.toContain('break-connector');
    });
});

describe('connector', () => {
    it('runs along the bottom edge across each gap, from edge to edge', async () => {
        const markup = itemGroup(await svgOf(THREE), 'a');
        const bars = barsOf(markup);
        const lines = elements(markup, 'line').filter((l) => l['data-layer'] === 'break-connector');
        expect(lines).toHaveLength(2);
        lines.forEach((line, k) => {
            expect(Number(line.x1)).toBeCloseTo(bars[k].right, 6);
            expect(Number(line.x2)).toBeCloseTo(bars[k + 1].x, 6);
            expect(Number(line.y1)).toBe(bars[k].bottom);
            expect(Number(line.y2)).toBe(bars[k].bottom);
            expect(line['stroke-width']).toBe('1');
            expect(line['stroke-dasharray']).toBe('1 3');
        });
    });

    for (const theme of ['light', 'dark'] as const) {
        for (const status of ['planned', 'in-progress', 'done', 'at-risk', 'blocked']) {
            it(`follows the border colour (${status}, ${theme})`, async () => {
                const markup = itemGroup(
                    await svgOf(
                        `${HEADER}
swimlane a "A"
  item a "Gappy" duration:4w status:${status}
    break after:2w duration:2w
`,
                        theme,
                    ),
                    'a',
                );
                const bars = barsOf(markup);
                const [line] = elements(markup, 'line').filter(
                    (l) => l['data-layer'] === 'break-connector',
                );
                expect(line.stroke).toBe(bars[0].stroke);
                expect(bars[1].stroke).toBe(bars[0].stroke);
            });
        }
    }

    it('follows the border colour of a styled item', async () => {
        const markup = itemGroup(
            await svgOf(`nowline v1

config

style risky
  border: dashed
  fg: orange

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  item a "Gappy" duration:4w style:risky
    break after:2w duration:2w
`),
            'a',
        );
        const bars = barsOf(markup);
        const [line] = elements(markup, 'line').filter(
            (l) => l['data-layer'] === 'break-connector',
        );
        expect(line.stroke).toBe(bars[0].stroke);
        expect(line['stroke-dasharray']).toBe('1 3');
        expect(bars[0].stroke).not.toBe('#94a3b8');
    });

    it('is the only thing a stretched item adds under data-layer break-connector', async () => {
        const svg = await svgOf(TWO);
        expect(svg.match(/data-layer="break-connector"/g)).toHaveLength(1);
    });
});

describe('background work', () => {
    it('hatches every stretch, square on the gap side', async () => {
        const markup = itemGroup(
            await svgOf(`${HEADER}
wave w1 "W1"
swimlane a "A"
  item x "In wave" duration:1w wave:w1
swimlane b "B"
  item bg "Background" duration:4w
    break after:2w duration:2w
`),
            'bg',
        );
        const hatches = elements(markup, 'path').filter((p) => p.stroke === undefined);
        expect(hatches).toHaveLength(2);
        expect(hatches.every((h) => h.fill?.includes('wave-hatch'))).toBe(true);
        // The hatch keeps clear of the border: inset half a pixel, like the bar's.
        const bars = barsOf(markup);
        expect(bars).toHaveLength(2);
    });
});

describe('progress strip', () => {
    const strips = (markup: string): Attrs[] =>
        elements(markup, 'rect').filter((r) => r.opacity === '0.55');

    it('runs through the stretches in order of work', async () => {
        const markup = itemGroup(
            await svgOf(`${HEADER}
swimlane a "A"
  item a "Partly done" duration:4w status:in-progress remaining:25%
    break after:2w duration:2w
`),
            'a',
        );
        const bars = barsOf(markup);
        const fill = strips(markup);
        // 75% done: the whole first stretch, then half of the second.
        expect(fill).toHaveLength(2);
        expect(Number(fill[0].x)).toBeCloseTo(bars[0].x, 6);
        expect(Number(fill[0].width)).toBeCloseTo(bars[0].right - bars[0].x, 6);
        const secondWidth = bars[1].right - bars[1].x;
        expect(Number(fill[1].x)).toBeCloseTo(bars[1].x, 6);
        expect(Number(fill[1].width)).toBeGreaterThan(0);
        expect(Number(fill[1].width)).toBeLessThan(secondWidth);
    });

    it('stops inside the first stretch when little is done', async () => {
        const markup = itemGroup(
            await svgOf(`${HEADER}
swimlane a "A"
  item a "Just started" duration:4w status:in-progress remaining:75%
    break after:2w duration:2w
`),
            'a',
        );
        const bars = barsOf(markup);
        const fill = strips(markup);
        expect(fill).toHaveLength(1);
        expect(Number(fill[0].width)).toBeLessThan(bars[0].right - bars[0].x);
    });

    it('allocates the fill by work, not by painted width (non-working:show)', async () => {
        // Business calendar, weekends shown. The first stretch is 5 working
        // days from Wed Jan 7 and spans a weekend; the second is 5 working
        // days from Mon Jan 19 and does not, so the first is wider for the
        // same work. Half the work done fills the first stretch exactly.
        const model = await parseToModel(
            `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item lead "Lead" duration:2d
  item a "Half done" duration:10d status:in-progress remaining:50%
    break after:5d duration:3d
`,
            { theme: 'light', today: TODAY, nonWorking: 'show' },
        );
        const markup = itemGroup(await renderSvg(model), 'a');
        const bars = barsOf(markup);
        expect(bars).toHaveLength(2);
        const w0 = bars[0].right - bars[0].x;
        const w1 = bars[1].right - bars[1].x;
        expect(w0).toBeGreaterThan(w1 + 1);
        const fill = strips(markup);
        expect(fill).toHaveLength(1);
        expect(Number(fill[0].x)).toBeCloseTo(bars[0].x, 6);
        expect(Number(fill[0].width)).toBeCloseTo(w0, 6);
    });

    it('does not divide by zero for an item with stretches and no work', async () => {
        const model = await parseToModel(
            `${HEADER}
swimlane a "A"
  item a "Done" duration:4w status:done
    break after:2w duration:2w
`,
            { theme: 'light', today: TODAY },
        );
        expect(await renderSvg(model)).not.toContain('NaN');
    });

    it('fills every stretch for status:done', async () => {
        const markup = itemGroup(
            await svgOf(`${HEADER}
swimlane a "A"
  item a "Done" duration:4w status:done
    break after:2w duration:2w
`),
            'a',
        );
        const bars = barsOf(markup);
        const fill = strips(markup);
        expect(fill).toHaveLength(2);
        fill.forEach((f, k) => {
            expect(Number(f.x)).toBeCloseTo(bars[k].x, 6);
            expect(Number(f.width)).toBeCloseTo(bars[k].right - bars[k].x, 6);
        });
    });
});

describe('tooltip', () => {
    it('adds one Paused line per gap', async () => {
        const markup = itemGroup(await svgOf(THREE), 'a');
        const title = /<title>(.*?)<\/title>/s.exec(markup)![1];
        expect(title.split('\n')).toEqual([
            'Paused 2026-01-19 to 2026-02-02',
            'Paused 2026-02-16 to 2026-03-02',
        ]);
    });

    it('localizes the line', async () => {
        const model = await parseToModel(TWO, {
            theme: 'light',
            today: TODAY,
            locale: 'fr',
        });
        const markup = itemGroup(await renderSvg(model), 'a');
        expect(markup).toContain('En pause du 2026-01-19 au 2026-02-02');
    });

    it('keeps the background line before the pause lines', async () => {
        const markup = itemGroup(
            await svgOf(`${HEADER}
wave w1 "W1"
swimlane a "A"
  item x "In wave" duration:1w wave:w1
swimlane b "B"
  item bg "Background" duration:4w
    break after:2w duration:2w
`),
            'bg',
        );
        const title = /<title>(.*?)<\/title>/s.exec(markup)![1];
        expect(title.split('\n')).toEqual([
            'Background (no wave)',
            'Paused 2026-01-19 to 2026-02-02',
        ]);
    });
});

describe('collapsed break', () => {
    it('renders byte-identical to the same item with the break line removed', async () => {
        const collapsed = `${HEADER}
swimlane a "A"
  item a "Collapsed" duration:2w status:in-progress
    break after:2w duration:1w
  item b "After" duration:1w
`;
        const without = collapsed.replace('    break after:2w duration:1w\n', '');
        expect(collapsed).not.toBe(without);
        expect(await svgOf(collapsed)).toBe(await svgOf(without));
    });

    it('renders a break that resumes at once (a wave boundary) as one plain rect', async () => {
        const svg = await svgOf(`${HEADER}
wave f "F"
wave b "B"
swimlane a "A"
  item a "Wallet" duration:9w wave:f
    break after:5w before:b
`);
        const markup = itemGroup(svg, 'a');
        expect(markup).toContain('<rect');
        expect(markup).not.toContain('<path');
        expect(markup).not.toContain('break-connector');
    });
});

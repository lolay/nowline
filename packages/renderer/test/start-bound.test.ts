// A render started at a date, drawn (specs/render-from.md D6): the left cut
// line, bars, groups, parallels and regions open on the left, the progress
// strip measured from a bar's true start, an edge entering at the cut with
// its head, waves without their left boundary, and `data-cut` `left` and
// `both`. One assertion per drawn edge kind. The right-hand drawing is
// `cutoff.test.ts`'s; a render with no `from` is as it was.

import { type PositionedItem, type PositionedRoadmap, paginate } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { PAGE_BREAK_DASH, renderPageSvgs, renderSvg } from '../src/index.js';
import { parseFilesToModel, parseToModel } from './helpers.js';

const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const TODAY = day('2026-01-12');

const SOURCE = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane groups "Groups"
  group grp "Group" bracket:solid
    item inside "Inside" duration:5w

swimlane parallels "Parallels"
  parallel par "Par"
    item pa "PA" duration:6w
    item pb "PB" duration:2w

swimlane build "Build" capacity:2
  item first "First" duration:1w status:done
  item crossing "Crossing" duration:8w status:in-progress remaining:50% capacity:1
  item late "Late" duration:2w after:crossing

swimlane other "Other"
  item o1 "O1" duration:2w
  item o2 "O2" duration:3w after:o1
`;

/** A Monday inside the crossing bar's span, past the group's and parallel's starts. */
const FROM = '2026-02-02';

const EDGES = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "A" duration:2w
  item long "Long" duration:6w
  item t "T" duration:2w after:a after:long
`;

const WAVES = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave a "Alpha"
wave b "Beta"
wave c "Gamma"

swimlane s "S"
  item i1 "I1" duration:2w wave:a
  item i2 "I2" duration:3w wave:b
  item i3 "I3" duration:4w wave:c
`;

const REGION_FILES = {
    'ios.nowline': `nowline v1

roadmap ios-app "iOS" start:2026-01-05 scale:1w

swimlane ios
  item ios-offline duration:8w
`,
    'portfolio.nowline': `nowline v1

include "./ios.nowline" roadmap:isolate

roadmap portfolio "Portfolio" start:2026-01-05 scale:1w

swimlane platform
  item pf-api duration:10w
`,
};

type Attrs = Record<string, string>;

function elements(markup: string, name: string): Attrs[] {
    return [...markup.matchAll(new RegExp(`<${name} ([^>]*?)/?>`, 'g'))].map((m) =>
        Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])),
    );
}

/** The `<g ... data-layer=LAYER data-id=ID>` element's inner markup (no nested `g`). */
function group(svg: string, layer: string, id: string): string {
    const m = new RegExp(`<g [^>]*data-id="${id}"[^>]*data-layer="${layer}"[^>]*>(.*?)</g>`, 's');
    const hit = m.exec(svg);
    expect(hit, `${layer} ${id}`).not.toBeNull();
    return hit![1];
}

function groupTag(svg: string, layer: string, id: string): string {
    const m = new RegExp(`<g [^>]*data-id="${id}"[^>]*data-layer="${layer}"[^>]*>`).exec(svg);
    expect(m, `${layer} ${id}`).not.toBeNull();
    return m![0];
}

/** `n` as the renderer prints it: two decimals, trailing zeros dropped. */
const r2 = (n: number): number => Math.round(n * 100) / 100;

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const find = (
        children: PositionedRoadmap['swimlanes'][number]['children'],
    ): PositionedItem | undefined => {
        for (const c of children) {
            if (c.kind === 'item') {
                if (c.id === id) return c;
            } else {
                const hit = find(c.children);
                if (hit) return hit;
            }
        }
        return undefined;
    };
    for (const lane of model.swimlanes) {
        const hit = find(lane.children);
        if (hit) return hit;
    }
    throw new Error(`no item ${id}`);
}

async function fromModel(
    source = SOURCE,
    from = FROM,
    until?: string,
): Promise<{ model: PositionedRoadmap; svg: string; x: number }> {
    const model = await parseToModel(source, {
        today: TODAY,
        from: day(from),
        ...(until ? { until: day(until) } : {}),
    });
    expect(model.cut?.left).toBeDefined();
    return { model, svg: await renderSvg(model), x: model.cut!.left!.x };
}

describe('the left cut line', () => {
    it('is one dashed line at the axis start, the right line style, data-cut="left"', async () => {
        const { model, svg, x } = await fromModel();
        const lines = elements(svg, 'line').filter((l) => l['data-layer'] === 'cut');
        expect(lines).toHaveLength(1);
        const [line] = lines;
        expect(line['data-cut']).toBe('left');
        expect(Number(line.x1)).toBeCloseTo(x, 1);
        expect(line.x2).toBe(line.x1);
        expect(line['stroke-dasharray']).toBe(PAGE_BREAK_DASH);
        expect(line['stroke-width']).toBe('1');
        const t = model.timeline;
        expect(Number(line.y1)).toBeCloseTo(t.tickPanelY, 1);
        expect(Number(line.y2)).toBeCloseTo(t.box.y + t.box.height, 1);
    });

    it('is drawn under the bars, so a caption beside it is not struck through', async () => {
        const { svg } = await fromModel();
        expect(svg.indexOf('data-layer="cut"')).toBeLessThan(svg.indexOf('data-layer="item"'));
    });

    it('with both bounds, the two lines start and end at the same y', async () => {
        const { model, svg } = await fromModel(SOURCE, FROM, '2026-02-23');
        const lines = elements(svg, 'line').filter((l) => l['data-layer'] === 'cut');
        expect(lines).toHaveLength(2);
        const left = lines.find((l) => l['data-cut'] === 'left')!;
        const right = lines.find((l) => l['data-cut'] === undefined)!;
        expect(Number(left.x1)).toBeCloseTo(model.cut!.left!.x, 1);
        expect(Number(right.x1)).toBeCloseTo(model.cut!.right!.x, 1);
        expect(Number(left.x1)).toBeLessThan(Number(right.x1));
        expect(left.y1).toBe(right.y1);
        expect(left.y2).toBe(right.y2);
        expect(left['stroke-dasharray']).toBe(right['stroke-dasharray']);
        expect(left.stroke).toBe(right.stroke);
    });

    it('is drawn on every page of a paged export, within the page', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY, from: day(FROM) });
        const plan = paginate(model, { pageHeightPx: 300 });
        expect(plan.pages.length).toBeGreaterThan(1);
        const svgs = await renderPageSvgs(model, plan);
        for (const svg of svgs) {
            const lines = elements(svg, 'line').filter((l) => l['data-layer'] === 'cut');
            expect(lines).toHaveLength(1);
            expect(lines[0]['data-cut']).toBe('left');
            expect(Number(lines[0].x1)).toBeCloseTo(model.cut!.left!.x, 1);
            const height = Number(/<svg [^>]*height="([\d.]+)"/.exec(svg)![1]);
            expect(Number(lines[0].y2)).toBeLessThanOrEqual(height);
            expect(Number(lines[0].y2)).toBeGreaterThan(Number(lines[0].y1));
        }
    });

    it('is not drawn when from is on or before the natural start', async () => {
        const plain = await renderSvg(await parseToModel(SOURCE, { today: TODAY }));
        const model = await parseToModel(SOURCE, { today: TODAY, from: day('2026-01-05') });
        expect(model.cut).toBeUndefined();
        const svg = await renderSvg(model);
        expect(svg).toBe(plain);
        expect(svg).not.toMatch(/data-cut|data-layer="cut"/);
    });
});

describe('bars', () => {
    it('open on the left: square left corners, no left stroke, data-cut="left"', async () => {
        const { model, svg, x } = await fromModel();
        expect(groupTag(svg, 'item', 'crossing')).toContain('data-cut="left"');
        const bar = item(model, 'crossing');
        expect(bar.box.x).toBeCloseTo(x, 1);
        const paths = elements(group(svg, 'item', 'crossing'), 'path');
        const fill = paths.find((p) => p.stroke === 'none');
        const stroke = paths.find((p) => p.fill === 'none');
        expect(fill, 'fill path').toBeDefined();
        expect(stroke, 'stroke path').toBeDefined();
        const arcs = (d: string): string[] => d.match(/A[^A-Z]*/g) ?? [];
        // The fill reaches the cut with square left corners: two arcs, both on the right.
        expect(fill!.d.startsWith(`M${r2(x)} `)).toBe(true);
        expect(arcs(fill!.d)).toHaveLength(2);
        // The stroke runs top, right and bottom to the cut and never closes the left side.
        expect(stroke!.d).not.toContain('Z');
        expect(stroke!.d.startsWith(`M${r2(x)} `)).toBe(true);
        expect(stroke!.d.trim().endsWith(`H${r2(x)}`)).toBe(true);
        expect(arcs(stroke!.d)).toHaveLength(2);
        expect(stroke!.stroke).not.toBe('none');
        // No <rect> frame: the closed rectangle would stroke the left side.
        expect(
            elements(group(svg, 'item', 'crossing'), 'rect').filter((r) => r.rx !== undefined),
        ).toHaveLength(0);
    });

    it('leave a whole bar alone: a rounded rect, no data-cut', async () => {
        const { svg } = await fromModel();
        expect(groupTag(svg, 'item', 'late')).not.toContain('data-cut');
        expect(elements(group(svg, 'item', 'late'), 'rect').some((r) => r.rx)).toBe(true);
    });

    it('measure the progress strip from the bar true start, then clip it at the cut', async () => {
        const { model, svg, x } = await fromModel();
        const bar = item(model, 'crossing');
        if (!bar.cutLeft) throw new Error('not a left-cut bar');
        // The bar started before the cut: its box starts at the cut, its truth before.
        expect(bar.cutLeft.x!).toBeLessThan(x);
        const strip = elements(group(svg, 'item', 'crossing'), 'rect').find(
            (r) => r.opacity === '0.55',
        );
        expect(strip).toBeDefined();
        const trueEnd = bar.cutLeft.x! + bar.cutLeft.width * bar.progressFraction;
        // Half of an 8 week bar from Jan 12 is done by Feb 9, past the cut: the visible part
        // is the strip from the cut to there, not half of the visible part.
        expect(Number(strip!.x)).toBeCloseTo(x, 1);
        expect(Number(strip!.x) + Number(strip!.width)).toBeCloseTo(trueEnd, 1);
        expect(Number(strip!.width)).not.toBeCloseTo(bar.box.width * bar.progressFraction, 0);
    });

    it('draw no strip when the done part is wholly hidden', async () => {
        const { model, svg } = await fromModel(SOURCE, '2026-03-02');
        const bar = item(model, 'crossing');
        expect(bar.cutLeft).toBeDefined();
        const strip = elements(group(svg, 'item', 'crossing'), 'rect').find(
            (r) => r.opacity === '0.55',
        );
        expect(strip).toBeUndefined();
    });

    it('a bar across both bounds is open on both sides: top and bottom only, data-cut="both"', async () => {
        const { model, svg } = await fromModel(SOURCE, FROM, '2026-02-23');
        const bar = item(model, 'crossing');
        expect(bar.cutLeft).toBeDefined();
        expect(bar.cutRight).toBeDefined();
        expect(groupTag(svg, 'item', 'crossing')).toContain('data-cut="both"');
        const paths = elements(group(svg, 'item', 'crossing'), 'path');
        const fill = paths.find((p) => p.stroke === 'none')!;
        const stroke = paths.find((p) => p.fill === 'none')!;
        const left = r2(bar.box.x);
        const right = r2(bar.box.x + bar.box.width);
        // Square on both sides: no arc anywhere.
        expect(fill.d).not.toContain('A');
        expect(stroke.d).not.toContain('A');
        expect(stroke.d).not.toContain('V');
        expect(stroke.d).not.toContain('Z');
        // Two lines, each from the cut to the cut.
        expect(stroke.d).toMatch(
            new RegExp(`^M${left} [\\d.]+ H${right} M${left} [\\d.]+ H${right}$`),
        );
        // The strip is still measured from the true start.
        const strip = elements(group(svg, 'item', 'crossing'), 'rect').find(
            (r) => r.opacity === '0.55',
        )!;
        expect(Number(strip.x)).toBeCloseTo(bar.box.x, 1);
        expect(Number(strip.x) + Number(strip.width)).toBeLessThanOrEqual(
            bar.box.x + bar.box.width + 0.01,
        );
    });

    it('open the red before: tail at the cut', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

milestone cap "Cap" date:2026-01-19

swimlane s "S"
  item late "Late" duration:6w before:cap
`;
        const { model, svg, x } = await fromModel(source);
        const bar = item(model, 'late');
        expect(bar.overflowBox).toBeDefined();
        expect(bar.overflowBox!.x).toBeCloseTo(x, 1);
        const inner = group(svg, 'item', 'late');
        // The tail is an open path: its fill has no stroke, its stroke has no left side.
        const tail = elements(inner, 'path')
            .filter((p) => p.d?.includes(`M${r2(x)} `))
            .pop();
        expect(tail, 'tail stroke').toBeDefined();
        expect(
            elements(inner, 'rect').filter((r) => r.stroke && r.stroke !== 'none' && !r.rx),
        ).toHaveLength(0);
    });

    it('open the first stretch of a bar with a gap', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item gap "Gap" duration:6w
    break after:1w duration:1w
`;
        const { model, svg, x } = await fromModel(source, '2026-01-08');
        const bar = item(model, 'gap');
        if (!bar.cutLeft || !bar.stretches) throw new Error('expected a cut bar with stretches');
        expect(bar.stretches[0].x).toBeCloseTo(x, 1);
        const paths = elements(group(svg, 'item', 'gap'), 'path').filter(
            (p) => p.stroke === 'none' || p.fill === 'none',
        );
        // The first stretch opens at the cut (an open stroke starting there, no Z);
        // the last is whole (a closed path).
        const open = paths.filter((p) => p.fill === 'none' && !p.d.includes('Z'));
        expect(open.length).toBeGreaterThan(0);
        expect(open[0].d.trim().endsWith(`H${r2(x)}`)).toBe(true);
        expect(paths.some((p) => p.d.endsWith('Z') && p.fill !== 'none')).toBe(true);
        expect(groupTag(svg, 'item', 'gap')).toContain('data-cut="left"');
    });
});

describe('containers and lanes', () => {
    it('a cut group and parallel are open on the left: body to the cut, bracket without its hook', async () => {
        const { svg, x } = await fromModel();
        for (const [layer, id] of [
            ['group', 'grp'],
            ['parallel', 'par'],
        ] as const) {
            expect(groupTag(svg, layer, id)).toContain('data-cut="left"');
            const inner = group(svg, layer, id);
            const body = elements(inner, 'path').find((p) => p.stroke === 'none');
            expect(body, `${id} body`).toBeDefined();
            expect(body!.d).toContain(`M${r2(x)} `);
            // The bracket starts at the cut on its line and has no left hook: its first
            // move is not followed by a vertical run.
            const bracket = elements(inner, 'path').find((p) => p.fill === 'none' && p.stroke);
            expect(bracket!.d.startsWith(`M${r2(x)} `)).toBe(true);
            expect(bracket!.d).toMatch(/^M[\d.]+ [\d.]+ H/);
        }
    });

    it('a cut container keeps its title at the cut', async () => {
        const { model, svg, x } = await fromModel();
        const lane = model.swimlanes[0];
        const grp = lane.children.find((c) => c.kind === 'group');
        if (grp?.kind !== 'group') throw new Error('no group');
        expect(grp.box.x).toBeCloseTo(x, 1);
        const title = elements(group(svg, 'group', 'grp'), 'text').find(
            (t) => t['font-weight'] === '600',
        );
        expect(title).toBeDefined();
        expect(Number(title!.x)).toBeGreaterThanOrEqual(x);
        expect(Number(title!.x)).toBeLessThan(x + 20);
    });

    it('a cut group and parallel across both bounds are open on both sides', async () => {
        const { svg } = await fromModel(SOURCE, '2026-01-14', '2026-01-28');
        for (const [layer, id] of [
            ['group', 'grp'],
            ['parallel', 'par'],
        ] as const) {
            expect(groupTag(svg, layer, id)).toContain('data-cut="both"');
            const bracket = elements(group(svg, layer, id), 'path').find(
                (p) => p.fill === 'none' && p.stroke,
            );
            expect(bracket!.d).toMatch(/^M[\d.]+ [\d.]+ H[\d.]+$/);
        }
    });

    it('a lane keeps its band and its utilization is clipped at the cut', async () => {
        const { model, svg, x } = await fromModel();
        const lane = model.swimlanes.find((l) => l.id === 'build')!;
        expect(lane.cutLeft).toBe(true);
        expect(lane.utilization?.segments.length ?? 0).toBeGreaterThan(0);
        // The band is whole on the left: it holds the lane tab, left of the axis.
        const band = group(svg, 'swimlane-bg', 'build');
        expect(elements(band, 'rect').length).toBeGreaterThan(0);
        const bars = elements(group(svg, 'lane-utilization', 'build'), 'rect');
        expect(bars.length).toBeGreaterThan(0);
        for (const b of bars) expect(Number(b.x)).toBeGreaterThanOrEqual(x - 0.01);
        expect(Number(bars[0].x)).toBeCloseTo(x, 1);
        // The tab stays left of the axis.
        expect(lane.tab!.tabX + lane.tab!.tabW).toBeLessThan(x);
    });
});

describe('edges', () => {
    it('an edge from before the cut enters at it with its head, data-cut="left"', async () => {
        const model = await parseToModel(EDGES, { today: TODAY, from: day('2026-01-26') });
        const x = model.cut!.left!.x;
        const edge = model.edges.find((e) => e.toId === 't' && e.fromId === 'a');
        if (!edge) throw new Error('the edge from a to t was left out');
        expect(edge.head).not.toBe('none');
        expect(edge.waypoints[0].x).toBeCloseTo(x, 1);
        const svg = await renderSvg(model);
        const entering = [
            ...svg.matchAll(/<g data-cut="left" data-layer="dependency">(.*?)<\/g>/gs),
        ];
        expect(entering).toHaveLength(1);
        // The arrowhead is drawn: a filled head path (or dot) after the leg.
        const head = elements(entering[0][1], 'path').find(
            (p) => p.fill !== 'none' && p.d?.endsWith('z'),
        );
        expect(head, 'arrowhead').toBeDefined();
        const start = /^M([\d.]+) /.exec(elements(entering[0][1], 'path')[0].d)![1];
        expect(Number(start)).toBeCloseTo(x, 1);
        // No stub: the head is kept.
        expect(svg).not.toContain('edge-stub');
    });

    it('an entering edge the right cut also ends is a headless stub, data-cut="both"', async () => {
        // layout drops an edge to a target past `until` when `from` is also set
        // (m1.s3 report), so the model is built by hand: the entering edge of
        // `a` to `t`, as the right cut would end it.
        const model = await parseToModel(EDGES, { today: TODAY, from: day('2026-01-26') });
        const edge = model.edges.find((e) => e.fromId === 'a' && e.toId === 't');
        if (!edge) throw new Error('no edge from a to t');
        edge.head = 'none';
        model.cut!.right = {
            x: edge.waypoints[edge.waypoints.length - 1].x,
            date: day('2026-02-15'),
            naturalEndDate: day('2026-04-01'),
        };
        const svg = await renderSvg(model);
        const both = /<g data-cut="both" data-layer="edge-stub">(.*?)<\/g>/s.exec(svg);
        expect(both).not.toBeNull();
        expect(both![1]).not.toContain('<circle');
        for (const p of elements(both![1], 'path')) expect(p.fill).toBe('none');
        expect(/^M([\d.]+) /.exec(elements(both![1], 'path')[0].d)![1]).toBe(
            String(r2(model.cut!.left!.x)),
        );
    });
});

describe('waves and regions', () => {
    it('a cut wave has no left boundary line and its cell starts at the cut', async () => {
        const model = await parseToModel(WAVES, { today: TODAY, from: day('2026-02-02') });
        const cutX = model.cut!.left!.x;
        const cutWave = model.waves!.find((w) => w.cutLeft);
        expect(cutWave).toBeDefined();
        const svg = await renderSvg(model);
        const boundaryLines = svg.match(/<g data-layer="wave-boundary">(.*?)<\/g>/s)?.[1] ?? '';
        for (const l of elements(boundaryLines, 'line')) {
            expect(Number(l.x1)).toBeGreaterThan(cutX + 0.5);
        }
        expect(cutWave!.strip.cell!.x).toBeGreaterThanOrEqual(cutX - 0.01);
        expect(cutWave!.columnBox.x).toBeCloseTo(cutX, 1);
        expect(svg).toContain(`data-cut="left" data-id="${cutWave!.id}"`);
        // The label sits in the visible part of the cell.
        const draw = cutWave!.strip.labelDraw;
        if (draw) {
            expect(draw.x).toBeGreaterThanOrEqual(cutWave!.strip.cell!.x);
            expect(draw.x).toBeLessThanOrEqual(cutWave!.strip.cell!.x + cutWave!.strip.cell!.width);
        }
    });

    it('a wave across both bounds is data-cut="both"', async () => {
        const model = await parseToModel(WAVES, {
            today: TODAY,
            from: day('2026-01-26'),
            until: day('2026-02-04'),
        });
        const both = model.waves!.find((w) => w.cutLeft && w.cutRight);
        expect(both).toBeDefined();
        const svg = await renderSvg(model);
        expect(svg).toContain(`data-cut="both" data-id="${both!.id}"`);
    });

    it('an include region is kept whole on the left, as a lane is', async () => {
        const full = await parseFilesToModel(REGION_FILES, 'portfolio.nowline', { today: TODAY });
        const model = await parseFilesToModel(REGION_FILES, 'portfolio.nowline', {
            today: TODAY,
            from: day('2026-02-02'),
        });
        const region = model.includes[0];
        expect(region.cutLeft).toBeUndefined();
        expect(region.box.x).toBe(full.includes[0].box.x);
        const svg = await renderSvg(model);
        expect(svg).not.toContain('data-cut="left" data-layer="include"');
        // Its tab and file chip stay left of the axis, inside the canvas.
        const at = svg.indexOf('data-layer="include"');
        expect(at).toBeGreaterThanOrEqual(0);
        for (const r of elements(svg.slice(at), 'rect')) {
            if (r.x === undefined || r.width === undefined) continue;
            expect(Number(r.x) + Number(r.width)).toBeLessThanOrEqual(model.width + 0.01);
        }
    });

    it('a region across both bounds is open on the right only', async () => {
        const model = await parseFilesToModel(REGION_FILES, 'portfolio.nowline', {
            today: TODAY,
            from: day('2026-01-19'),
            until: day('2026-02-09'),
        });
        const region = model.includes[0];
        expect(region.cutLeft).toBeUndefined();
        expect(region.cutRight).toBe(true);
        const svg = await renderSvg(model);
        expect(svg).toContain('<g data-cut="right" data-layer="include">');
        expect(svg).not.toContain('data-cut="both" data-layer="include"');
    });
});

describe('a sliver at either cut (Q1)', () => {
    const SLIVER = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item big "Build the platform and its release tooling" duration:6w
`;

    it('on a left cut the caption spills right of the sliver, in full', async () => {
        // 3 days of a 6 week bar are left: too narrow for its caption. The
        // `length:` gives the row room past the bar: a left spill must end
        // within the overhang budget past the uncut axis's end.
        const roomy = SLIVER.replace('calendar:full', 'calendar:full length:12w');
        const { model, svg } = await fromModel(roomy, '2026-02-13');
        const bar = item(model, 'big');
        expect(bar.cutLeft).toBeDefined();
        expect(bar.textSpills).toBe(true);
        const barRight = bar.box.x + bar.box.width;
        const texts = elements(group(svg, 'item', 'big'), 'text');
        const title = texts.find((t) => t['font-weight'] !== undefined);
        expect(title).toBeDefined();
        for (const t of texts) expect(Number(t.x)).toBeGreaterThan(barRight);
        expect(bar.titleTruncated).not.toBe(true);
    });

    it('on a right cut a caption that fits the overhang budget spills past the cut line, whole', async () => {
        const short = SLIVER.replace('Build the platform and its release tooling', 'Build tooling');
        const model = await parseToModel(short, { today: TODAY, until: day('2026-01-07') });
        const bar = item(model, 'big');
        expect(bar.cutRight).toBeDefined();
        expect(bar.textSpills).toBe(true);
        expect(bar.captionCut).toBeUndefined();
        const svg = await renderSvg(model);
        expect(svg).not.toContain('caption-clip');
        const texts = elements(group(svg, 'item', 'big'), 'text');
        for (const t of texts) expect(Number(t.x)).toBeGreaterThan(model.cut!.right!.x);
    });

    it('on a right cut a caption past the budget is clipped at the cut line, never ellipsized', async () => {
        const model = await parseToModel(SLIVER, { today: TODAY, until: day('2026-01-07') });
        const bar = item(model, 'big');
        expect(bar.cutRight).toBeDefined();
        expect(bar.captionCut?.toX).toBeCloseTo(model.cut!.right!.x, 6);
        const svg = await renderSvg(model);
        // The caption group is clipped by a rect that ends at the cut line,
        // and the title keeps its full text in the file.
        const clip = /<g clip-path="url\(#([^)]+)\)" data-layer="caption-clip">(.*?)<\/g>/s.exec(
            svg,
        );
        expect(clip).not.toBeNull();
        const rect = elements(clip![2], 'rect')[0];
        expect(Number(rect.x) + Number(rect.width)).toBeCloseTo(model.cut!.right!.x, 1);
        expect(clip![2]).toContain(`<clipPath id="${clip![1]}">`);
        expect(clip![2]).toContain('release tooling');
        expect(clip![2]).not.toContain('…');
    });

    it('on a left cut a caption with no room is clipped at the cut line, drawn where the full render draws it', async () => {
        // The bar sits tight against the next one, so the caption can't spill.
        const tight = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item big "Build the platform and its release tooling" duration:6w
  item next "Next" duration:2w
`;
        const model = await parseToModel(tight, { today: TODAY, from: day('2026-02-09') });
        const bar = item(model, 'big');
        expect(bar.cutLeft).toBeDefined();
        expect(bar.textSpills).toBe(false);
        const cutX = model.cut!.left!.x;
        expect(bar.captionCut?.fromX).toBeCloseTo(cutX, 6);
        const svg = await renderSvg(model);
        const clip = /<g clip-path="url\(#([^)]+)\)" data-layer="caption-clip">(.*?)<\/g>/s.exec(
            svg,
        );
        expect(clip).not.toBeNull();
        expect(Number(elements(clip![2], 'rect')[0].x)).toBeCloseTo(cutX, 1);
        // The text starts left of the cut, where the full render puts it.
        const title = elements(clip![2], 'text').find((t) => t['font-weight'] === '600');
        expect(Number(title?.x)).toBeLessThan(cutX);
    });

    it('a break gap the start bound lands in is drawn as a dotted line from the cut, on a closed bar', async () => {
        const gap = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item paused "Paused work" duration:8w
    break after:2w duration:3w
`;
        const model = await parseToModel(gap, { today: TODAY, from: day('2026-01-26') });
        const bar = item(model, 'paused');
        expect(bar.leadGapFromX).toBeCloseTo(model.cut!.left!.x, 6);
        const svg = await renderSvg(model);
        const lines = elements(group(svg, 'item', 'paused'), 'line').filter(
            (l) => l['data-layer'] === 'break-connector',
        );
        expect(lines).toHaveLength(1);
        expect(Number(lines[0].x1)).toBeCloseTo(model.cut!.left!.x, 1);
        expect(Number(lines[0].x2)).toBeCloseTo(bar.box.x, 1);
        // The bar starts after the gap: it is not open at the cut.
        expect(groupTag(svg, 'item', 'paused')).not.toContain('data-cut="left"');
    });
});

describe('with no left cut on the model', () => {
    it('renders as before: no left line, no open-left shapes', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY, until: day('2026-02-23') });
        const svg = await renderSvg(model);
        expect(svg).not.toMatch(/data-cut="(left|both)"/);
        expect(elements(svg, 'line').filter((l) => l['data-layer'] === 'cut')).toHaveLength(1);
    });
});

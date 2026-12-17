// A render stopped at a date, drawn (specs/render-cutoff.md D4): the one cut
// line, bars, groups, parallels and lanes open on the right, edge stubs
// without a head, waves without their right boundary, and `data-cut`. With
// no cut on the model every render is as it was.

import { type PagePlan, paginate } from '@nowline/layout';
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

swimlane build "Build"
  item first "First" duration:1w status:done
  item crossing "Crossing" duration:8w status:in-progress remaining:50%
  item late "Late" duration:2w after:crossing

swimlane other "Other"
  item o1 "O1" duration:2w
  item o2 "O2" duration:3w after:o1
`;

const UNTIL = '2026-02-01';

const EDGES = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item a "A" duration:2w
  item long "Long" duration:6w
  item t "T" duration:2w after:a after:long
`;

async function cutSvg(source = SOURCE, until = UNTIL): Promise<{ svg: string; x: number }> {
    const model = await parseToModel(source, { today: TODAY, until: day(until) });
    expect(model.cut).toBeDefined();
    return { svg: await renderSvg(model), x: model.cut!.right!.x };
}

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

/** The include layer's own region paths: what precedes its first nested group. */
function includeHead(svg: string): string {
    const at = svg.indexOf('<g data-cut="right" data-layer="include">');
    expect(at).toBeGreaterThanOrEqual(0);
    const body = svg.slice(at);
    return body.slice(0, body.indexOf('<g ', 5) > 0 ? body.indexOf('<g ', 5) : body.length);
}

describe('the cut line', () => {
    it('is one dashed line at cut.x, the full chart height', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY, until: day(UNTIL) });
        const svg = await renderSvg(model);
        const lines = elements(svg, 'line').filter((l) => l['data-layer'] === 'cut');
        expect(lines).toHaveLength(1);
        const [line] = lines;
        const t = model.timeline;
        expect(Number(line.x1)).toBeCloseTo(model.cut!.right!.x, 1);
        expect(line.x2).toBe(line.x1);
        expect(line['stroke-dasharray']).toBe(PAGE_BREAK_DASH);
        expect(Number(line.y1)).toBeCloseTo(t.tickPanelY, 1);
        expect(Number(line.y2)).toBeCloseTo(t.box.y + t.box.height, 1);
    });

    it('is drawn under the bars, so a caption over it is not struck through', async () => {
        const { svg } = await cutSvg();
        expect(svg.indexOf('data-layer="cut"')).toBeLessThan(svg.indexOf('data-layer="item"'));
    });

    it('is not drawn without a cut', async () => {
        const svg = await renderSvg(await parseToModel(SOURCE, { today: TODAY }));
        expect(svg).not.toContain('data-layer="cut"');
        expect(svg).not.toContain('data-cut');
    });
});

describe('bars', () => {
    it('open on the right: square right corners, no right stroke, data-cut', async () => {
        const { svg, x } = await cutSvg();
        expect(groupTag(svg, 'item', 'crossing')).toContain('data-cut="right"');
        const inner = group(svg, 'item', 'crossing');
        const paths = elements(inner, 'path');
        const fill = paths.find((p) => p.stroke === 'none');
        const stroke = paths.find((p) => p.fill === 'none');
        expect(fill, 'fill path').toBeDefined();
        expect(stroke, 'stroke path').toBeDefined();
        // The fill reaches the cut with square right corners (no arc there).
        const fillD = fill!.d;
        expect(fillD.startsWith(`M${Math.round(x * 100) / 100} `)).toBe(true);
        // The stroke runs top, left, bottom and never closes the right side.
        expect(stroke!.d).not.toContain('Z');
        expect(stroke!.d.trim().endsWith(`H${Math.round(x * 100) / 100}`)).toBe(true);
        // The left side keeps its rounded corners and stroke.
        expect(stroke!.d).toContain(' A');
        expect(stroke!.stroke).not.toBe('none');
        // No <rect> frame: the closed rectangle would stroke the right side.
        expect(elements(inner, 'rect').filter((r) => r.rx !== undefined)).toHaveLength(0);
    });

    it('leave a whole bar alone: a rounded rect, no data-cut', async () => {
        const { svg } = await cutSvg();
        expect(groupTag(svg, 'item', 'first')).not.toContain('data-cut');
        expect(elements(group(svg, 'item', 'first'), 'rect').some((r) => r.rx)).toBe(true);
    });

    it('measure the progress strip against the bar before the cut, then clip it', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY, until: day(UNTIL) });
        const item = model.swimlanes[2].children.find((c) => c.id === 'crossing');
        if (item?.kind !== 'item' || !item.cutRight) throw new Error('not a cut bar');
        const svg = await renderSvg(model);
        const strip = elements(group(svg, 'item', 'crossing'), 'rect').find(
            (r) => r.opacity === '0.55',
        );
        expect(strip).toBeDefined();
        const expected = Math.min(item.box.width, item.cutRight.width * item.progressFraction);
        expect(Number(strip!.width)).toBeCloseTo(expected, 1);
        expect(Number(strip!.x) + Number(strip!.width)).toBeLessThanOrEqual(
            item.box.x + item.box.width + 0.01,
        );
    });

    it('open the last stretch of a bar with a gap', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item gap "Gap" duration:6w
    break after:1w duration:1w
`;
        const model = await parseToModel(source, { today: TODAY, until: day('2026-01-26') });
        const bar = model.swimlanes[0].children.find((c) => c.id === 'gap');
        if (bar?.kind !== 'item' || !bar.cutRight?.stretches) {
            throw new Error('expected a cut bar with stretches');
        }
        const svg = await renderSvg(model);
        const inner = group(svg, 'item', 'gap');
        const paths = elements(inner, 'path').filter(
            (p) => p.stroke === 'none' || p.fill === 'none',
        );
        // The first stretch is whole (closed path); the last is open.
        const open = paths.filter((p) => p.fill === 'none' && !p.d.includes('Z'));
        expect(open.length).toBeGreaterThan(0);
        const last = bar.stretches![bar.stretches!.length - 1];
        expect(
            open[open.length - 1].d
                .trim()
                .endsWith(`H${Math.round((last.x + last.width) * 100) / 100}`),
        ).toBe(true);
        expect(groupTag(svg, 'item', 'gap')).toContain('data-cut="right"');
    });
});

describe('a break gap the end bound lands in', () => {
    const GAP = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane s "S"
  item paused "Paused work" duration:8w
    break after:2w duration:3w
`;

    it('draws the last stretch closed and a dotted line from it to the cut', async () => {
        const model = await parseToModel(GAP, { today: TODAY, until: day('2026-01-26') });
        const bar = model.swimlanes[0].children.find((c) => c.id === 'paused');
        if (bar?.kind !== 'item') throw new Error('expected an item');
        expect(bar.trailGapToX).toBeCloseTo(model.cut!.right!.x, 6);
        const svg = await renderSvg(model);
        const lines = elements(group(svg, 'item', 'paused'), 'line').filter(
            (l) => l['data-layer'] === 'break-connector',
        );
        expect(lines).toHaveLength(1);
        expect(Number(lines[0].x1)).toBeCloseTo(bar.box.x + bar.box.width, 1);
        expect(Number(lines[0].x2)).toBeCloseTo(model.cut!.right!.x, 1);
        // The stretch ends before the gap: it is not open at the cut.
        expect(groupTag(svg, 'item', 'paused')).not.toContain('data-cut="right"');
        const frame = elements(group(svg, 'item', 'paused'), 'rect').find(
            (r) => r.stroke !== undefined && r.stroke !== 'none',
        );
        expect(frame, 'a stroked, closed frame').toBeDefined();
    });

    it('draws a stretch that ends on the cutoff day closed, with no gap line', async () => {
        const model = await parseToModel(GAP, { today: TODAY, until: day('2026-01-18') });
        const svg = await renderSvg(model);
        expect(groupTag(svg, 'item', 'paused')).not.toContain('data-cut="right"');
        const lines = elements(group(svg, 'item', 'paused'), 'line').filter(
            (l) => l['data-layer'] === 'break-connector',
        );
        expect(lines).toHaveLength(0);
    });

    it('keeps the open end when the cut falls inside a stretch', async () => {
        const model = await parseToModel(GAP, { today: TODAY, until: day('2026-01-12') });
        const svg = await renderSvg(model);
        expect(groupTag(svg, 'item', 'paused')).toContain('data-cut="right"');
        const lines = elements(group(svg, 'item', 'paused'), 'line').filter(
            (l) => l['data-layer'] === 'break-connector',
        );
        expect(lines).toHaveLength(0);
    });
});

describe('containers and lanes', () => {
    it('a cut group and parallel are open on the right', async () => {
        const { svg, x } = await cutSvg();
        for (const [layer, id] of [
            ['group', 'grp'],
            ['parallel', 'par'],
        ] as const) {
            expect(groupTag(svg, layer, id)).toContain('data-cut="right"');
            const inner = group(svg, layer, id);
            const body = elements(inner, 'path').find((p) => p.stroke === 'none');
            expect(body, `${id} body`).toBeDefined();
            expect(body!.d).toContain(`M${Math.round(x * 100) / 100} `);
            // The bracket runs to the cut with no end tick on the right.
            const bracket = elements(inner, 'path').find((p) => p.fill === 'none' && p.stroke);
            expect(bracket!.d).toMatch(/H[\d.]+$/);
        }
    });

    it('a cut lane has no right edge of its own', async () => {
        const { svg } = await cutSvg();
        const tagText = groupTag(svg, 'swimlane-bg', 'build');
        expect(tagText).toContain('data-cut="right"');
        const inner = group(svg, 'swimlane-bg', 'build');
        expect(elements(inner, 'rect')).toHaveLength(0);
        const stroke = elements(inner, 'path').find((p) => p.fill === 'none');
        expect(stroke!.d).not.toContain('Z');
    });
});

describe('edges', () => {
    it('an edge with head none draws a stub: no arrowhead, no dot', async () => {
        const model = await parseToModel(EDGES, { today: TODAY, until: day('2026-01-26') });
        const stubs = model.edges.filter((e) => e.head === 'none');
        expect(stubs.length).toBeGreaterThan(0);
        const svg = await renderSvg(model);
        const stub = /<g data-layer="edge-stub">(.*?)<\/g>/s.exec(svg);
        expect(stub).not.toBeNull();
        // Only stroked paths: nothing filled in the head's colour.
        expect(stub![1]).not.toContain('<circle');
        for (const p of elements(stub![1], 'path')) expect(p.fill).toBe('none');
    });
});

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

describe('waves and regions', () => {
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

    it('a cut wave has no right boundary line and its cell ends at the box', async () => {
        const model = await parseToModel(WAVES, { today: TODAY, until: day('2026-02-04') });
        expect(model.waves?.some((w) => w.cutRight)).toBe(true);
        const svg = await renderSvg(model);
        const cutX = model.cut!.right!.x;
        const boundaryLines = svg.match(/<g data-layer="wave-boundary">(.*?)<\/g>/s)?.[1] ?? '';
        for (const l of elements(boundaryLines, 'line')) {
            expect(Number(l.x1)).toBeLessThan(cutX - 0.5);
        }
        const cut = model.waves!.find((w) => w.cutRight)!;
        expect(cut.strip.cell!.x + cut.strip.cell!.width).toBeLessThanOrEqual(cutX + 0.01);
        expect(svg).toContain(`data-cut="right" data-id="${cut.id}"`);
    });

    it('a cut include region is open on the right: square corners, no right stroke', async () => {
        const model = await parseFilesToModel(REGION_FILES, 'portfolio.nowline', {
            today: TODAY,
            until: day('2026-02-01'),
        });
        const region = model.includes[0];
        expect(region.cutRight).toBe(true);
        const svg = await renderSvg(model);
        expect(svg).toContain('<g data-cut="right" data-layer="include">');
        const inner = includeHead(svg);
        const paths = elements(inner, 'path');
        // The fill: one closed path with the right corners square, ending at the cut.
        const fill = paths.find((p) => p.fill !== 'none' && p.d?.endsWith('Z') && !p.stroke);
        const border = paths.find((p) => p['stroke-dasharray'] && p.fill === 'none');
        expect(fill).toBeDefined();
        expect(border).toBeDefined();
        const right = Math.round((region.box.x + region.box.width - 8) * 100) / 100;
        const arcs = (d: string): string[] => d.match(/A[^A-Z]*/g) ?? [];
        // Two arcs left (the left corners), none on the right.
        expect(arcs(fill!.d)).toHaveLength(2);
        expect(fill!.d).toContain(`H${right}`);
        expect(fill!.d).toContain(`V${Math.round((region.box.y + region.box.height) * 100) / 100}`);
        // The border strokes top, left and bottom only: it starts and ends on the cut x.
        expect(arcs(border!.d)).toHaveLength(2);
        expect(border!.d).toMatch(new RegExp(`^M${right} `));
        expect(border!.d).toMatch(new RegExp(`H${right}$`));
        expect(border!.d).not.toContain('Z');
        expect(border!['data-page-break']).toBeUndefined();
        // A closed region, uncut, still draws its one rounded rect.
        const whole = await renderSvg(
            await parseFilesToModel(REGION_FILES, 'portfolio.nowline', { today: TODAY }),
        );
        expect(whole).toContain('<g data-layer="include">');
        expect(whole).not.toMatch(/data-layer="include">.*?<path[^>]*data-page-break/s);
    });
});

describe('with no cut on the model', () => {
    it('renders as before: no cut layer, no open shapes, no data-cut', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY });
        const svg = await renderSvg(model);
        expect(svg).not.toMatch(/data-cut|data-layer="cut"|edge-stub/);
        // An `until` on or after the natural end is the uncut render.
        const same = await parseToModel(SOURCE, { today: TODAY, until: day('2030-01-01') });
        expect(same.cut).toBeUndefined();
        expect(await renderSvg(same)).toBe(svg);
    });
});

describe('paged export', () => {
    it('draws the cut line on every page, within the page', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY, until: day(UNTIL) });
        const plan: PagePlan = paginate(model, { pageHeightPx: 300 });
        expect(plan.pages.length).toBeGreaterThan(1);
        const svgs = await renderPageSvgs(model, plan);
        expect(svgs).toHaveLength(plan.pages.length);
        for (const svg of svgs) {
            const lines = elements(svg, 'line').filter((l) => l['data-layer'] === 'cut');
            expect(lines).toHaveLength(1);
            expect(Number(lines[0].x1)).toBeCloseTo(model.cut!.right!.x, 1);
            expect(lines[0]['stroke-dasharray']).toBe(PAGE_BREAK_DASH);
            const height = Number(/<svg [^>]*height="([\d.]+)"/.exec(svg)![1]);
            expect(Number(lines[0].y2)).toBeLessThanOrEqual(height);
            expect(Number(lines[0].y2)).toBeGreaterThan(Number(lines[0].y1));
        }
    });

    it('a page without a cut is the page as before', async () => {
        const model = await parseToModel(SOURCE, { today: TODAY });
        const plan = paginate(model, { pageHeightPx: 300 });
        const svgs = await renderPageSvgs(model, plan);
        for (const svg of svgs) expect(svg).not.toMatch(/data-cut|data-layer="cut"/);
    });

    it('a cut region split across pages is open on the right and at the page break', async () => {
        const lanes = ['a', 'b', 'c', 'd', 'e', 'f']
            .map((l) => `swimlane ${l}\n  item ${l}1 duration:8w\n`)
            .join('\n');
        const files = {
            ...REGION_FILES,
            'ios.nowline': `nowline v1\n\nroadmap ios-app "iOS" start:2026-01-05 scale:1w\n\n${lanes}`,
        };
        const model = await parseFilesToModel(files, 'portfolio.nowline', {
            today: TODAY,
            until: day('2026-02-01'),
        });
        const region = model.includes[0];
        expect(region.cutRight).toBe(true);
        const plan = paginate(model, { pageHeightPx: region.box.y + region.box.height / 2 });
        const svgs = await renderPageSvgs(model, plan);
        const right = Math.round((region.box.x + region.box.width - 8) * 100) / 100;
        const seen = new Set<string>();
        for (const svg of svgs) {
            if (!svg.includes('<g data-cut="right" data-layer="include">')) continue;
            const inner = includeHead(svg);
            const border = elements(inner, 'path').find((p) => p['stroke-dasharray']);
            expect(border).toBeDefined();
            seen.add(border!['data-page-break'] ?? 'none');
            const open = border!['data-page-break'];
            const runs = (border!.d.match(/H/g) ?? []).length;
            // Open at the page break: that edge has no H run of its own.
            if (open === 'both') expect(runs).toBe(0);
            else if (open) expect(runs).toBe(1);
            else expect(runs).toBe(2);
            // No vertical run at the cut x: the right side is never stroked.
            expect(border!.d).not.toMatch(new RegExp(`(?:M${right} [\\d.]+ |^.*H${right} )V`));
        }
        // The region spans pages: at least one page-break side was open.
        expect([...seen].some((v) => v !== 'none')).toBe(true);
    });
});

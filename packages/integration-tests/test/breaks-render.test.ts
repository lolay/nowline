// specs/break.md §6, §7 (m3): an item with a real gap is drawn as one bar per
// stretch on engine C's dates, joined by a dotted connector, in the SVG and in
// the PNG resvg rasterizes from it; the next child of its lane follows the
// item's end, and the schedule exporters (which m4 teaches stretches) do not
// throw.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { createNowlineServices, type NowlineFile, resolveIncludes } from '@nowline/core';
import { exportDocument, type HostEnv, type RenderInputs } from '@nowline/export';
import { layoutRoadmap, type PositionedItem, scheduleRoadmap } from '@nowline/layout';
import { renderSvg } from '@nowline/renderer';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';

const WITH_BREAKS = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

wave foundations "Foundations"
wave build "Build"
wave launch "Launch"

anchor legal date:2026-02-23

swimlane web "Web"
  item search "Search rebuild" duration:6w wave:foundations status:in-progress
    description "Worked in stretches"
    break after:2w before:launch
    break after:2w duration:1w
swimlane pay "Pay"
  item wallet "Wallet" duration:3w wave:build
swimlane data "Data"
  item warehouse "Warehouse" duration:5w owner:data
    break after:2w before:legal
  item dashboards "Dashboards" duration:2w after:warehouse
  parallel
    item a duration:2w
      break after:1w duration:1w
    item b duration:3w
`;

// The same roadmap with every break line removed.
const WITHOUT_BREAKS = WITH_BREAKS.split('\n')
    .filter((line) => !line.trimStart().startsWith('break '))
    .join('\n');

const FIXED_TODAY = new Date(Date.UTC(2026, 1, 9));

async function layoutOf(source: string, name: string) {
    const { shared, Nowline } = createNowlineServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        source,
        URI.parse(`memory:///breaks-inert-${name}.nowline`),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: true });
    const file = doc.parseResult.value;
    const resolved = await resolveIncludes(file, `/breaks-inert/${name}.nowline`, {
        services: Nowline,
    });
    return {
        file,
        resolved,
        model: layoutRoadmap(file, resolved, { theme: 'light', today: FIXED_TODAY }),
    };
}

const host: HostEnv = {
    readSource: async (absPath) => {
        throw new Error(`ENOENT: ${absPath}`);
    },
    readAsset: async () => {
        throw new Error('no assets');
    },
    loadWasm: () => {
        throw new Error('this export must not need the raster wasm');
    },
};

const inputs: RenderInputs = {
    sourcePath: path.resolve('/breaks-inert/program.nowline'),
    today: FIXED_TODAY,
    locale: 'en-US',
    theme: 'light',
};

function itemsOf(
    model: Awaited<ReturnType<typeof layoutOf>>['model'],
): Map<string, PositionedItem> {
    const out = new Map<string, PositionedItem>();
    const walk = (children: Array<PositionedItem | { kind: string; children?: unknown }>): void => {
        for (const child of children) {
            if (child.kind === 'item') {
                const item = child as PositionedItem;
                if (item.id) out.set(item.id, item);
            } else {
                walk((child as { children: never[] }).children);
            }
        }
    };
    for (const lane of model.swimlanes) walk(lane.children);
    return out;
}

describe('items with breaks', () => {
    it('the fixture really has breaks', () => {
        expect(WITH_BREAKS).not.toBe(WITHOUT_BREAKS);
        expect(WITH_BREAKS.match(/break /g)?.length).toBe(4);
    });

    it('positions one bar per stretch on the dates of the schedule', async () => {
        const { file, resolved, model } = await layoutOf(WITH_BREAKS, 'bar');
        const schedule = scheduleRoadmap(file, resolved, { today: FIXED_TODAY });
        const warehouse = schedule.items.get('warehouse');
        // A real gap: two stretches, the second resumed by the anchor.
        expect(warehouse?.stretches).toHaveLength(2);
        const { originX, pixelsPerDay } = model.timeline;
        const xOf = (date: Date): number =>
            originX +
            schedule.calendar.working.workingIndexOf(schedule.startDate, date) * pixelsPerDay;
        const bar = itemsOf(model).get('warehouse')!;
        const [first, second] = warehouse!.stretches!;
        expect(bar.dateSpan.startX).toBeCloseTo(xOf(first.start), 6);
        expect(bar.dateSpan.endX).toBeCloseTo(xOf(second.end), 6);
        // The box is the hull; the stretches are the bars inside it.
        expect(bar.stretches).toHaveLength(2);
        expect(bar.box.x + bar.box.width).toBeLessThanOrEqual(bar.dateSpan.endX);
        expect(bar.stretches![0].x + bar.stretches![0].width).toBeCloseTo(xOf(first.end), 3);
        expect(bar.stretches![1].x).toBeCloseTo(xOf(second.start), 3);
        // And the hull spans the pause, so it is much wider than the same item with no break.
        const plain = itemsOf((await layoutOf(WITHOUT_BREAKS, 'bar-plain')).model).get(
            'warehouse',
        )!;
        expect(plain.stretches).toBeUndefined();
        expect(bar.box.width).toBeGreaterThan(plain.box.width);
    });

    it('starts the next child of the lane where the item ends', async () => {
        const { model } = await layoutOf(WITH_BREAKS, 'next');
        const items = itemsOf(model);
        const warehouse = items.get('warehouse')!;
        const dashboards = items.get('dashboards')!;
        expect(dashboards.dateSpan.startX).toBeGreaterThanOrEqual(warehouse.dateSpan.endX - 1e-6);
        expect(dashboards.box.x).toBeGreaterThan(warehouse.box.x + warehouse.box.width - 1);
        // The caption sits in the first gap, so the next child keeps the row.
        expect(dashboards.box.y).toBe(warehouse.box.y);
    });

    it('lays the waved item out in the wave its last piece holds open', async () => {
        const { model } = await layoutOf(WITH_BREAKS, 'waves');
        // `search` takes Launch's start for its resumed work, so Foundations
        // closes after its first 2w and Launch is held open by the last piece.
        const foundations = model.waves?.find((w) => w.id === 'foundations');
        const launch = model.waves?.find((w) => w.id === 'launch');
        expect(foundations).toBeDefined();
        expect(launch).toBeDefined();
        expect(foundations!.endX).toBeLessThanOrEqual(launch!.startX + 1e-6);
    });

    it('renders one bar per stretch and a connector across each gap', async () => {
        const { model } = await layoutOf(WITH_BREAKS, 'render');
        const svg = await renderSvg(model);
        expect(svg).toContain('Warehouse');
        // warehouse (2 stretches, 1 gap), search (3 stretches, 2 gaps), a (2, 1).
        expect(svg.match(/data-layer="break-connector"/g)).toHaveLength(4);
        const warehouse = /<g data-id="warehouse" data-layer="item">(.*?)<\/g>/s.exec(svg)![1];
        expect(warehouse.match(/<path [^>]*stroke=/g)).toHaveLength(2);
        expect(warehouse).toContain('Paused 2026-01-17 to 2026-02-23');
    });

    it('rasterizes the stretches and the dotted connector to PNG', async () => {
        const { model } = await layoutOf(WITH_BREAKS, 'png');
        const svg = await renderSvg(model);
        const wasmPath = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm');
        await initWasm(readFileSync(wasmPath));
        const raster = (source: string) => {
            const image = new Resvg(source, { fitTo: { mode: 'original' } }).render();
            return { pixels: image.pixels, width: image.width };
        };
        const withLine = raster(svg);
        // The same drawing with the connector lines removed.
        const withoutLine = raster(
            svg.replace(/<line [^>]*data-layer="break-connector"[^>]*\/>/g, ''),
        );
        expect(withLine.width).toBe(withoutLine.width);

        const bar = itemsOf(model).get('warehouse')!;
        const [first, second] = bar.stretches!;
        const y = Math.round(bar.box.y + bar.box.height);
        const pixel = (img: typeof withLine, x: number, row: number): string => {
            const at = (row * img.width + Math.round(x)) * 4;
            return [...img.pixels.slice(at, at + 4)].join(',');
        };
        // The connector paints pixels in the gap, on the bottom edge's rows.
        let differing = 0;
        for (let x = first.x + first.width + 2; x < second.x - 2; x += 1) {
            for (const row of [y - 1, y]) {
                if (pixel(withLine, x, row) !== pixel(withoutLine, x, row)) differing += 1;
            }
        }
        expect(differing).toBeGreaterThan((second.x - first.x - first.width) / 8);
        // A stretch is painted (its fill differs from the open gap beside it), square on the gap side.
        const mid = bar.box.y + bar.box.height / 2;
        expect(pixel(withLine, second.x + second.width / 2, Math.round(mid))).not.toBe(
            pixel(withLine, first.x + first.width + 20, Math.round(mid)),
        );
    });

    for (const format of ['svg', 'xlsx', 'msproj', 'mermaid'] as const) {
        it(`${format} export does not throw`, async () => {
            const out = await exportDocument(WITH_BREAKS, format, inputs, host);
            expect(out.length).toBeGreaterThan(0);
        });
    }
});

// specs/break.md §12 m2.s3: the scheduler (both engines) knows breaks, the
// renderer does not yet (m3). This pins the interim behaviour: the item still
// paints as ONE bar from its first stretch's start to its last stretch's end,
// the next child of its lane follows that end, and the schedule exporters (which
// m4 teaches stretches) do not throw. The "renders exactly as without" claim of
// m1 is deliberately false now, so the m3 change that draws the stretches is a
// visible one.

import * as path from 'node:path';
import { createNowlineServices, type NowlineFile, resolveIncludes } from '@nowline/core';
import { exportDocument, type HostEnv, type RenderInputs } from '@nowline/export';
import { layoutRoadmap, type PositionedItem, scheduleRoadmap } from '@nowline/layout';
import { renderSvg } from '@nowline/renderer';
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

describe('items with breaks, until the renderer draws stretches (m3)', () => {
    it('the fixture really has breaks', () => {
        expect(WITH_BREAKS).not.toBe(WITHOUT_BREAKS);
        expect(WITH_BREAKS.match(/break /g)?.length).toBe(4);
    });

    it('paints one bar from the first stretch start to the last stretch end', async () => {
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
        expect(bar.dateSpan.startX).toBeCloseTo(xOf(warehouse!.stretches![0].start), 6);
        expect(bar.dateSpan.endX).toBeCloseTo(xOf(warehouse!.stretches![1].end), 6);
        expect(bar.box.width).toBeGreaterThan(0);
        expect(bar.box.x + bar.box.width).toBeLessThanOrEqual(bar.dateSpan.endX);
        // And it is much wider than the same item with no break: it spans the pause.
        const plain = itemsOf((await layoutOf(WITHOUT_BREAKS, 'bar-plain')).model).get(
            'warehouse',
        )!;
        expect(bar.box.width).toBeGreaterThan(plain.box.width);
    });

    it('starts the next child of the lane where the item ends', async () => {
        const { model } = await layoutOf(WITH_BREAKS, 'next');
        const items = itemsOf(model);
        const warehouse = items.get('warehouse')!;
        const dashboards = items.get('dashboards')!;
        expect(dashboards.dateSpan.startX).toBeGreaterThanOrEqual(warehouse.dateSpan.endX - 1e-6);
        expect(dashboards.box.x).toBeGreaterThan(warehouse.box.x + warehouse.box.width - 1);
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

    it('renders the SVG with the item as one bar', async () => {
        const { model } = await layoutOf(WITH_BREAKS, 'render');
        const svg = await renderSvg(model);
        expect(svg).toContain('Warehouse');
        // No stretch, connector or seam is drawn yet (m3).
        expect(svg).not.toContain('break-connector');
    });

    for (const format of ['svg', 'xlsx', 'msproj', 'mermaid'] as const) {
        it(`${format} export does not throw`, async () => {
            const out = await exportDocument(WITH_BREAKS, format, inputs, host);
            expect(out.length).toBeGreaterThan(0);
        });
    }
});

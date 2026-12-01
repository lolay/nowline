// specs/break.md §12 m1: until the scheduler and renderer learn breaks (m2, m3), an
// item that has breaks must lay out and render exactly as the same item with none.
// This pins that for the positioned model, the SVG and every schedule exporter, so
// the m2 change that makes a break draw is a deliberate, visible one.

import * as path from 'node:path';
import { createNowlineServices, type NowlineFile, resolveIncludes } from '@nowline/core';
import { exportDocument, type HostEnv, type RenderInputs } from '@nowline/export';
import { layoutRoadmap } from '@nowline/layout';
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
    return layoutRoadmap(file, resolved, { theme: 'light', today: FIXED_TODAY });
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

describe('items with breaks lay out and render as if they had none (until m2/m3)', () => {
    it('the fixture really has breaks', () => {
        expect(WITH_BREAKS).not.toBe(WITHOUT_BREAKS);
        expect(WITH_BREAKS.match(/break /g)?.length).toBe(4);
    });

    it('the positioned model is identical', async () => {
        const withBreaks = await layoutOf(WITH_BREAKS, 'with');
        const without = await layoutOf(WITHOUT_BREAKS, 'without');
        expect(JSON.stringify(withBreaks)).toBe(JSON.stringify(without));
    });

    it('the SVG is byte-identical', async () => {
        const withBreaks = await layoutOf(WITH_BREAKS, 'svg-with');
        const without = await layoutOf(WITHOUT_BREAKS, 'svg-without');
        expect(await renderSvg(withBreaks)).toBe(await renderSvg(without));
    });

    for (const format of ['svg', 'xlsx', 'msproj', 'mermaid'] as const) {
        it(`${format} export is byte-identical`, async () => {
            const a = await exportDocument(WITH_BREAKS, format, inputs, host);
            const b = await exportDocument(WITHOUT_BREAKS, format, inputs, host);
            expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
        });
    }
});

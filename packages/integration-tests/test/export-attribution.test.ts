// `attribution-position` at the kernel (specs/rendering.md § Attribution): an
// explicit slot with no room draws the mark at the bottom and says so through
// `onNotice` (NL.I1009), once, for the formats that draw it; `auto` says
// nothing, and a format that draws no mark prints no notice.

import * as path from 'node:path';
import { type ExportFormat, exportDocument, type RenderInputs } from '@nowline/export';
import { describe, expect, it } from 'vitest';
import { canonicalFonts, createNodeHost } from '../determinism/node-surface.js';

const SOURCE_PATH = path.resolve('/nowline-attribution/attribution.nowline');
// No header card (`""`) and a short lane title: the lane-label column is the
// tab and its padding, narrower than the mark needs (the D5 empty-title case).
const source = (slot: string): string => `nowline v1

config
default roadmap attribution-position:${slot}

roadmap r "" start:2026-01-05 scale:1w

swimlane a "A"
  item one "One" duration:2w
`;

const SWIMLANE_NOTICE = `attribution-position: swimlane has no room under the last swimlane's tab; the "Powered by nowline" mark draws at the bottom instead.`;

const host = createNodeHost(path.dirname(SOURCE_PATH));

async function notices(slot: string, format: ExportFormat): Promise<string[]> {
    const out: string[] = [];
    const inputs: RenderInputs = {
        sourcePath: SOURCE_PATH,
        today: new Date(Date.UTC(2026, 0, 12)),
        locale: 'en-US',
        theme: 'light',
        fonts: await canonicalFonts(),
        pngScale: 1,
        onNotice: (message) => out.push(message),
    };
    await exportDocument(source(slot), format, inputs, host);
    return out;
}

describe('NL.I1009 through onNotice', () => {
    it.each(['svg', 'pdf', 'pptx'] as const)(
        'an explicit swimlane with no room says so in %s',
        async (format) => {
            const all = await notices('swimlane', format);
            expect(all.filter((n) => n.startsWith('attribution-position'))).toEqual([
                SWIMLANE_NOTICE,
            ]);
        },
    );

    it('auto and bottom say nothing', async () => {
        for (const slot of ['auto', 'bottom']) {
            const all = await notices(slot, 'svg');
            expect(
                all.filter((n) => n.startsWith('attribution-position')),
                slot,
            ).toEqual([]);
        }
    });

    it('a format that draws no mark prints no notice', async () => {
        const all = await notices('swimlane', 'json');
        expect(all.filter((n) => n.startsWith('attribution-position'))).toEqual([]);
    });
});

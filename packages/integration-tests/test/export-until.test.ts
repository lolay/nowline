// `RenderInputs.until` at the kernel (specs/render-cutoff.md D5, D6): the
// drawn formats cut, the others refuse it, a cutoff before the start is a
// typed error, one before every item is a notice, and a stage laid out
// without it isn't exported with it.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { createNowlineServices } from '@nowline/core';
import {
    CutoffBeforeStartError,
    describeCutoffBeforeStart,
    type ExportFormat,
    exportDocument,
    exportStaged,
    type RenderInputs,
    UNTIL_FORMATS,
    untilFormatMessage,
} from '@nowline/export';
import { planPages } from '@nowline/export-core';
import { stageRoadmap } from '@nowline/renderer';
import { describe, expect, it } from 'vitest';
import { canonicalFonts, createNodeHost } from '../determinism/node-surface.js';

const SOURCE_PATH = path.resolve('/nowline-until/until.nowline');
const SOURCE = `nowline v1

roadmap r "Cut" start:2026-01-05

anchor later date:2026-03-02

swimlane a "A"
  item early duration:2w
  item mid duration:4w
  item last duration:6w

swimlane b "B"
  item tail after:later duration:2w
`;

const UNTIL = new Date(Date.UTC(2026, 1, 1));
const TODAY = new Date(Date.UTC(2026, 0, 12));

async function inputs(extra: Partial<RenderInputs> = {}): Promise<RenderInputs> {
    return {
        sourcePath: SOURCE_PATH,
        today: TODAY,
        locale: 'en-US',
        theme: 'light',
        fonts: await canonicalFonts(),
        pngScale: 1,
        ...extra,
    };
}

const host = createNodeHost(path.dirname(SOURCE_PATH));
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function svgWidth(extra: Partial<RenderInputs>): Promise<number> {
    const svg = text(await exportDocument(SOURCE, 'svg', await inputs(extra), host));
    return Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
}

describe('RenderInputs.until', () => {
    it('narrows the svg canvas', async () => {
        const full = await svgWidth({});
        const cut = await svgWidth({ until: UNTIL });
        expect(cut).toBeLessThan(full);
    });

    // One test per format: a cut and an uncut render each, so a slow runner
    // (macOS CI) stays inside the per-test budget.
    it.each([...UNTIL_FORMATS])('cuts %s', async (format) => {
        const bytes = await exportDocument(SOURCE, format, await inputs({ until: UNTIL }), host);
        const uncut = await exportDocument(SOURCE, format, await inputs(), host);
        expect(bytes.length).toBeGreaterThan(0);
        expect(Buffer.from(bytes).equals(Buffer.from(uncut))).toBe(false);
    });

    it('is byte-identical to no cutoff on or after the natural end', async () => {
        const far = new Date(Date.UTC(2030, 0, 1));
        const plain = await exportDocument(SOURCE, 'svg', await inputs(), host);
        const late = await exportDocument(SOURCE, 'svg', await inputs({ until: far }), host);
        expect(text(late)).toBe(text(plain));
    });

    it.each(['xlsx', 'msproj', 'mermaid', 'json'] as ExportFormat[])(
        'refuses %s, naming the drawn formats',
        async (format) => {
            await expect(
                exportDocument(SOURCE, format, await inputs({ until: UNTIL }), host),
            ).rejects.toThrow(`--until applies to svg, png, pdf, pptx and html, not ${format}.`);
            expect(untilFormatMessage(format)).toBe(
                `--until applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
        },
    );

    it('throws CutoffBeforeStartError before the roadmap start', async () => {
        const err = await exportDocument(
            SOURCE,
            'svg',
            await inputs({ until: new Date(Date.UTC(2026, 0, 1)) }),
            host,
        ).then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(err).toBeInstanceOf(CutoffBeforeStartError);
        expect(describeCutoffBeforeStart(err as CutoffBeforeStartError)).toBe(
            "--until 2026-01-01 is before the roadmap's start, 2026-01-05",
        );
    });

    it('says so, through onNotice only, when the cutoff is before every item', async () => {
        // The roadmap starts 2026-01-05 but its first item starts later.
        const lateSource = SOURCE.replace(
            /swimlane a "A"[\s\S]*?swimlane b/,
            'swimlane a "A"\n  item first after:later duration:2w\n\nswimlane b',
        );
        const notices: string[] = [];
        const warnings: string[] = [];
        await exportDocument(
            lateSource,
            'svg',
            await inputs({
                until: new Date(Date.UTC(2026, 0, 15)),
                strict: true,
                onNotice: (m) => notices.push(m),
                onWarning: (m) => warnings.push(m),
            }),
            host,
        );
        expect(notices).toEqual([
            "--until 2026-01-15 is before every item's start; only the axis and lanes are drawn.",
        ]);
        expect(warnings).toEqual([]);

        const quiet: string[] = [];
        await exportDocument(
            SOURCE,
            'svg',
            await inputs({ until: UNTIL, onNotice: (m) => quiet.push(m) }),
            host,
        );
        expect(quiet).toEqual([]);
    });

    it('refuses a stage laid out without it, and one with a different date', async () => {
        const services = createNowlineServices();
        const stage = async (until?: Date) => {
            const base = await inputs(until ? { until } : {});
            const result = await stageRoadmap({
                source: SOURCE,
                sourcePath: SOURCE_PATH,
                services,
                readSource: (p) => fs.readFile(p, 'utf-8'),
                layout: base,
            });
            if (result.kind !== 'staged') throw new Error('did not stage');
            return result;
        };
        const plain = await stage();
        const cut = await stage(UNTIL);
        await expect(
            exportStaged(plain, 'svg', await inputs({ until: UNTIL }), host),
        ).rejects.toThrow(/different until/);
        await expect(
            exportStaged(cut, 'svg', await inputs({ until: new Date(Date.UTC(2026, 1, 2)) }), host),
        ).rejects.toThrow(/different until/);
        await expect(exportStaged(cut, 'svg', await inputs(), host)).rejects.toThrow(
            /different until/,
        );
        await expect(
            exportStaged(cut, 'svg', await inputs({ until: UNTIL }), host),
        ).resolves.toBeInstanceOf(Uint8Array);
        expect(cut.model.cut).toBeDefined();
        expect(plain.model.cut).toBeUndefined();

        // Paging reads the cut model unchanged: its width fit is no smaller.
        const pageFit = (width: number, height: number) =>
            planPages({
                format: 'pptx',
                contentWidthPx: width,
                contentHeightPx: height,
                printableWidthPt: 720,
                printableHeightPt: 400,
                ptPerPx: 0.75,
                split: false,
                countPages: () => 1,
            });
        expect(pageFit(cut.model.width, cut.model.height).scale).toBeGreaterThanOrEqual(
            pageFit(plain.model.width, plain.model.height).scale,
        );
        expect(cut.model.width).toBeLessThan(plain.model.width);
    });
});

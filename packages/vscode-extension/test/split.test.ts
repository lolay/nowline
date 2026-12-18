// `nowline.export.split` cuts a PDF or PowerPoint export into pieces in one
// file (specs/render-from.md D12). The in-process export takes the resolved
// dates for those two formats only, refuses a content-sized page, and words a
// split the roadmap cannot make for the settings.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ExportSettings, resolveExportOptions } from '../src/export/export-options.js';
import type { ExportSource } from '../src/export/export-source.js';
import { exportInProcess } from '../src/export/in-process.js';

const ROADMAP = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

swimlane build "Build"
  item a "First" duration:4w
  item b "Second" duration:4w after:a
  item c "Third" duration:4w after:b
`;

const TODAY = new Date(Date.UTC(2026, 0, 12));
const BASE: ExportSettings = { cliPath: 'nowline', width: 0 };

let dir: string;
let file: string;

beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-split-'));
    file = path.join(dir, 'plan.nowline');
});

afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

async function exportAs(
    format: 'pdf' | 'pptx' | 'svg' | 'xlsx',
    settings: Partial<ExportSettings> = {},
    rc: Record<string, unknown> = {},
    window: Partial<ExportSource['options']> = {},
) {
    const merged = { ...BASE, ...settings };
    const source = {
        text: ROADMAP,
        sourcePath: file,
        options: {
            theme: 'light' as const,
            today: TODAY,
            locale: undefined,
            width: undefined,
            nonWorking: undefined,
            from: undefined,
            until: undefined,
            showLinks: true,
            strict: false,
            assetRoot: undefined,
            problems: [],
            ...window,
        },
    };
    const { rendered } = await exportInProcess(
        source,
        format,
        merged,
        resolveExportOptions({ settings: merged, rc }),
    );
    return rendered;
}

/** The page objects of a PDF: `/Type /Page`, not the `/Type /Pages` tree. */
function pdfPages(bytes: Uint8Array): number {
    return (
        Buffer.from(bytes)
            .toString('latin1')
            .match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0
    );
}

/** The slide parts of a pptx, read from the zip's entry names. */
function slides(bytes: Uint8Array): number {
    const names = Buffer.from(bytes)
        .toString('latin1')
        .matchAll(/ppt\/slides\/slide(\d+)\.xml/g);
    return new Set([...names].map((match) => match[1])).size;
}

describe('the in-process export with nowline.export.split', () => {
    it('writes one page per piece into one PDF', async () => {
        const whole = (await exportAs('pdf')) as Uint8Array;
        const pieces = (await exportAs('pdf', { split: '2026-02-02,2026-03-02' })) as Uint8Array;
        expect(pdfPages(whole)).toBe(1);
        expect(pdfPages(pieces)).toBe(3);
    });

    it('writes one slide per piece into one PowerPoint deck', async () => {
        const pieces = (await exportAs('pptx', { split: '2026-02-02' })) as Uint8Array;
        expect(slides(pieces)).toBe(2);
    });

    it('takes the config file key, and a setting over it', async () => {
        const fromFile = (await exportAs(
            'pdf',
            {},
            { split: ['2026-02-02', '2026-03-02'] },
        )) as Uint8Array;
        expect(pdfPages(fromFile)).toBe(3);
        const overridden = (await exportAs(
            'pdf',
            { split: '2026-02-02' },
            { split: ['2026-02-02', '2026-03-02'] },
        )) as Uint8Array;
        expect(pdfPages(overridden)).toBe(2);
    });

    it('leaves the other formats alone, instead of refusing the dates', async () => {
        const svg = await exportAs('svg');
        expect(await exportAs('svg', { split: '2026-02-02' })).toBe(svg);
        expect(await exportAs('svg', {}, { split: ['2026-02-02'] })).toBe(svg);
        const xlsx = (await exportAs('xlsx')) as Uint8Array;
        const withSplit = (await exportAs('xlsx', { split: '2026-02-02' })) as Uint8Array;
        expect(Buffer.from(withSplit).equals(Buffer.from(xlsx))).toBe(true);
    });

    it('refuses a content-sized page, naming the setting or the config key it came from', async () => {
        await expect(
            exportAs('pdf', { split: '2026-02-02', pdfPageSize: 'content' }),
        ).rejects.toThrow(
            'nowline.export.split needs a fixed page size, not nowline.export.pdf.pageSize content.',
        );
        await expect(
            exportAs('pptx', { split: '2026-02-02', pptxPageSize: 'content' }),
        ).rejects.toThrow(
            'nowline.export.split needs a fixed page size, not nowline.export.pptx.pageSize content.',
        );
        await expect(
            exportAs('pptx', { split: '2026-02-02' }, { pptx: { 'page-size': 'content' } }),
        ).rejects.toThrow(
            'nowline.export.split needs a fixed page size, not config pptx.page-size content.',
        );
        await expect(
            exportAs('pdf', { pdfPageSize: 'content' }, { split: ['2026-02-02'] }),
        ).rejects.toThrow(
            'config split needs a fixed page size, not nowline.export.pdf.pageSize content.',
        );
        await expect(
            exportAs('pdf', {}, { split: ['2026-02-02'], pdf: { 'page-size': 'content' } }),
        ).rejects.toThrow(
            'config split needs a fixed page size, not config pdf.page-size content.',
        );
    });

    it('words a split the roadmap cannot make for the setting it came from', async () => {
        await expect(exportAs('pdf', { split: '2026-03-02,2026-02-02' })).rejects.toThrow(
            /^nowline\.export\.split dates must be ascending with no repeats; 2026-02-02 follows 2026-03-02$/,
        );
        await expect(exportAs('pdf', { split: '2030-01-01' })).rejects.toThrow(
            /^nowline\.export\.split 2030-01-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}$/,
        );
    });

    it('words a split from the config file as the config key', async () => {
        await expect(exportAs('pdf', {}, { split: ['2026-03-02', '2026-02-02'] })).rejects.toThrow(
            /^config split dates must be ascending with no repeats; 2026-02-02 follows 2026-03-02$/,
        );
        await expect(exportAs('pdf', {}, { split: ['2030-01-01'] })).rejects.toThrow(
            /^config split 2030-01-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}$/,
        );
        await expect(exportAs('pptx', {}, { split: ['2020-01-01'] })).rejects.toThrow(
            "config split 2020-01-01 is on or before the roadmap's start, 2026-01-05",
        );
    });

    it('names a bound beside a split by where it came from', async () => {
        await expect(
            exportAs('pdf', { split: '2026-02-02' }, {}, { from: new Date(Date.UTC(2026, 1, 2)) }),
        ).rejects.toThrow(
            '--from 2026-02-02 must be before the first nowline.export.split date, 2026-02-02',
        );
        await expect(
            exportAs(
                'pdf',
                { split: '2026-02-02' },
                {},
                { from: new Date(Date.UTC(2026, 1, 2)), fromSource: 'setting' },
            ),
        ).rejects.toThrow(
            'nowline.preview.from 2026-02-02 must be before the first nowline.export.split date, 2026-02-02',
        );
        await expect(
            exportAs(
                'pdf',
                {},
                { split: ['2026-02-02'] },
                { until: new Date(Date.UTC(2026, 0, 20)), untilSource: 'config' },
            ),
        ).rejects.toThrow(
            'config until 2026-01-20 must be on or after the last config split date, 2026-02-02',
        );
    });
});

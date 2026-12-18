// `nowline.export.pageBreak` starts a new page or slide at each listed swimlane
// of a PDF or PowerPoint export (specs/paged-export.md D6). The setting reads as
// the comma-separated string the CLI's `--page-break` takes, resolves over the
// config file's `page-break:`, is read for those two formats only, and reaches
// the kernel, which checks the ids against the roadmap. Page counts are the
// kernel's and the CLI's tests, so none here counts pages.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    type ExportSettings,
    pageBreakFor,
    readExportSettings,
    resolveExportOptions,
    type SettingInspection,
    type SettingInspector,
} from '../src/export/export-options.js';
import type { ExportSource } from '../src/export/export-source.js';
import { buildCliArgs, EXPORT_TARGETS, type ExportTarget } from '../src/export/export-targets.js';
import { exportInProcess } from '../src/export/in-process.js';
import type { ResolvedRenderOptions } from '../src/preview/option-resolver.js';

const ROADMAP = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

swimlane build "Build"
  item a "First" duration:4w

swimlane docs "Docs"
  item b "Second" duration:4w

swimlane support "Support"
  item c "Third" duration:4w
`;

const TODAY = new Date(Date.UTC(2026, 0, 12));
const UNSET: ExportSettings = { cliPath: 'nowline', width: 0 };

let dir: string;
let file: string;

beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-page-break-'));
    file = path.join(dir, 'plan.nowline');
});

afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

async function exportAs(
    format: 'pdf' | 'pptx' | 'svg' | 'xlsx',
    settings: Partial<ExportSettings> = {},
    rc: Record<string, unknown> = {},
) {
    const merged = { ...UNSET, ...settings };
    const source: ExportSource = {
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

const UNKNOWN =
    'names a swimlane the roadmap does not have: "docz"; the swimlane ids are: build, docs, support';

describe('the in-process export with nowline.export.pageBreak', () => {
    it('reaches the kernel: a valid id exports, an unknown one lists the valid ids', async () => {
        await expect(exportAs('pptx', { pageBreak: 'docs,support' })).resolves.toBeInstanceOf(
            Uint8Array,
        );
        await expect(
            exportAs('pdf', { pageBreak: 'docs', pdfPages: 'auto' }),
        ).resolves.toBeInstanceOf(Uint8Array);
        await expect(exportAs('pptx', { pageBreak: 'docs,docz' })).rejects.toThrow(
            `nowline.export.pageBreak ${UNKNOWN}`,
        );
    });

    it('allows the first lane', async () => {
        await expect(exportAs('pptx', { pageBreak: 'build' })).resolves.toBeInstanceOf(Uint8Array);
    });

    it('words an id from the config file as the config key', async () => {
        await expect(exportAs('pptx', {}, { 'page-break': ['docz'] })).rejects.toThrow(
            `config page-break ${UNKNOWN}`,
        );
        await expect(exportAs('pptx', {}, { 'page-break': ['docs'] })).resolves.toBeInstanceOf(
            Uint8Array,
        );
    });

    it('is read for PDF and PowerPoint only, so SVG and XLSX export as before', async () => {
        const svg = await exportAs('svg');
        expect(await exportAs('svg', { pageBreak: 'docz' })).toBe(svg);
        expect(await exportAs('svg', {}, { 'page-break': ['docz'] })).toBe(svg);
        await expect(exportAs('xlsx', { pageBreak: 'docz' })).resolves.toBeInstanceOf(Uint8Array);
    });

    it('needs pages auto for a PDF, naming where each value is set', async () => {
        await expect(exportAs('pdf', { pageBreak: 'docs' })).rejects.toThrow(
            'nowline.export.pageBreak needs nowline.export.pdf.pages auto for pdf.',
        );
        await expect(exportAs('pdf', { pageBreak: 'docs', pdfPages: '1' })).rejects.toThrow(
            'nowline.export.pageBreak needs nowline.export.pdf.pages auto for pdf.',
        );
        await expect(exportAs('pdf', { pageBreak: 'docs' }, { pdf: { pages: 1 } })).rejects.toThrow(
            'nowline.export.pageBreak needs config pdf.pages auto for pdf.',
        );
        // A config file's ids with no page count are a stored preference, unused.
        await expect(exportAs('pdf', {}, { 'page-break': ['docs'] })).resolves.toBeInstanceOf(
            Uint8Array,
        );
        await expect(
            exportAs('pdf', {}, { 'page-break': ['docs'], pdf: { pages: 1 } }),
        ).rejects.toThrow('config page-break needs config pdf.pages auto for pdf.');
    });

    it('refuses a content-sized page, naming both values by their source', async () => {
        await expect(
            exportAs('pptx', { pageBreak: 'docs', pptxPageSize: 'content' }),
        ).rejects.toThrow(
            'nowline.export.pageBreak needs a fixed page size, not nowline.export.pptx.pageSize content.',
        );
        await expect(
            exportAs('pptx', { pageBreak: 'docs' }, { pptx: { 'page-size': 'content' } }),
        ).rejects.toThrow(
            'nowline.export.pageBreak needs a fixed page size, not config pptx.page-size content.',
        );
        await expect(
            exportAs('pptx', { pptxPageSize: 'content' }, { 'page-break': ['docs'] }),
        ).rejects.toThrow(
            'config page-break needs a fixed page size, not nowline.export.pptx.pageSize content.',
        );
    });
});

describe('nowline.export.pageBreak settings', () => {
    const inspectWith =
        (values: Record<string, unknown>): SettingInspector =>
        <T>(key: string) =>
            key in values
                ? ({ globalValue: values[key] } as SettingInspection<T>)
                : ({ defaultValue: [] } as unknown as SettingInspection<T>);

    it('reads an array setting as the comma-separated string the CLI takes', () => {
        expect(readExportSettings(inspectWith({ pageBreak: ['docs', 'support'] })).pageBreak).toBe(
            'docs,support',
        );
        expect(readExportSettings(inspectWith({ pageBreak: 'docs, support' })).pageBreak).toBe(
            'docs, support',
        );
    });

    it('counts an empty string, an empty list and an untouched default as unset', () => {
        for (const pageBreak of ['', '  ', []]) {
            expect(readExportSettings(inspectWith({ pageBreak })).pageBreak).toBeUndefined();
        }
        expect(readExportSettings(inspectWith({})).pageBreak).toBeUndefined();
    });

    it('resolves the setting over the config file, and `-` clears the file value', () => {
        const rc = { 'page-break': ['support'] };
        expect(
            resolveExportOptions({ settings: { ...UNSET, pageBreak: 'docs, build' }, rc })
                .pageBreak,
        ).toEqual(['docs', 'build']);
        expect(resolveExportOptions({ settings: UNSET, rc }).pageBreak).toEqual(['support']);
        expect(
            resolveExportOptions({ settings: { ...UNSET, pageBreak: '-' }, rc }).pageBreak,
        ).toBeUndefined();
    });

    it('records where the ids and the PDF page count came from', () => {
        const fromSetting = resolveExportOptions({
            settings: { ...UNSET, pageBreak: 'docs', pdfPages: 'auto' },
            rc: { 'page-break': ['support'], pdf: { pages: 1 } },
        });
        expect(fromSetting.sources).toMatchObject({
            pageBreak: { kind: 'setting', name: 'nowline.export.pageBreak' },
            pdfPages: { kind: 'setting', name: 'nowline.export.pdf.pages' },
        });
        const fromRc = resolveExportOptions({
            settings: UNSET,
            rc: { 'page-break': ['support'], pdf: { pages: 'auto' } },
        });
        expect(fromRc.sources).toMatchObject({
            pageBreak: { kind: 'rc', key: 'page-break' },
            pdfPages: { kind: 'rc', key: 'pdf.pages' },
        });
    });

    it('reports a bad setting and a bad config key, and leaves the ids unset', () => {
        const setting = resolveExportOptions({
            settings: { ...UNSET, pageBreak: 'docs,,x' },
            rc: {},
        });
        expect(setting.pageBreak).toBeUndefined();
        expect(setting.problems).toEqual([
            {
                message:
                    'Invalid nowline.export.pageBreak "docs,,x": must be swimlane ids, comma-separated. Using the built-in default instead.',
                readBy: ['pdf', 'pptx'],
            },
        ]);
        const rc = resolveExportOptions({ settings: UNSET, rc: { 'page-break': ['docs', 3] } });
        expect(rc.pageBreak).toBeUndefined();
        expect(rc.problems[0]?.message).toContain('Invalid config page-break');
    });

    it('is read for PDF and PowerPoint only', () => {
        const options = resolveExportOptions({ settings: UNSET, rc: { 'page-break': ['docs'] } });
        expect(pageBreakFor(options, 'pdf')).toEqual(['docs']);
        expect(pageBreakFor(options, 'pptx')).toEqual(['docs']);
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json']) {
            expect(pageBreakFor(options, format), format).toBeUndefined();
        }
    });
});

describe('--page-break for an external CLI', () => {
    const RESOLVED: ResolvedRenderOptions = {
        theme: 'light',
        today: new Date(Date.UTC(2026, 0, 5)),
        locale: undefined,
        width: undefined,
        nonWorking: undefined,
        from: undefined,
        until: undefined,
        showLinks: true,
        strict: false,
        assetRoot: undefined,
        problems: [],
    };
    const target = (format: ExportTarget['format']): ExportTarget => {
        const found = EXPORT_TARGETS.find((t) => t.format === format);
        if (!found) throw new Error(`no ${format} target`);
        return found;
    };
    const args = (format: ExportTarget['format'], settings: ExportSettings) =>
        buildCliArgs(target(format), 'plan.nowline', `out.${format}`, settings, RESOLVED);

    it('passes the setting for PDF and PowerPoint, as it was set', () => {
        for (const format of ['pdf', 'pptx'] as const) {
            expect(args(format, { ...UNSET, pageBreak: 'docs,support' }), format).toEqual(
                expect.arrayContaining(['--page-break', 'docs,support']),
            );
        }
    });

    it('leaves it off the formats the CLI refuses it for, and when unset', () => {
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json'] as const) {
            expect(args(format, { ...UNSET, pageBreak: 'docs' }), format).not.toContain(
                '--page-break',
            );
        }
        expect(args('pdf', UNSET)).not.toContain('--page-break');
    });
});

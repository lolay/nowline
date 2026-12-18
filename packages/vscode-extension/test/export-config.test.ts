// The export-only options resolve over the `nowline.export.*` settings the user
// set, then the config file, then the kernel's defaults (specs/ide.md §
// Configuration), and an external CLI run is handed only the settings the user
// set. These pin the resolution, the `inspect` reading and the CLI arguments.

import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    backgroundFor,
    type ExportSettings,
    explicitValue,
    pageOptionsFor,
    readExportSettings,
    resolveExportOptions,
    type SettingInspection,
    type SettingInspector,
    splitFor,
} from '../src/export/export-options.js';
import {
    buildCliArgs,
    defaultExportTarget,
    EXPORT_TARGETS,
    type ExportTarget,
} from '../src/export/export-targets.js';
import { exportInProcess } from '../src/export/in-process.js';
import type { ResolvedRenderOptions } from '../src/preview/option-resolver.js';

const UNSET: ExportSettings = { cliPath: 'nowline', width: 0 };

function target(format: ExportTarget['format']): ExportTarget {
    const found = EXPORT_TARGETS.find((t) => t.format === format);
    if (!found) throw new Error(`no ${format} target`);
    return found;
}

describe('explicitValue', () => {
    it('is undefined when only the default is in play', () => {
        expect(explicitValue(undefined)).toBeUndefined();
        expect(explicitValue({ defaultValue: 1 } as SettingInspection<number>)).toBeUndefined();
    });

    it('takes the narrowest scope the user set', () => {
        expect(explicitValue({ globalValue: 'g', workspaceValue: 'w' })).toBe('w');
        expect(explicitValue({ workspaceValue: 'w', workspaceFolderValue: 'f' })).toBe('f');
        expect(explicitValue({ globalValue: 'g', globalLanguageValue: 'l' })).toBe('l');
    });

    it('keeps a falsy value the user set', () => {
        expect(explicitValue({ globalValue: false })).toBe(false);
        expect(explicitValue({ workspaceValue: 0 })).toBe(0);
        expect(explicitValue({ globalValue: '' })).toBe('');
    });
});

describe('readExportSettings', () => {
    const inspectWith =
        (values: Record<string, unknown>): SettingInspector =>
        <T>(key: string) =>
            key in values
                ? ({ globalValue: values[key] } as SettingInspection<T>)
                : ({ defaultValue: 'the default' } as unknown as SettingInspection<T>);

    it('counts every untouched default as unset', () => {
        expect(readExportSettings(inspectWith({}))).toStrictEqual({
            cliPath: 'nowline',
            pdfPageSize: undefined,
            pdfOrientation: undefined,
            pdfMargin: undefined,
            pdfPages: undefined,
            pdfMinTextSize: undefined,
            pptxPageSize: undefined,
            pptxMargin: undefined,
            pptxMinTextSize: undefined,
            fontSans: undefined,
            fontMono: undefined,
            headlessFonts: undefined,
            pngScale: undefined,
            msprojStart: undefined,
            split: undefined,
            pageBreak: undefined,
            background: undefined,
            width: 0,
        });
    });

    it('reads a setting the user set, even one equal to its default', () => {
        const settings = readExportSettings(
            inspectWith({
                'pdf.pageSize': 'letter',
                'pdf.pages': '1',
                'pptx.pageSize': 'widescreen',
                'pptx.margin': 'blank',
                'pdf.minTextSize': 6,
                'pptx.minTextSize': 8,
                'png.scale': 1,
                'fonts.headless': false,
                width: 900,
                cliPath: '/opt/nowline',
            }),
        );
        expect(settings.pdfPageSize).toBe('letter');
        expect(settings.pdfPages).toBe('1');
        expect(settings.pptxPageSize).toBe('widescreen');
        expect(settings.pptxMargin).toBe('blank');
        expect(settings.pdfMinTextSize).toBe(6);
        expect(settings.pptxMinTextSize).toBe(8);
        expect(settings.pngScale).toBe(1);
        expect(settings.headlessFonts).toBe(false);
        expect(settings.width).toBe(900);
        expect(settings.cliPath).toBe('/opt/nowline');
    });
});

describe('resolveExportOptions', () => {
    it('leaves everything unset with no setting and no rc', () => {
        expect(resolveExportOptions({ settings: UNSET, rc: {} })).toStrictEqual({
            pdf: {
                pageSize: undefined,
                orientation: undefined,
                margin: undefined,
                pages: undefined,
                minTextSize: undefined,
            },
            pptx: { pageSize: undefined, margin: undefined, minTextSize: undefined },
            fontSans: undefined,
            fontMono: undefined,
            rcFontSans: undefined,
            rcFontMono: undefined,
            headless: false,
            useSystemFonts: false,
            defaultFormat: undefined,
            split: undefined,
            pageBreak: undefined,
            background: undefined,
            sources: {},
            problems: [],
        });
    });

    it('records where the split and each page size came from', () => {
        const fromSetting = resolveExportOptions({
            settings: { ...UNSET, split: '2027-05-01', pdfPageSize: 'a4' },
            rc: { split: ['2027-06-01'], pdf: { 'page-size': 'letter' } },
        });
        expect(fromSetting.sources).toEqual({
            split: { kind: 'setting', name: 'nowline.export.split' },
            pdfPageSize: { kind: 'setting', name: 'nowline.export.pdf.pageSize' },
        });
        const fromFile = resolveExportOptions({
            settings: UNSET,
            rc: { split: ['2027-06-01'], pptx: { 'page-size': 'standard' } },
        });
        expect(fromFile.sources).toEqual({
            split: { kind: 'rc', key: 'split' },
            pptxPageSize: { kind: 'rc', key: 'pptx.page-size' },
        });
    });

    it('fills every option from the rc when no setting is set', () => {
        const options = resolveExportOptions({
            settings: UNSET,
            rc: {
                pdf: {
                    'page-size': 'a4',
                    orientation: 'Landscape',
                    margin: '0.5in',
                    pages: 'auto',
                },
                pptx: { 'page-size': '10x7.5in', margin: '1in' },
                'font-sans': '/fonts/sans.ttf',
                'font-mono': '/fonts/mono.ttf',
                headless: true,
                'use-system-fonts': true,
                format: 'pdf',
            },
        });
        expect(options.pdf.pageSize).toEqual({ kind: 'preset', name: 'a4' });
        expect(options.pdf.orientation).toBe('landscape');
        expect(options.pdf.margin).toEqual({ top: 36, right: 36, bottom: 36, left: 36 });
        expect(options.pdf.pages).toBe('auto');
        expect(options.pptx.pageSize).toEqual({
            kind: 'custom',
            width: { value: 10, unit: 'in' },
            height: { value: 7.5, unit: 'in' },
        });
        expect(options.pptx.margin).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
        // The rc fonts stay apart from the settings, so NOWLINE_FONT_* ranks between.
        expect(options.fontSans).toBeUndefined();
        expect(options.rcFontSans).toBe('/fonts/sans.ttf');
        expect(options.rcFontMono).toBe('/fonts/mono.ttf');
        expect(options.headless).toBe(true);
        expect(options.useSystemFonts).toBe(true);
        expect(options.defaultFormat).toBe('pdf');
        expect(options.problems).toEqual([]);
    });

    it('lets a setting win over the rc, option by option', () => {
        const options = resolveExportOptions({
            settings: {
                ...UNSET,
                pdfPageSize: 'legal',
                pptxMargin: '0.25in',
                fontSans: '/set.ttf',
                headlessFonts: true,
            },
            rc: {
                pdf: { 'page-size': 'a4', orientation: 'portrait' },
                pptx: { 'page-size': 'standard', margin: '1in' },
                'font-sans': '/rc.ttf',
            },
        });
        expect(options.pdf.pageSize).toEqual({ kind: 'preset', name: 'legal' });
        expect(options.fontSans).toBe('/set.ttf');
        expect(options.rcFontSans).toBe('/rc.ttf');
        expect(options.pdf.orientation).toBe('portrait');
        expect(options.pptx.pageSize).toEqual({ kind: 'preset', name: 'standard' });
        expect(options.pptx.margin).toEqual({ top: 18, right: 18, bottom: 18, left: 18 });
        expect(options.headless).toBe(true);
    });

    it('reads an empty string setting as unset, so the rc applies', () => {
        const options = resolveExportOptions({
            settings: { ...UNSET, pdfPageSize: '', pdfMargin: '', pptxPageSize: '', fontSans: '' },
            rc: {
                pdf: { 'page-size': 'a4', margin: 20 },
                pptx: { 'page-size': 'google' },
                'font-sans': '/rc.ttf',
            },
        });
        expect(options.pdf.pageSize).toEqual({ kind: 'preset', name: 'a4' });
        expect(options.pdf.margin).toEqual({ top: 20, right: 20, bottom: 20, left: 20 });
        expect(options.pptx.pageSize).toEqual({ kind: 'preset', name: 'google' });
        expect(options.fontSans).toBeUndefined();
        expect(options.rcFontSans).toBe('/rc.ttf');
    });

    it('ignores the rc when the caller passes none (nowline.ignoreConfigFile)', () => {
        const options = resolveExportOptions({ settings: UNSET, rc: {} });
        expect(options.pdf.pageSize).toBeUndefined();
        expect(options.defaultFormat).toBeUndefined();
    });

    it('resolves a relative config font path against the project root, keeping an alias', () => {
        const relative = resolveExportOptions({
            settings: UNSET,
            rc: { 'font-sans': 'fonts/brand.ttf', 'font-mono': 'menlo' },
            rcPath: '/repo/.config/nowline.yaml',
            rcRoot: '/repo',
        });
        expect(relative.rcFontSans).toBe(path.resolve('/repo', 'fonts/brand.ttf'));
        expect(relative.rcFontMono).toBe('menlo');
        const absolute = resolveExportOptions({
            settings: UNSET,
            rc: { 'font-sans': path.resolve('/abs/brand.otf') },
            rcRoot: '/repo',
        });
        expect(absolute.rcFontSans).toBe(path.resolve('/abs/brand.otf'));
    });

    it('reads neither the old camelCase keys nor a page key at the top level', () => {
        const options = resolveExportOptions({
            settings: UNSET,
            rc: {
                pdfPageSize: 'a4',
                pdfMargin: '1in',
                defaultFormat: 'pdf',
                fontSans: '/rc.ttf',
                headlessFonts: true,
                'page-size': 'a4',
            },
        });
        expect(options.pdf).toEqual({
            pageSize: undefined,
            orientation: undefined,
            margin: undefined,
            pages: undefined,
        });
        expect(options.pptx.pageSize).toBeUndefined();
        expect(options.defaultFormat).toBeUndefined();
        expect(options.rcFontSans).toBeUndefined();
        expect(options.headless).toBe(false);
    });

    it('keeps the pdf: and pptx: blocks apart', () => {
        const fromPdf = resolveExportOptions({
            settings: UNSET,
            rc: { pdf: { 'page-size': 'a4', margin: '1in' } },
        });
        expect(fromPdf.pdf.pageSize).toEqual({ kind: 'preset', name: 'a4' });
        expect(fromPdf.pptx).toEqual({ pageSize: undefined, margin: undefined });

        const fromPptx = resolveExportOptions({
            settings: UNSET,
            rc: { pptx: { 'page-size': '16:9', margin: 'title-only' } },
        });
        expect(fromPptx.pptx).toEqual({
            pageSize: { kind: 'ratio', width: 16, height: 9 },
            margin: 'title-only',
        });
        expect(fromPptx.pdf.pageSize).toBeUndefined();
        expect(fromPptx.pdf.margin).toBeUndefined();
    });

    it('keeps the pdf and pptx settings apart', () => {
        const options = resolveExportOptions({
            settings: { ...UNSET, pdfPageSize: 'a4', pptxMargin: '1in' },
            rc: {},
        });
        expect(options.pdf.pageSize).toEqual({ kind: 'preset', name: 'a4' });
        expect(options.pdf.margin).toBeUndefined();
        expect(options.pptx.pageSize).toBeUndefined();
        expect(options.pptx.margin).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
    });

    it('reads pdf.pages from a setting the user set, over the rc, and the number 1 from YAML', () => {
        const fromRc = resolveExportOptions({ settings: UNSET, rc: { pdf: { pages: 'auto' } } });
        expect(fromRc.pdf.pages).toBe('auto');
        const fromSetting = resolveExportOptions({
            settings: { ...UNSET, pdfPages: '1' },
            rc: { pdf: { pages: 'auto' } },
        });
        expect(fromSetting.pdf.pages).toBe(1);
        const yamlOne = resolveExportOptions({ settings: UNSET, rc: { pdf: { pages: 1 } } });
        expect(yamlOne.pdf.pages).toBe(1);
        // PowerPoint has no page count: it always splits when it must.
        expect(pageOptionsFor(fromRc, 'pptx')).not.toHaveProperty('pages');
        expect(pageOptionsFor(fromRc, 'pdf').pages).toBe('auto');
    });

    it('reads the text-size floors from a setting, over the rc, and keeps the formats apart', () => {
        const fromRc = resolveExportOptions({
            settings: UNSET,
            rc: { pdf: { 'min-text-size': '7.5pt' }, pptx: { 'min-text-size': 9 } },
        });
        expect(fromRc.pdf.minTextSize).toBe(7.5);
        expect(fromRc.pptx.minTextSize).toBe(9);
        const fromSetting = resolveExportOptions({
            settings: { ...UNSET, pptxMinTextSize: 10 },
            rc: { pdf: { 'min-text-size': 7 }, pptx: { 'min-text-size': 9 } },
        });
        expect(fromSetting.pptx.minTextSize).toBe(10);
        expect(fromSetting.pdf.minTextSize).toBe(7);
    });

    it('hands PDF its floor only with pages auto, and PowerPoint its floor always', () => {
        const auto = resolveExportOptions({
            settings: { ...UNSET, pdfMinTextSize: 8, pptxMinTextSize: 10 },
            rc: { pdf: { pages: 'auto' } },
        });
        expect(pageOptionsFor(auto, 'pdf').minTextSize).toBe(8);
        expect(pageOptionsFor(auto, 'pptx').minTextSize).toBe(10);
        expect(pageOptionsFor(auto, 'pptx')).not.toHaveProperty('pages');
        expect(pageOptionsFor(auto, 'svg')).toEqual({});
        // One page: a stored preference, unused.
        const one = resolveExportOptions({ settings: { ...UNSET, pdfMinTextSize: 8 }, rc: {} });
        expect(one.pdf.minTextSize).toBe(8);
        expect(pageOptionsFor(one, 'pdf')).not.toHaveProperty('minTextSize');
    });

    it('reports a floor outside 1 to 24 and falls back to the default', () => {
        const options = resolveExportOptions({
            settings: { ...UNSET, pptxMinTextSize: 0 },
            rc: { pdf: { 'min-text-size': 30 } },
        });
        expect(options.pptx.minTextSize).toBeUndefined();
        expect(options.pdf.minTextSize).toBeUndefined();
        expect(options.problems.map((p) => p.message)).toEqual([
            'Invalid config pdf.min-text-size "30". Expected a size in points from 1 to 24, like 8 or 7.5pt. Using the built-in default instead.',
            'Invalid nowline.export.pptx.minTextSize "0". Expected a size in points from 1 to 24, like 8 or 7.5pt. Using the built-in default instead.',
        ]);
    });

    it('reports a bad pdf.pages setting and falls back to one page', () => {
        const options = resolveExportOptions({ settings: { ...UNSET, pdfPages: '3' }, rc: {} });
        expect(options.pdf.pages).toBeUndefined();
        expect(options.problems.map((p) => p.message)).toEqual([
            'Invalid nowline.export.pdf.pages "3": must be 1 or auto (1, auto). Using the built-in default instead.',
        ]);
    });

    describe('a bad value', () => {
        it('in the rc is reported by its key with the file, and the option falls back', () => {
            const options = resolveExportOptions({
                settings: UNSET,
                rc: {
                    pdf: { orientation: 'sideways', margin: 'wide' },
                    pptx: { 'page-size': 'huge' },
                },
                rcPath: '/work/.config/nowline.yaml',
            });
            expect(options.pdf.orientation).toBeUndefined();
            expect(options.pdf.margin).toBeUndefined();
            expect(options.pptx.pageSize).toBeUndefined();
            expect(options.problems.map((p) => p.message)).toEqual([
                'Invalid config pdf.orientation "sideways": must be an orientation (portrait, landscape, auto). Using the built-in default instead.',
                expect.stringMatching(
                    /^Invalid config pdf\.margin "wide": .*Using the built-in default instead\.$/,
                ),
                'Invalid config pptx.page-size "huge" for pptx (widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, content). Using the built-in default instead.',
            ]);
            expect(options.problems.every((p) => p.file === '/work/.config/nowline.yaml')).toBe(
                true,
            );
        });

        it('in a setting is reported by the setting, with no file to open', () => {
            const options = resolveExportOptions({
                settings: { ...UNSET, pdfPageSize: 'a7' },
                rc: { pdf: { 'page-size': 'a4' } },
                rcPath: '/work/.config/nowline.yaml',
            });
            // A bad setting hides the rc value, as a bad width setting does for the preview.
            expect(options.pdf.pageSize).toBeUndefined();
            expect(options.problems).toHaveLength(1);
            expect(options.problems[0]?.message).toMatch(
                /^Invalid nowline\.export\.pdf\.pageSize "a7" for pdf \(letter \(default\), /,
            );
            expect(options.problems[0]?.file).toBeUndefined();
        });

        it('does not hide a valid setting behind a bad rc value', () => {
            const options = resolveExportOptions({
                settings: { ...UNSET, pdfOrientation: 'landscape' },
                rc: { pdf: { orientation: 'sideways' } },
            });
            expect(options.pdf.orientation).toBe('landscape');
            expect(options.problems).toEqual([]);
        });
    });
});

describe('pageOptionsFor', () => {
    const options = resolveExportOptions({
        settings: UNSET,
        rc: {
            pdf: { 'page-size': 'a4', orientation: 'portrait', margin: '1in' },
            pptx: { 'page-size': '10x7.5in', margin: '0.25in' },
        },
    });

    it('hands PDF the pdf block', () => {
        expect(pageOptionsFor(options, 'pdf')).toEqual({
            pageSize: { kind: 'preset', name: 'a4' },
            orientation: 'portrait',
            margin: { top: 72, right: 72, bottom: 72, left: 72 },
        });
    });

    it('hands PowerPoint the pptx block and never an orientation', () => {
        const page = pageOptionsFor(options, 'pptx');
        expect(page).toEqual({
            pageSize: {
                kind: 'custom',
                width: { value: 10, unit: 'in' },
                height: { value: 7.5, unit: 'in' },
            },
            margin: { top: 18, right: 18, bottom: 18, left: 18 },
        });
        expect(page.orientation).toBeUndefined();
    });

    it('hands a format that does not page nothing', () => {
        for (const format of ['svg', 'png', 'xlsx', 'msproj']) {
            expect(pageOptionsFor(options, format)).toEqual({});
        }
    });
});

describe('defaultExportTarget', () => {
    it('picks the target an rc format names, case-insensitively', () => {
        expect(defaultExportTarget('pdf')).toBe(target('pdf'));
        expect(defaultExportTarget('PNG')).toBe(target('png'));
        expect(defaultExportTarget(' svg ')).toBe(target('svg'));
    });

    it('accepts the CLI aliases', () => {
        expect(defaultExportTarget('md')).toBe(target('mermaid'));
        expect(defaultExportTarget('excel')).toBe(target('xlsx'));
        expect(defaultExportTarget('ms-project')).toBe(target('msproj'));
        expect(defaultExportTarget('powerpoint')).toBe(target('pptx'));
        expect(defaultExportTarget('ms-powerpoint')).toBe(target('pptx'));
        expect(defaultExportTarget('pptx')).toBe(target('pptx'));
    });

    it('picks nothing for an unset or unknown format', () => {
        expect(defaultExportTarget(undefined)).toBeUndefined();
        expect(defaultExportTarget('')).toBeUndefined();
        expect(defaultExportTarget('nowline')).toBeUndefined();
        expect(defaultExportTarget('docx')).toBeUndefined();
    });
});

describe('buildCliArgs', () => {
    const RESOLVED: ResolvedRenderOptions = {
        theme: 'light',
        today: new Date(Date.UTC(2026, 1, 10)),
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
    const args = (format: ExportTarget['format'], settings: ExportSettings) =>
        buildCliArgs(target(format), 'plan.nowline', `out.${format}`, settings, RESOLVED);

    it('passes no export-only flag when no setting is set, whatever the format', () => {
        const base = ['plan.nowline', '-f', 'pdf', '-o', 'out.pdf'];
        expect(args('pdf', UNSET)).toEqual([...base, '--theme', 'light', '--now', '2026-02-10']);
        for (const format of ['png', 'msproj'] as const) {
            const flags = args(format, UNSET).join(' ');
            expect(flags).not.toMatch(
                /--(page-size|orientation|margin|font-sans|font-mono|headless|scale|start)\b/,
            );
        }
    });

    describe('--from', () => {
        const withFrom = (format: ExportTarget['format']) =>
            buildCliArgs(target(format), 'plan.nowline', `out.${format}`, UNSET, {
                ...RESOLVED,
                from: new Date(Date.UTC(2026, 6, 1)),
            });

        it('passes the resolved start bound to every drawn format', () => {
            for (const format of ['svg', 'png', 'pdf', 'pptx', 'html'] as const) {
                expect(withFrom(format), format).toEqual(
                    expect.arrayContaining(['--from', '2026-07-01']),
                );
            }
        });

        it('leaves it off the formats the CLI refuses it for', () => {
            for (const format of ['xlsx', 'msproj', 'mermaid', 'json'] as const) {
                expect(withFrom(format), format).not.toContain('--from');
            }
        });

        it('passes nothing when no start bound is set', () => {
            expect(args('svg', UNSET)).not.toContain('--from');
        });
    });

    describe('--until', () => {
        const withUntil = (format: ExportTarget['format']) =>
            buildCliArgs(target(format), 'plan.nowline', `out.${format}`, UNSET, {
                ...RESOLVED,
                until: new Date(Date.UTC(2026, 5, 30)),
            });

        it('passes the resolved cutoff to every drawn format', () => {
            for (const format of ['svg', 'png', 'pdf', 'pptx', 'html'] as const) {
                expect(withUntil(format), format).toEqual(
                    expect.arrayContaining(['--until', '2026-06-30']),
                );
            }
        });

        it('leaves it off the formats the CLI refuses it for', () => {
            for (const format of ['xlsx', 'msproj', 'mermaid', 'json'] as const) {
                expect(withUntil(format), format).not.toContain('--until');
            }
        });

        it('passes nothing when no cutoff is set', () => {
            expect(args('svg', UNSET)).not.toContain('--until');
        });
    });

    it('passes the pptx settings to pptx, and nothing else for it', () => {
        const flags = args('pptx', { ...UNSET, pptxPageSize: '10x7.5in', pptxMargin: '10' });
        expect(flags).toEqual(expect.arrayContaining(['-f', 'pptx', '--page-size', '10x7.5in']));
        expect(flags).toEqual(expect.arrayContaining(['--margin', '10']));
        expect(flags.join(' ')).not.toMatch(/--(font-sans|font-mono|headless|scale|start)\b/);
    });

    it('passes --pages to pdf when the user set it', () => {
        expect(args('pdf', { ...UNSET, pdfPages: 'auto' })).toEqual(
            expect.arrayContaining(['--pages', 'auto']),
        );
        expect(args('pdf', { ...UNSET, pdfPages: '1' })).toEqual(
            expect.arrayContaining(['--pages', '1']),
        );
        expect(args('pdf', UNSET)).not.toContain('--pages');
    });

    it('passes --min-text-size for the matching format only', () => {
        const both = { ...UNSET, pdfMinTextSize: 6.5, pptxMinTextSize: 10 };
        expect(args('pptx', both)).toEqual(expect.arrayContaining(['--min-text-size', '10']));
        expect(args('pptx', { ...UNSET, pdfMinTextSize: 6.5 })).not.toContain('--min-text-size');
        // PDF: the pdf setting, with a PDF that splits.
        expect(args('pdf', { ...both, pdfPages: 'auto' })).toEqual(
            expect.arrayContaining(['--min-text-size', '6.5']),
        );
        expect(args('pdf', { ...UNSET, pptxMinTextSize: 10, pdfPages: 'auto' })).not.toContain(
            '--min-text-size',
        );
        expect(args('pdf', UNSET)).not.toContain('--min-text-size');
        expect(args('pptx', UNSET)).not.toContain('--min-text-size');
        for (const format of ['svg', 'png', 'xlsx', 'msproj', 'mermaid', 'html', 'json'] as const) {
            expect(args(format, { ...both, pdfPages: 'auto' })).not.toContain('--min-text-size');
        }
    });

    it('leaves the pdf floor out when the PDF stays one page, as a stored preference', () => {
        const settings = { ...UNSET, pdfMinTextSize: 8 };
        expect(args('pdf', settings)).not.toContain('--min-text-size');
        expect(args('pdf', { ...settings, pdfPages: '1' })).not.toContain('--min-text-size');
        // The config file's `pdf: pages: auto`, resolved by the caller, counts.
        const flags = buildCliArgs(
            target('pdf'),
            'plan.nowline',
            'out.pdf',
            settings,
            RESOLVED,
            'auto',
        );
        expect(flags).toEqual(expect.arrayContaining(['--min-text-size', '8']));
        const one = buildCliArgs(
            target('pdf'),
            'plan.nowline',
            'out.pdf',
            { ...settings, pdfPages: 'auto' },
            RESOLVED,
            1,
        );
        expect(one).not.toContain('--min-text-size');
    });

    it('never passes the pdf settings, --orientation or --pages to pptx', () => {
        const flags = args('pptx', {
            ...UNSET,
            pdfPageSize: 'a4',
            pdfOrientation: 'portrait',
            pdfMargin: '1in',
            pdfPages: 'auto',
        });
        expect(flags.join(' ')).not.toMatch(/--(page-size|orientation|margin|pages)\b/);
        const both = args('pptx', { ...UNSET, pdfOrientation: 'portrait', pptxPageSize: 'a4' });
        expect(both).not.toContain('--orientation');
        expect(both).toEqual(expect.arrayContaining(['--page-size', 'a4']));
    });

    it('never passes the pptx settings to pdf', () => {
        const flags = args('pdf', { ...UNSET, pptxPageSize: '10x7.5in', pptxMargin: '1in' });
        expect(flags.join(' ')).not.toMatch(/--(page-size|orientation|margin)\b/);
    });

    it('passes no page flag for a format that does not page', () => {
        const settings = {
            ...UNSET,
            pdfPageSize: 'a4',
            pdfOrientation: 'portrait',
            pdfMargin: '1in',
            pdfPages: 'auto',
            pptxPageSize: '10x7.5in',
            pptxMargin: '1in',
        };
        for (const format of ['svg', 'png', 'xlsx', 'msproj', 'mermaid', 'html', 'json'] as const) {
            expect(args(format, settings).join(' ')).not.toMatch(
                /--(page-size|orientation|margin|pages)\b/,
            );
        }
    });

    it('passes a setting the user set, and only that one', () => {
        expect(args('pdf', { ...UNSET, pdfPageSize: 'a4' })).toEqual(
            expect.arrayContaining(['--page-size', 'a4']),
        );
        const flags = args('pdf', { ...UNSET, pdfPageSize: 'a4' }).join(' ');
        expect(flags).not.toMatch(/--(orientation|margin)\b/);
    });

    it('passes an explicit orientation of auto, which overrides an rc landscape', () => {
        expect(args('pdf', { ...UNSET, pdfOrientation: 'auto' })).toEqual(
            expect.arrayContaining(['--orientation', 'auto']),
        );
    });

    it('passes --scale whenever png.scale is set, 1 included, and for PNG only', () => {
        expect(args('png', { ...UNSET, pngScale: 1 })).toEqual(
            expect.arrayContaining(['--scale', '1']),
        );
        expect(args('png', { ...UNSET, pngScale: 2 })).toEqual(
            expect.arrayContaining(['--scale', '2']),
        );
        expect(args('pdf', { ...UNSET, pngScale: 2 })).not.toContain('--scale');
    });

    it('passes the font settings for PDF and PNG, and --headless when set', () => {
        const settings = {
            ...UNSET,
            fontSans: '/s.ttf',
            fontMono: '/m.ttf',
            headlessFonts: true,
        };
        for (const format of ['pdf', 'png'] as const) {
            expect(args(format, settings)).toEqual(
                expect.arrayContaining([
                    '--font-sans',
                    '/s.ttf',
                    '--font-mono',
                    '/m.ttf',
                    '--headless',
                ]),
            );
        }
        expect(args('svg', settings)).not.toContain('--font-sans');
    });

    it('passes the MS Project start only for msproj', () => {
        expect(args('msproj', { ...UNSET, msprojStart: '2026-03-02' })).toEqual(
            expect.arrayContaining(['--start', '2026-03-02']),
        );
        expect(args('pdf', { ...UNSET, msprojStart: '2026-03-02' })).not.toContain('--start');
    });
});

describe('nowline.export.split', () => {
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const DATES = [day('2027-05-01'), day('2027-09-01')];
    const inspectWith =
        (values: Record<string, unknown>): SettingInspector =>
        <T>(key: string) =>
            key in values
                ? ({ globalValue: values[key] } as SettingInspection<T>)
                : ({ defaultValue: [] } as unknown as SettingInspection<T>);

    it('reads an array setting as the comma-separated string the CLI takes', () => {
        expect(readExportSettings(inspectWith({ split: ['2027-05-01', '2027-09-01'] })).split).toBe(
            '2027-05-01,2027-09-01',
        );
        expect(readExportSettings(inspectWith({ split: '2027-05-01, 2027-09-01' })).split).toBe(
            '2027-05-01, 2027-09-01',
        );
    });

    it('counts an empty string, an empty list and an untouched default as unset', () => {
        for (const split of ['', '  ', []]) {
            expect(readExportSettings(inspectWith({ split })).split).toBeUndefined();
        }
        expect(readExportSettings(inspectWith({})).split).toBeUndefined();
    });

    it('resolves to UTC midnight dates, from the setting as a list or a string', () => {
        for (const split of ['2027-05-01,2027-09-01', '2027-05-01, 2027-09-01']) {
            const options = resolveExportOptions({ settings: { ...UNSET, split }, rc: {} });
            expect(options.split).toEqual(DATES);
            expect(options.problems).toEqual([]);
        }
    });

    it('fills from the rc as a list, a string or a bare date, and the setting wins', () => {
        expect(
            resolveExportOptions({ settings: UNSET, rc: { split: ['2027-05-01', '2027-09-01'] } })
                .split,
        ).toEqual(DATES);
        expect(
            resolveExportOptions({ settings: UNSET, rc: { split: '2027-05-01,2027-09-01' } }).split,
        ).toEqual(DATES);
        expect(resolveExportOptions({ settings: UNSET, rc: { split: DATES } }).split).toEqual(
            DATES,
        );
        expect(
            resolveExportOptions({
                settings: { ...UNSET, split: '2027-06-01' },
                rc: { split: ['2027-05-01', '2027-09-01'] },
            }).split,
        ).toEqual([day('2027-06-01')]);
    });

    it('lets `-` clear the file value, as `--split -` does', () => {
        const options = resolveExportOptions({
            settings: { ...UNSET, split: '-' },
            rc: { split: ['2027-05-01'] },
        });
        expect(options.split).toBeUndefined();
        expect(options.problems).toEqual([]);
    });

    it('reports a bad setting and a bad config key, and leaves the split unset', () => {
        const setting = resolveExportOptions({ settings: { ...UNSET, split: 'soon' }, rc: {} });
        expect(setting.split).toBeUndefined();
        expect(setting.problems.map((p) => p.message)).toEqual([
            'Invalid nowline.export.split "soon": must be dates YYYY-MM-DD, comma-separated. Using the built-in default instead.',
        ]);
        const rc = resolveExportOptions({
            settings: UNSET,
            rc: { split: ['2027-05-01', 'later'] },
            rcPath: '/work/.config/nowline.yaml',
        });
        expect(rc.split).toBeUndefined();
        expect(rc.problems).toEqual([
            {
                message:
                    'Invalid config split "2027-05-01,later": must be dates YYYY-MM-DD, comma-separated. Using the built-in default instead.',
                file: '/work/.config/nowline.yaml',
                readBy: ['pdf', 'pptx'],
            },
        ]);
    });

    it('is read for PDF and PowerPoint only, so a config file can set it and still export SVG', () => {
        const options = resolveExportOptions({
            settings: UNSET,
            rc: { split: ['2027-05-01', '2027-09-01'] },
        });
        expect(splitFor(options, 'pdf')).toEqual(DATES);
        expect(splitFor(options, 'pptx')).toEqual(DATES);
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json']) {
            expect(splitFor(options, format), format).toBeUndefined();
        }
    });

    describe('--split for an external CLI', () => {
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
        const args = (format: ExportTarget['format'], settings: ExportSettings) =>
            buildCliArgs(target(format), 'plan.nowline', `out.${format}`, settings, RESOLVED);

        it('passes the setting for PDF and PowerPoint, as it was set', () => {
            for (const format of ['pdf', 'pptx'] as const) {
                expect(args(format, { ...UNSET, split: '2027-05-01,2027-09-01' }), format).toEqual(
                    expect.arrayContaining(['--split', '2027-05-01,2027-09-01']),
                );
            }
        });

        it('leaves it off the formats the CLI refuses it for, and when unset', () => {
            for (const format of [
                'svg',
                'png',
                'html',
                'xlsx',
                'msproj',
                'mermaid',
                'json',
            ] as const) {
                expect(args(format, { ...UNSET, split: '2027-05-01' }), format).not.toContain(
                    '--split',
                );
            }
            expect(args('pdf', UNSET)).not.toContain('--split');
        });
    });
});

describe('nowline.export.background', () => {
    const inspectWith =
        (values: Record<string, unknown>): SettingInspector =>
        <T>(key: string) =>
            key in values
                ? ({ globalValue: values[key] } as SettingInspection<T>)
                : ({ defaultValue: undefined } as unknown as SettingInspection<T>);

    it('is unset until the user sets it, so an untouched setting defers to the config file', () => {
        expect(readExportSettings(inspectWith({})).background).toBeUndefined();
        expect(readExportSettings(inspectWith({ background: 'none' })).background).toBe('none');
        expect(resolveExportOptions({ settings: UNSET, rc: {} }).background).toBeUndefined();
        const filed = resolveExportOptions({ settings: UNSET, rc: { background: 'none' } });
        expect(filed.background).toBe('none');
        expect(filed.sources?.background).toEqual({ kind: 'rc', key: 'background' });
    });

    it('lets the setting win over the config file, naming itself', () => {
        const options = resolveExportOptions({
            settings: { ...UNSET, background: 'theme' },
            rc: { background: 'none' },
        });
        expect(options.background).toBe('theme');
        expect(options.sources?.background).toEqual({
            kind: 'setting',
            name: 'nowline.export.background',
        });
        expect(
            resolveExportOptions({
                settings: { ...UNSET, background: 'none' },
                rc: { background: 'theme' },
            }).background,
        ).toBe('none');
    });

    it('reports a bad config value only for the formats that read it', () => {
        const options = resolveExportOptions({
            settings: UNSET,
            rc: { background: 'white' },
            rcPath: '/work/.config/nowline.yaml',
        });
        expect(options.background).toBeUndefined();
        expect(options.problems).toEqual([
            {
                message:
                    'Invalid config background "white": must be a background (theme, none). Using the built-in default instead.',
                file: '/work/.config/nowline.yaml',
                readBy: ['svg', 'png', 'pptx'],
            },
        ]);
    });

    it('is read for svg, png and pptx only, so a config file can set it and still export PDF', () => {
        const options = resolveExportOptions({ settings: UNSET, rc: { background: 'none' } });
        for (const format of ['svg', 'png', 'pptx']) {
            expect(backgroundFor(options, format), format).toBe('none');
        }
        for (const format of ['pdf', 'html', 'xlsx', 'msproj', 'mermaid', 'json']) {
            expect(backgroundFor(options, format), format).toBeUndefined();
        }
        expect(
            backgroundFor(
                resolveExportOptions({ settings: UNSET, rc: { background: 'theme' } }),
                'svg',
            ),
        ).toBeUndefined();
    });

    describe('in-process export', () => {
        const SOURCE =
            'nowline v1\n\nroadmap r "R" start:2026-03-02\n\nswimlane a "A"\n  item x duration:2w\n';
        const source = {
            text: SOURCE,
            sourcePath: path.join(process.cwd(), 'r.nowline'),
            options: {
                theme: 'light',
                today: new Date(Date.UTC(2026, 2, 9)),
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
        } as unknown as Parameters<typeof exportInProcess>[0];
        const svg = async (settings: ExportSettings, rc: Record<string, unknown>) => {
            const options = resolveExportOptions({ settings, rc });
            const result = await exportInProcess(source, 'svg', settings, options);
            return String(result.rendered);
        };

        it('leaves the canvas rect out under none, from the setting or the config file', async () => {
            const plain = await svg(UNSET, {});
            expect(plain).toMatch(/<\/defs><rect [^>]*x="0" y="0"/);
            expect(await svg({ ...UNSET, background: 'none' }, {})).not.toMatch(/<\/defs><rect /);
            expect(await svg(UNSET, { background: 'none' })).not.toMatch(/<\/defs><rect /);
            expect(await svg({ ...UNSET, background: 'theme' }, { background: 'none' })).toBe(
                plain,
            );
        });

        it('refuses an explicit setting for pdf, and ignores the config file key', async () => {
            const settings = { ...UNSET, background: 'none' };
            await expect(
                exportInProcess(
                    source,
                    'pdf',
                    settings,
                    resolveExportOptions({ settings, rc: {} }),
                ),
            ).rejects.toThrow(
                'nowline.export.background none applies to svg, png and pptx, not pdf.',
            );
            const fromFile = resolveExportOptions({ settings: UNSET, rc: { background: 'none' } });
            const result = await exportInProcess(source, 'pdf', UNSET, fromFile);
            expect(result.isBinary).toBe(true);
        });
    });

    describe('--background for an external CLI', () => {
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
        const args = (format: ExportTarget['format'], settings: ExportSettings) =>
            buildCliArgs(target(format), 'plan.nowline', `out.${format}`, settings, RESOLVED);

        it('passes the setting only when it is set', () => {
            expect(args('svg', { ...UNSET, background: 'none' })).toEqual(
                expect.arrayContaining(['--background', 'none']),
            );
            expect(args('png', { ...UNSET, background: 'theme' })).toEqual(
                expect.arrayContaining(['--background', 'theme']),
            );
            expect(args('svg', UNSET)).not.toContain('--background');
        });
    });
});

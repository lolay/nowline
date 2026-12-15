// The export-only options resolve over the `nowline.export.*` settings the user
// set, then the `.nowlinerc`, then the kernel's defaults (specs/ide.md §
// Configuration), and an external CLI run is handed only the settings the user
// set. These pin the resolution, the `inspect` reading and the CLI arguments.

import { describe, expect, it } from 'vitest';
import {
    type ExportSettings,
    explicitValue,
    readExportSettings,
    resolveExportOptions,
    type SettingInspection,
    type SettingInspector,
} from '../src/export/export-options.js';
import {
    buildCliArgs,
    defaultExportTarget,
    EXPORT_TARGETS,
    type ExportTarget,
} from '../src/export/export-targets.js';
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
            fontSans: undefined,
            fontMono: undefined,
            headlessFonts: undefined,
            pngScale: undefined,
            msprojStart: undefined,
            width: 0,
        });
    });

    it('reads a setting the user set, even one equal to its default', () => {
        const settings = readExportSettings(
            inspectWith({
                'pdf.pageSize': 'letter',
                'png.scale': 1,
                'fonts.headless': false,
                width: 900,
                cliPath: '/opt/nowline',
            }),
        );
        expect(settings.pdfPageSize).toBe('letter');
        expect(settings.pngScale).toBe(1);
        expect(settings.headlessFonts).toBe(false);
        expect(settings.width).toBe(900);
        expect(settings.cliPath).toBe('/opt/nowline');
    });
});

describe('resolveExportOptions', () => {
    it('leaves everything unset with no setting and no rc', () => {
        expect(resolveExportOptions({ settings: UNSET, rc: {} })).toStrictEqual({
            pageSize: undefined,
            orientation: undefined,
            marginPt: undefined,
            fontSans: undefined,
            fontMono: undefined,
            rcFontSans: undefined,
            rcFontMono: undefined,
            headless: false,
            useSystemFonts: false,
            defaultFormat: undefined,
            problems: [],
        });
    });

    it('fills every option from the rc when no setting is set', () => {
        const options = resolveExportOptions({
            settings: UNSET,
            rc: {
                pdfPageSize: 'a4',
                pdfOrientation: 'Landscape',
                pdfMargin: '0.5in',
                fontSans: '/fonts/sans.ttf',
                fontMono: '/fonts/mono.ttf',
                headlessFonts: true,
                useSystemFonts: true,
                defaultFormat: 'pdf',
            },
        });
        expect(options.pageSize).toEqual({ kind: 'preset', name: 'a4' });
        expect(options.orientation).toBe('landscape');
        expect(options.marginPt).toBe(36);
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
            settings: { ...UNSET, pdfPageSize: 'legal', fontSans: '/set.ttf', headlessFonts: true },
            rc: { pdfPageSize: 'a4', pdfOrientation: 'portrait', fontSans: '/rc.ttf' },
        });
        expect(options.pageSize).toEqual({ kind: 'preset', name: 'legal' });
        expect(options.fontSans).toBe('/set.ttf');
        expect(options.rcFontSans).toBe('/rc.ttf');
        expect(options.orientation).toBe('portrait');
        expect(options.headless).toBe(true);
    });

    it('reads an empty string setting as unset, so the rc applies', () => {
        const options = resolveExportOptions({
            settings: { ...UNSET, pdfPageSize: '', pdfMargin: '', fontSans: '' },
            rc: { pdfPageSize: 'a4', pdfMargin: 20, fontSans: '/rc.ttf' },
        });
        expect(options.pageSize).toEqual({ kind: 'preset', name: 'a4' });
        expect(options.marginPt).toBe(20);
        expect(options.fontSans).toBeUndefined();
        expect(options.rcFontSans).toBe('/rc.ttf');
    });

    it('ignores the rc when the caller passes none (nowline.ignoreRcFile)', () => {
        const options = resolveExportOptions({ settings: UNSET, rc: {} });
        expect(options.pageSize).toBeUndefined();
        expect(options.defaultFormat).toBeUndefined();
    });

    describe('a bad value', () => {
        it('in the rc is reported by its key with the file, and the option falls back', () => {
            const options = resolveExportOptions({
                settings: UNSET,
                rc: { pdfOrientation: 'sideways', pdfMargin: 'wide' },
                rcPath: '/work/.nowlinerc',
            });
            expect(options.orientation).toBeUndefined();
            expect(options.marginPt).toBeUndefined();
            expect(options.problems.map((p) => p.message)).toEqual([
                'Invalid .nowlinerc pdfOrientation "sideways": must be an orientation (portrait, landscape, auto). Using the built-in default instead.',
                expect.stringMatching(
                    /^Invalid \.nowlinerc pdfMargin "wide": .*Using the built-in default instead\.$/,
                ),
            ]);
            expect(options.problems.every((p) => p.file === '/work/.nowlinerc')).toBe(true);
        });

        it('in a setting is reported by the setting, with no file to open', () => {
            const options = resolveExportOptions({
                settings: { ...UNSET, pdfPageSize: 'a7' },
                rc: { pdfPageSize: 'a4' },
                rcPath: '/work/.nowlinerc',
            });
            // A bad setting hides the rc value, as a bad width setting does for the preview.
            expect(options.pageSize).toBeUndefined();
            expect(options.problems).toHaveLength(1);
            expect(options.problems[0]?.message).toMatch(
                /^Invalid nowline\.export\.pdf\.pageSize "a7": /,
            );
            expect(options.problems[0]?.file).toBeUndefined();
        });

        it('does not hide a valid setting behind a bad rc value', () => {
            const options = resolveExportOptions({
                settings: { ...UNSET, pdfOrientation: 'landscape' },
                rc: { pdfOrientation: 'sideways' },
            });
            expect(options.orientation).toBe('landscape');
            expect(options.problems).toEqual([]);
        });
    });
});

describe('defaultExportTarget', () => {
    it('picks the target an rc defaultFormat names, case-insensitively', () => {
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

    it('passes the page settings to pptx as to pdf, and nothing else for it', () => {
        const flags = args('pptx', { ...UNSET, pdfPageSize: 'a4', pdfMargin: '10' });
        expect(flags).toEqual(expect.arrayContaining(['-f', 'pptx', '--page-size', 'a4']));
        expect(flags).toEqual(expect.arrayContaining(['--margin', '10']));
        expect(flags.join(' ')).not.toMatch(/--(font-sans|font-mono|headless|scale|start)\b/);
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

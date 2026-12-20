import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseArgv } from '../../src/cli/args.js';
import { formatOptionError, resolveCliOptions } from '../../src/cli/options.js';
import { CliError, ExitCode } from '../../src/io/exit-codes.js';

function resolve(argv: string[], rc: Record<string, unknown> | null = null, configRoot?: string) {
    return resolveCliOptions(parseArgv(['in.nowline', ...argv]), rc, { configRoot });
}

function failure(fn: () => void): string {
    try {
        fn();
    } catch (err) {
        if (err instanceof CliError) return err.message;
        throw err;
    }
    throw new Error('expected a CliError');
}

describe('resolveCliOptions', () => {
    it('reads flag, then rc, then the default for the shared options', () => {
        expect(resolve([]).surface.theme).toBe('light');
        expect(resolve([], { theme: 'Dark', width: 900 }).surface).toMatchObject({
            theme: 'dark',
            width: 900,
        });
        expect(
            resolve(['--theme', 'greyscale', '-w', '1000'], { theme: 'dark', width: 900 }).surface,
        ).toMatchObject({ theme: 'grayscale', width: 1000 });
    });

    it('treats an empty --theme as not passed, so the rc theme applies', () => {
        expect(resolve(['--theme', ''], { theme: 'dark' }).surface.theme).toBe('dark');
    });

    it('lets a valid flag hide an invalid rc value', () => {
        const options = resolve(['--width', '800'], { width: 'wide' });
        expect(() => options.assertValid()).not.toThrow();
        expect(options.surface.width).toBe(800);
    });

    it('reads the CLI-only rc keys and ignores values of the wrong type', () => {
        const options = resolve([], {
            format: 'png',
            'font-sans': 'Inter',
            'font-mono': 7,
            headless: true,
            'use-system-fonts': 'yes',
            locale: 'fr',
            pdf: { orientation: 'Landscape', margin: '1in' },
        });
        expect(options).toMatchObject({
            defaultFormat: 'png',
            fontSans: undefined,
            rcFontSans: 'Inter',
            rcFontMono: undefined,
            headless: true,
            useSystemFonts: false,
            rcLocale: 'fr',
        });
        expect(options.page('pdf')).toEqual({
            orientation: 'landscape',
            margin: { top: 72, right: 72, bottom: 72, left: 72 },
        });
    });

    it("reads each paged format's own rc block, and nothing for other formats", () => {
        const rc = {
            pdf: { 'page-size': 'a4', margin: 18 },
            pptx: { 'page-size': '10x7.5in', margin: '1in' },
        };
        const all = (points: number) => ({
            top: points,
            right: points,
            bottom: points,
            left: points,
        });
        expect(resolve([], rc).page('pdf')).toEqual({
            pageSize: { kind: 'preset', name: 'a4' },
            margin: all(18),
        });
        expect(resolve([], rc).page('pptx')).toEqual({
            pageSize: {
                kind: 'custom',
                width: { value: 10, unit: 'in' },
                height: { value: 7.5, unit: 'in' },
            },
            margin: all(72),
        });
        expect(resolve([], rc).page('svg')).toEqual({});
        // The flags apply to whichever format is exported.
        expect(resolve(['--margin', '0.25in'], rc).page('pptx').margin).toEqual(all(18));
    });

    it('reads each format in its own grammar (specs/paged-export.md D5)', () => {
        const pptx = resolve(['--page-size', '16:9', '--margin', 'title-only']);
        expect(pptx.page('pptx')).toEqual({
            pageSize: { kind: 'ratio', width: 16, height: 9 },
            margin: 'title-only',
        });
        expect(() => pptx.assertExportSettingsValid('pptx')).not.toThrow();
        expect(failure(() => pptx.assertExportSettingsValid('pdf'))).toBe(
            'nowline: invalid --page-size "16:9" for pdf. Expected letter (default), legal, tabloid, ledger, a1-a5, b3-b5, content, or WxH with a unit (8.5x11in, 210x297mm).',
        );
        const letter = resolve(['--page-size', 'letter']);
        expect(failure(() => letter.assertExportSettingsValid('pptx'))).toBe(
            'nowline: invalid --page-size "letter" for pptx. Expected widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, or content.',
        );
        const named = resolve(['--margin', 'title-only']);
        expect(failure(() => named.assertExportSettingsValid('pdf'))).toBe(
            'nowline: invalid --margin "title-only": title-only is a PowerPoint margin; pdf takes 1 to 4 lengths (0.5in, or 1in,0.5in)',
        );
        expect(resolve(['--margin', '1in,0.5in']).page('pdf').margin).toEqual({
            top: 72,
            right: 36,
            bottom: 72,
            left: 36,
        });
        const slide = resolve(['--page-size', '60x10in']);
        expect(failure(() => slide.assertExportSettingsValid('pptx'))).toBe(
            'nowline: invalid --page-size "60x10in": the slide would be 60x10in; each side must be 1 to 56 in',
        );
    });

    it('lets a flag override a CLI-only rc key', () => {
        const options = resolve(['--font-sans', 'Lato', '--headless'], { 'font-sans': 'Inter' });
        expect(options).toMatchObject({ fontSans: 'Lato', rcFontSans: 'Inter', headless: true });
    });

    it('keeps the rc fonts out of the flag fonts, so the env can rank between them', () => {
        const options = resolve(['--font-mono', 'Fira'], {
            'font-sans': 'Inter',
            'font-mono': 'Hack',
        });
        expect(options).toMatchObject({
            fontSans: undefined,
            fontMono: 'Fira',
            rcFontSans: 'Inter',
            rcFontMono: 'Hack',
        });
    });

    it('anchors the default now-line in the --timezone zone', () => {
        const clock = () => new Date('2026-02-09T23:30:00Z');
        const args = parseArgv(['in.nowline', '--timezone', '+05:00']);
        expect(resolveCliOptions(args, null, { clock }).surface.today).toEqual(
            new Date(Date.UTC(2026, 1, 10)),
        );
    });

    it('suppresses the now-line for --now -', () => {
        expect(resolve(['--now', '-']).surface.today).toBeUndefined();
    });
});

describe('resolveCliOptions errors', () => {
    it('reports theme, then timezone, then now, then width, then non-working', () => {
        const steps: Array<[string[], RegExp]> = [
            [['--theme', 'x', '--timezone', 'nowhere', '--now', 'y', '-w', 'z'], /--theme "x"/],
            [['--timezone', 'nowhere', '--now', 'y', '-w', 'z'], /unrecognised timezone/],
            [['--now', 'y', '-w', 'z', '--non-working', 'w'], /--now "y"/],
            [['-w', 'z', '--non-working', 'w'], /--width "z"/],
            [['--non-working', 'w'], /--non-working "w"/],
        ];
        for (const [argv, pattern] of steps) {
            expect(failure(() => resolve(argv).assertValid())).toMatch(pattern);
        }
    });

    it('names the flag or rc key and uses the CLI templates', () => {
        expect(failure(() => resolve(['-w', 'abc']).assertValid())).toBe(
            'nowline: invalid --width "abc". Must be an integer ≥ 320.',
        );
        expect(failure(() => resolve([], { theme: 'sepia' }).assertValid())).toBe(
            'nowline: invalid config theme "sepia". Expected light, dark, or grayscale.',
        );
        expect(failure(() => resolve(['--now', 'soon']).assertValid())).toBe(
            'nowline: invalid --now "soon". Expected YYYY-MM-DD, YYYY-MM-DDTHH:MM:SS[Z|±HH:MM], or "-".',
        );
        expect(failure(() => resolve(['--now', '2026-02-30']).assertValid())).toBe(
            'nowline: invalid --now "2026-02-30". Expected a real calendar date.',
        );
        expect(failure(() => resolve(['--non-working', 'maybe']).assertValid())).toBe(
            'nowline: invalid --non-working "maybe". Expected hide or show.',
        );
    });

    it('rejects an impossible --now as an input error instead of rolling it over', () => {
        const options = resolve(['--now', '2026-02-30']);
        expect(() => options.assertValid()).toThrow(
            expect.objectContaining({ exitCode: ExitCode.InputError }),
        );
    });

    it('holds a bad --start back until assertExportSettingsValid', () => {
        const options = resolve(['--start', 'notadate']);
        expect(() => options.assertValid()).not.toThrow();
        expect(failure(() => options.assertExportSettingsValid('svg'))).toBe(
            'nowline: invalid --start "notadate". Expected YYYY-MM-DD, a real calendar date.',
        );
        expect(() =>
            resolve(['--start', '2026-02-30']).assertExportSettingsValid('msproj'),
        ).toThrow(expect.objectContaining({ exitCode: ExitCode.InputError }));
        expect(resolve(['--start', '2027-03-01']).start).toBe('2027-03-01');
    });

    it('holds the page settings back until assertExportSettingsValid', () => {
        const options = resolve(['--orientation', 'sideways'], { pdf: { margin: 'wide' } });
        expect(() => options.assertValid()).not.toThrow();
        expect(failure(() => options.assertExportSettingsValid('pdf'))).toBe(
            'nowline: invalid --orientation "sideways". Expected portrait, landscape, or auto.',
        );
        const margin = resolve([], { pdf: { margin: 'wide' } });
        expect(failure(() => margin.assertExportSettingsValid('pdf'))).toMatch(
            /^nowline: invalid config pdf\.margin "wide": /,
        );
        // Another format's block is not read, so its bad value is not reported.
        expect(() => margin.assertExportSettingsValid('pptx')).not.toThrow();
        expect(() => margin.assertExportSettingsValid('svg')).not.toThrow();
    });

    it('rejects a page flag with a format that does not page (specs/paged-export.md Q3)', () => {
        expect(
            failure(() => resolve(['--page-size', 'letter']).assertExportSettingsValid('svg')),
        ).toBe('nowline: --page-size applies to pdf and pptx output, not svg.');
        expect(failure(() => resolve(['--margin', '1in']).assertExportSettingsValid('png'))).toBe(
            'nowline: --margin applies to pdf and pptx output, not png.',
        );
        expect(
            failure(() => resolve(['--orientation', 'auto']).assertExportSettingsValid('json')),
        ).toBe('nowline: --orientation applies to pdf output, not json.');
        // An empty value counts as not given.
        expect(() => resolve(['--page-size', '']).assertExportSettingsValid('svg')).not.toThrow();
    });

    it('rejects --orientation with pptx', () => {
        expect(
            failure(() => resolve(['--orientation', 'portrait']).assertExportSettingsValid('pptx')),
        ).toBe(
            "nowline: --orientation applies to pdf only; a PowerPoint slide's shape comes from --page-size.",
        );
        expect(() =>
            resolve(['--page-size', '10x7.5in', '--margin', '1in']).assertExportSettingsValid(
                'pptx',
            ),
        ).not.toThrow();
    });

    it('reads --pages over the rc pdf: pages, for pdf only', () => {
        expect(resolve(['--pages', 'auto']).page('pdf').pages).toBe('auto');
        expect(resolve([], { pdf: { pages: 'auto' } }).page('pdf').pages).toBe('auto');
        expect(resolve(['--pages', '1'], { pdf: { pages: 'auto' } }).page('pdf').pages).toBe(1);
        expect(resolve([], { pdf: { pages: 1 } }).page('pdf').pages).toBe(1);
        expect(resolve([]).page('pdf').pages).toBeUndefined();
        expect(resolve(['--pages', 'auto']).page('pptx').pages).toBeUndefined();
        expect(failure(() => resolve(['--pages', '3']).assertExportSettingsValid('pdf'))).toBe(
            'nowline: invalid --pages "3". Expected 1 or auto.',
        );
    });

    it('rejects --pages with pptx, which always splits, and with a format that does not page', () => {
        expect(failure(() => resolve(['--pages', 'auto']).assertExportSettingsValid('pptx'))).toBe(
            'nowline: --pages applies to pdf only; PowerPoint export always splits when the text would fall below the floor (--min-text-size, default 8 pt).',
        );
        expect(failure(() => resolve(['--pages', '1']).assertExportSettingsValid('svg'))).toBe(
            'nowline: --pages applies to pdf output, not svg.',
        );
        // The rc key is simply not read for pptx.
        expect(() =>
            resolve([], { pdf: { pages: 'auto' } }).assertExportSettingsValid('pptx'),
        ).not.toThrow();
    });

    it('reads --min-text-size over the rc block of the format, in points', () => {
        expect(resolve(['--min-text-size', '7.5pt']).page('pptx').minTextSize).toBe(7.5);
        expect(resolve([], { pptx: { 'min-text-size': 10 } }).page('pptx').minTextSize).toBe(10);
        expect(
            resolve(['--min-text-size', '9'], { pptx: { 'min-text-size': 10 } }).page('pptx')
                .minTextSize,
        ).toBe(9);
        // Each format reads its own block.
        const rc = { pdf: { 'min-text-size': 5 }, pptx: { 'min-text-size': 10 } };
        expect(resolve([], rc).page('pdf').minTextSize).toBe(5);
        expect(resolve([], rc).page('pptx').minTextSize).toBe(10);
        expect(resolve([]).page('pptx').minTextSize).toBeUndefined();
        expect(resolve(['--min-text-size', '9']).page('svg')).toEqual({});
    });

    it('rejects a bad --min-text-size, naming the flag or the config key', () => {
        const message = 'Expected a size in points from 1 to 24, like 8 or 7.5pt.';
        expect(
            failure(() => resolve(['--min-text-size', '30']).assertExportSettingsValid('pptx')),
        ).toBe(`nowline: invalid --min-text-size "30". ${message}`);
        expect(
            failure(() =>
                resolve([], { pptx: { 'min-text-size': 0 } }).assertExportSettingsValid('pptx'),
            ),
        ).toBe(`nowline: invalid config pptx.min-text-size "0". ${message}`);
    });

    it('rejects --min-text-size with a format that does not page', () => {
        expect(
            failure(() => resolve(['--min-text-size', '8']).assertExportSettingsValid('svg')),
        ).toBe('nowline: --min-text-size applies to pdf and pptx output, not svg.');
        expect(() =>
            resolve(['--min-text-size', '8']).assertExportSettingsValid('pptx'),
        ).not.toThrow();
    });

    it('rejects --min-text-size with PDF unless --pages resolves to auto, but not the rc key', () => {
        const q3 = 'nowline: --min-text-size applies to pdf with --pages auto, and to pptx.';
        expect(
            failure(() => resolve(['--min-text-size', '8']).assertExportSettingsValid('pdf')),
        ).toBe(q3);
        expect(
            failure(() =>
                resolve(['--min-text-size', '8', '--pages', '1']).assertExportSettingsValid('pdf'),
            ),
        ).toBe(q3);
        expect(() =>
            resolve(['--min-text-size', '8', '--pages', 'auto']).assertExportSettingsValid('pdf'),
        ).not.toThrow();
        expect(() =>
            resolve(['--min-text-size', '8'], { pdf: { pages: 'auto' } }).assertExportSettingsValid(
                'pdf',
            ),
        ).not.toThrow();
        // A stored preference is simply unused with one page.
        expect(() =>
            resolve([], { pdf: { 'min-text-size': 8 } }).assertExportSettingsValid('pdf'),
        ).not.toThrow();
    });
});

describe('formatOptionError', () => {
    it('joins a page-size detail after a colon', () => {
        const message = formatOptionError({
            key: 'pageSize',
            source: { kind: 'rc', key: 'pdf.page-size' },
            raw: 'huge',
            detail: 'unknown preset',
        });
        expect(message).toBe('nowline: invalid config pdf.page-size "huge": unknown preset');
    });
});

describe('theme', () => {
    it('resolves flag, then rc, then light', () => {
        expect(resolve(['-t', 'dark'], { theme: 'grayscale' }).surface.theme).toBe('dark');
        expect(resolve([], { theme: 'GREYSCALE' }).surface.theme).toBe('grayscale');
        expect(resolve(['--theme', ''], {}).surface.theme).toBe('light');
    });

    it('names the source of a bad value', () => {
        expect(failure(() => resolve(['--theme', 'x']).assertValid())).toBe(
            'nowline: invalid --theme "x". Expected light, dark, or grayscale.',
        );
        expect(failure(() => resolve([], { theme: 'x' }).assertValid())).toBe(
            'nowline: invalid config theme "x". Expected light, dark, or grayscale.',
        );
    });
});

describe('asset root', () => {
    const repo = path.resolve('/repo');
    const rcPath = repo; // the config root: the directory holding .config

    it('is unset when neither the flag nor the rc sets it', () => {
        expect(resolve([], {}, rcPath).assetRoot).toBeUndefined();
        expect(
            resolve(['--asset-root', ''], { 'asset-root': 'assets' }, rcPath).assetRoot,
        ).toBeUndefined();
    });

    it('resolves a relative config value against the config root', () => {
        expect(resolve([], { 'asset-root': 'assets' }, rcPath).assetRoot).toBe(
            path.join(repo, 'assets'),
        );
        expect(resolve([], { 'asset-root': '../shared' }, rcPath).assetRoot).toBe(
            path.resolve('/shared'),
        );
    });

    it('keeps an absolute rc value', () => {
        const abs = path.resolve('/srv/assets');
        expect(resolve([], { 'asset-root': abs }, rcPath).assetRoot).toBe(abs);
    });

    it('resolves a flag against the working directory and lets it win', () => {
        const options = resolve(['--asset-root', 'flagged'], { 'asset-root': 'assets' }, rcPath);
        expect(options.assetRoot).toBe(path.resolve('flagged'));
    });

    it('rejects a non-string rc value, naming the key, unless a flag wins', () => {
        const bad = resolve([], { 'asset-root': 5 }, rcPath);
        expect(failure(() => bad.assertValid())).toBe(
            'nowline: invalid config asset-root "5". Must be a directory path.',
        );
        expect(() =>
            resolve(['--asset-root', 'x'], { 'asset-root': 5 }, rcPath).assertValid(),
        ).not.toThrow();
    });

    it("resolves a flag against the caller's working directory when it passes one", () => {
        const cwd = path.resolve('/work');
        const options = resolveCliOptions(
            parseArgv(['in.nowline', '--asset-root', 'flagged']),
            { 'asset-root': 'assets' },
            { configRoot: rcPath, cwd },
        );
        expect(options.assetRoot).toBe(path.join(cwd, 'flagged'));
        const fromRc = resolveCliOptions(
            parseArgv(['in.nowline']),
            { 'asset-root': 'assets' },
            { configRoot: rcPath, cwd },
        );
        expect(fromRc.assetRoot).toBe(path.join(repo, 'assets'));
    });
});

describe('--until', () => {
    const DRAWN = ['svg', 'png', 'pdf', 'pptx', 'html'];
    const NOT_DRAWN = ['xlsx', 'msproj', 'mermaid', 'json', 'nowline'];
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

    it('reads a flag date as UTC midnight, for every drawn format', () => {
        const options = resolve(['--until', '2027-06-30']);
        for (const format of DRAWN) expect(options.untilFor(format)).toEqual(day('2027-06-30'));
        expect(() => options.assertUntilValid('svg')).not.toThrow();
    });

    it('is unset by default, and `-` clears a config value', () => {
        expect(resolve([]).untilFor('svg')).toBeUndefined();
        expect(resolve(['--until', '-'], { until: '2027-06-30' }).untilFor('svg')).toBeUndefined();
    });

    it('reads the config key, quoted or as the Date YAML makes of a bare date', () => {
        expect(resolve([], { until: '2027-06-30' }).untilFor('pdf')).toEqual(day('2027-06-30'));
        expect(resolve([], { until: day('2027-06-30') }).untilFor('pdf')).toEqual(
            day('2027-06-30'),
        );
    });

    it('lets the flag win over the config key', () => {
        const options = resolve(['--until', '2026-12-31'], { until: '2027-06-30' });
        expect(options.untilFor('svg')).toEqual(day('2026-12-31'));
    });

    it('is a usage error for anything but a real YYYY-MM-DD day', () => {
        for (const bad of ['soon', '2026-02-30', '2026-2-3', '2026-01-15T09:00:00Z']) {
            const options = resolve(['--until', bad]);
            // Held back, like --start, until the format is known.
            expect(() => options.assertValid()).not.toThrow();
            expect(
                failure(() => options.assertExportSettingsValid('svg')),
                bad,
            ).toBe('nowline: --until must be YYYY-MM-DD, a real calendar date');
            expect(() => options.assertExportSettingsValid('svg')).toThrow(
                expect.objectContaining({ exitCode: ExitCode.InputError }),
            );
        }
    });

    it('names the config key when the file holds the bad value', () => {
        expect(
            failure(() => resolve([], { until: 'later' }).assertExportSettingsValid('pdf')),
        ).toBe('nowline: config until must be YYYY-MM-DD, a real calendar date');
    });

    it.each(NOT_DRAWN)(
        'refuses an explicit --until with %s, naming the drawn formats',
        (format) => {
            const options = resolve(['--until', '2027-06-30']);
            expect(failure(() => options.assertExportSettingsValid(format))).toBe(
                `nowline: --until applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
            expect(() => options.assertExportSettingsValid(format)).toThrow(
                expect.objectContaining({ exitCode: ExitCode.InputError }),
            );
            expect(options.untilFor(format)).toBeUndefined();
        },
    );

    it.each(NOT_DRAWN)('does not read the config key for %s, bad or not', (format) => {
        for (const until of ['2027-06-30', 'later']) {
            const options = resolve([], { until });
            expect(() => options.assertExportSettingsValid(format)).not.toThrow();
            expect(options.untilFor(format)).toBeUndefined();
        }
    });

    it('lets `--until -` through with a format that does not draw', () => {
        expect(() => resolve(['--until', '-']).assertExportSettingsValid('xlsx')).not.toThrow();
    });
});

describe('--from', () => {
    const DRAWN = ['svg', 'png', 'pdf', 'pptx', 'html'];
    const NOT_DRAWN = ['xlsx', 'msproj', 'mermaid', 'json', 'nowline'];
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

    it('reads a flag date as UTC midnight, for every drawn format', () => {
        const options = resolve(['--from', '2027-07-01']);
        for (const format of DRAWN) expect(options.fromFor(format)).toEqual(day('2027-07-01'));
        expect(() => options.assertFromValid('svg')).not.toThrow();
    });

    it('is unset by default, and `-` clears a config value', () => {
        expect(resolve([]).fromFor('svg')).toBeUndefined();
        expect(resolve(['--from', '-'], { from: '2027-07-01' }).fromFor('svg')).toBeUndefined();
    });

    it('reads the config key, quoted or as the Date YAML makes of a bare date', () => {
        expect(resolve([], { from: '2027-07-01' }).fromFor('pdf')).toEqual(day('2027-07-01'));
        expect(resolve([], { from: day('2027-07-01') }).fromFor('pdf')).toEqual(day('2027-07-01'));
    });

    it('lets the flag win over the config key', () => {
        const options = resolve(['--from', '2026-12-31'], { from: '2027-07-01' });
        expect(options.fromFor('svg')).toEqual(day('2026-12-31'));
    });

    it('is independent of --start, the MS Project start date', () => {
        const options = resolve(['--from', '2027-07-01', '--start', '2027-01-04']);
        expect(options.fromFor('svg')).toEqual(day('2027-07-01'));
        expect(options.start).toBe('2027-01-04');
        expect(resolve(['--start', '2027-01-04']).fromFor('svg')).toBeUndefined();
    });

    it('is a usage error for anything but a real YYYY-MM-DD day', () => {
        for (const bad of ['soon', '2026-02-30', '2026-2-3', '2026-01-15T09:00:00Z']) {
            const options = resolve(['--from', bad]);
            // Held back, like --start and --until, until the format is known.
            expect(() => options.assertValid()).not.toThrow();
            expect(
                failure(() => options.assertExportSettingsValid('svg')),
                bad,
            ).toBe('nowline: --from must be YYYY-MM-DD, a real calendar date');
            expect(() => options.assertExportSettingsValid('svg')).toThrow(
                expect.objectContaining({ exitCode: ExitCode.InputError }),
            );
            expect(
                failure(() => options.assertFromValid('svg')),
                bad,
            ).toBe('nowline: --from must be YYYY-MM-DD, a real calendar date');
        }
    });

    it('names the config key when the file holds the bad value', () => {
        expect(failure(() => resolve([], { from: 'later' }).assertExportSettingsValid('pdf'))).toBe(
            'nowline: config from must be YYYY-MM-DD, a real calendar date',
        );
    });

    it.each(NOT_DRAWN)('refuses an explicit --from with %s, naming the drawn formats', (format) => {
        const options = resolve(['--from', '2027-07-01']);
        expect(failure(() => options.assertExportSettingsValid(format))).toBe(
            `nowline: --from applies to svg, png, pdf, pptx and html, not ${format}.`,
        );
        expect(() => options.assertExportSettingsValid(format)).toThrow(
            expect.objectContaining({ exitCode: ExitCode.InputError }),
        );
        expect(options.fromFor(format)).toBeUndefined();
    });

    it.each(NOT_DRAWN)('does not read the config key for %s, bad or not', (format) => {
        for (const from of ['2027-07-01', 'later']) {
            const options = resolve([], { from });
            expect(() => options.assertExportSettingsValid(format)).not.toThrow();
            expect(options.fromFor(format)).toBeUndefined();
        }
    });

    it('lets `--from -` through with a format that does not draw', () => {
        expect(() => resolve(['--from', '-']).assertExportSettingsValid('xlsx')).not.toThrow();
    });

    it('reports a malformed explicit flag with xlsx as the format error first', () => {
        expect(failure(() => resolve(['--from', 'soon']).assertExportSettingsValid('xlsx'))).toBe(
            'nowline: --from applies to svg, png, pdf, pptx and html, not xlsx.',
        );
    });

    describe('beside --until', () => {
        it('accepts a window, and one day when the two are equal', () => {
            for (const [from, until] of [
                ['2027-05-01', '2027-08-31'],
                ['2027-06-30', '2027-06-30'],
            ]) {
                const options = resolve(['--from', from, '--until', until]);
                expect(() => options.assertExportSettingsValid('svg')).not.toThrow();
                expect(() => options.assertFromValid('svg')).not.toThrow();
            }
        });

        it('refuses a --from after --until, naming both flags', () => {
            const options = resolve(['--from', '2027-07-01', '--until', '2027-06-30']);
            expect(failure(() => options.assertExportSettingsValid('svg'))).toBe(
                'nowline: --from 2027-07-01 is after --until 2027-06-30',
            );
            expect(() => options.assertExportSettingsValid('pdf')).toThrow(
                expect.objectContaining({ exitCode: ExitCode.InputError }),
            );
            expect(failure(() => options.assertFromValid('svg'))).toBe(
                'nowline: --from 2027-07-01 is after --until 2027-06-30',
            );
        });

        it('names the config file for a value that came from it', () => {
            expect(
                failure(() =>
                    resolve(['--from', '2027-07-01'], {
                        until: '2027-06-30',
                    }).assertExportSettingsValid('svg'),
                ),
            ).toBe('nowline: --from 2027-07-01 is after config until 2027-06-30');
            expect(
                failure(() =>
                    resolve(['--until', '2027-06-30'], {
                        from: day('2027-07-01'),
                    }).assertExportSettingsValid('svg'),
                ),
            ).toBe('nowline: config from 2027-07-01 is after --until 2027-06-30');
            expect(
                failure(() =>
                    resolve([], {
                        from: '2027-07-01',
                        until: '2027-06-30',
                    }).assertExportSettingsValid('svg'),
                ),
            ).toBe('nowline: config from 2027-07-01 is after config until 2027-06-30');
        });

        it('lets a flag clear the config value that made the order wrong', () => {
            expect(() =>
                resolve(['--until', '-'], {
                    from: '2027-07-01',
                    until: '2027-06-30',
                }).assertExportSettingsValid('svg'),
            ).not.toThrow();
            expect(() =>
                resolve(['--from', '2027-05-01'], {
                    from: '2027-07-01',
                    until: '2027-06-30',
                }).assertExportSettingsValid('svg'),
            ).not.toThrow();
        });

        it('does not read an out-of-order config pair for a format that does not draw', () => {
            expect(() =>
                resolve([], { from: '2027-07-01', until: '2027-06-30' }).assertExportSettingsValid(
                    'xlsx',
                ),
            ).not.toThrow();
        });
    });
});

describe('--split', () => {
    const PAGED = ['pdf', 'pptx'];
    const NOT_PAGED = ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json', 'nowline'];
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const DATES = [day('2027-05-01'), day('2027-09-01')];

    it('reads a comma-separated flag as UTC midnight dates, for pdf and pptx', () => {
        const options = resolve(['--split', '2027-05-01,2027-09-01']);
        for (const format of PAGED) {
            expect(options.splitFor(format)).toEqual(DATES);
            expect(() => options.assertExportSettingsValid(format)).not.toThrow();
        }
        expect(resolve(['--split', '2027-05-01, 2027-09-01']).splitFor('pdf')).toEqual(DATES);
        expect(resolve(['--split', '2027-05-01']).splitFor('pdf')).toEqual([day('2027-05-01')]);
    });

    it('is unset by default, and `-` clears a config value', () => {
        expect(resolve([]).splitFor('pdf')).toBeUndefined();
        expect(
            resolve(['--split', '-'], { split: ['2027-05-01'] }).splitFor('pdf'),
        ).toBeUndefined();
    });

    it('reads the config key as a list, a string, or the Date YAML makes of a bare date', () => {
        expect(resolve([], { split: ['2027-05-01', '2027-09-01'] }).splitFor('pdf')).toEqual(DATES);
        expect(resolve([], { split: DATES }).splitFor('pptx')).toEqual(DATES);
        expect(resolve([], { split: '2027-05-01,2027-09-01' }).splitFor('pdf')).toEqual(DATES);
        expect(resolve([], { split: day('2027-05-01') }).splitFor('pdf')).toEqual([
            day('2027-05-01'),
        ]);
        expect(resolve([], { split: [] }).splitFor('pdf')).toBeUndefined();
    });

    it('lets the flag win over the config key', () => {
        const options = resolve(['--split', '2027-06-01'], { split: ['2027-05-01', '2027-09-01'] });
        expect(options.splitFor('pdf')).toEqual([day('2027-06-01')]);
    });

    it('is a usage error for anything but real YYYY-MM-DD days', () => {
        for (const bad of [
            'soon',
            '2027-02-30',
            '2027-5-1',
            '2027-05-01,',
            ',2027-05-01',
            '2027-05-01 2027-09-01',
        ]) {
            const options = resolve(['--split', bad]);
            expect(() => options.assertValid()).not.toThrow();
            expect(
                failure(() => options.assertExportSettingsValid('pdf')),
                bad,
            ).toBe('nowline: --split must be dates YYYY-MM-DD, comma-separated');
            expect(() => options.assertExportSettingsValid('pptx')).toThrow(
                expect.objectContaining({ exitCode: ExitCode.InputError }),
            );
        }
    });

    it('names the config key when the file holds the bad value', () => {
        for (const split of ['later', ['2027-05-01', 'later'], 20270501]) {
            expect(failure(() => resolve([], { split }).assertExportSettingsValid('pdf'))).toBe(
                'nowline: config split must be dates YYYY-MM-DD, comma-separated',
            );
        }
    });

    it.each(NOT_PAGED)('refuses an explicit --split with %s, naming pdf and pptx', (format) => {
        const options = resolve(['--split', '2027-05-01']);
        expect(failure(() => options.assertExportSettingsValid(format))).toBe(
            `nowline: --split applies to pdf and pptx, not ${format}.`,
        );
        expect(() => options.assertExportSettingsValid(format)).toThrow(
            expect.objectContaining({ exitCode: ExitCode.InputError }),
        );
        expect(options.splitFor(format)).toBeUndefined();
    });

    it.each(NOT_PAGED)('does not read the config key for %s, bad or not', (format) => {
        for (const split of [['2027-05-01'], 'later', ['2027-09-01', '2027-05-01']]) {
            const options = resolve([], { split });
            expect(() => options.assertExportSettingsValid(format)).not.toThrow();
            expect(options.splitFor(format)).toBeUndefined();
        }
    });

    it('lets `--split -` through with a format that holds no pages', () => {
        expect(() => resolve(['--split', '-']).assertExportSettingsValid('svg')).not.toThrow();
    });

    it('reports a malformed explicit flag with svg as the format error first', () => {
        expect(failure(() => resolve(['--split', 'soon']).assertExportSettingsValid('svg'))).toBe(
            'nowline: --split applies to pdf and pptx, not svg.',
        );
    });

    describe('beside --from and --until', () => {
        it('refuses dates out of order or repeated, naming the one that does not follow', () => {
            const out = resolve(['--split', '2027-09-01,2027-05-01']);
            expect(failure(() => out.assertExportSettingsValid('pdf'))).toBe(
                'nowline: --split dates must be ascending with no repeats; 2027-05-01 follows 2027-09-01',
            );
            expect(() => out.assertExportSettingsValid('pptx')).toThrow(
                expect.objectContaining({ exitCode: ExitCode.InputError }),
            );
            expect(
                failure(() =>
                    resolve(['--split', '2027-05-01,2027-05-01']).assertExportSettingsValid('pdf'),
                ),
            ).toBe(
                'nowline: --split dates must be ascending with no repeats; 2027-05-01 follows 2027-05-01',
            );
            expect(
                failure(() =>
                    resolve([], { split: ['2027-09-01', '2027-05-01'] }).assertExportSettingsValid(
                        'pdf',
                    ),
                ),
            ).toBe(
                'nowline: config split dates must be ascending with no repeats; 2027-05-01 follows 2027-09-01',
            );
        });

        it('refuses a --from on or after the first date, naming each source', () => {
            expect(
                failure(() =>
                    resolve([
                        '--from',
                        '2027-05-01',
                        '--split',
                        '2027-05-01,2027-09-01',
                    ]).assertExportSettingsValid('pdf'),
                ),
            ).toBe('nowline: --from 2027-05-01 must be before the first --split date, 2027-05-01');
            expect(
                failure(() =>
                    resolve(['--split', '2027-05-01'], {
                        from: '2027-06-01',
                    }).assertExportSettingsValid('pdf'),
                ),
            ).toBe(
                'nowline: config from 2027-06-01 must be before the first --split date, 2027-05-01',
            );
            expect(
                failure(() =>
                    resolve(['--from', '2027-05-01'], {
                        split: ['2027-05-01'],
                    }).assertExportSettingsValid('pptx'),
                ),
            ).toBe(
                'nowline: --from 2027-05-01 must be before the first config split date, 2027-05-01',
            );
        });

        it('refuses an --until before the last date, and accepts one on it', () => {
            expect(
                failure(() =>
                    resolve([
                        '--until',
                        '2027-08-31',
                        '--split',
                        '2027-05-01,2027-09-01',
                    ]).assertExportSettingsValid('pdf'),
                ),
            ).toBe(
                'nowline: --until 2027-08-31 must be on or after the last --split date, 2027-09-01',
            );
            expect(
                failure(() =>
                    resolve(['--split', '2027-09-01'], {
                        until: '2027-08-31',
                    }).assertExportSettingsValid('pdf'),
                ),
            ).toBe(
                'nowline: config until 2027-08-31 must be on or after the last --split date, 2027-09-01',
            );
            expect(() =>
                resolve([
                    '--from',
                    '2027-04-01',
                    '--until',
                    '2027-09-01',
                    '--split',
                    '2027-05-01,2027-09-01',
                ]).assertExportSettingsValid('pdf'),
            ).not.toThrow();
        });

        it('does not check them for a format that does not read the key', () => {
            expect(() =>
                resolve([], {
                    from: '2027-06-01',
                    split: ['2027-05-01'],
                }).assertExportSettingsValid('svg'),
            ).not.toThrow();
        });
    });

    describe('with a content page size', () => {
        it.each(PAGED)('is refused with %s, by flag or by the format block', (format) => {
            expect(
                failure(() =>
                    resolve([
                        '--split',
                        '2027-05-01',
                        '--page-size',
                        'content',
                    ]).assertExportSettingsValid(format),
                ),
            ).toBe('nowline: --split needs a fixed page size, not --page-size content.');
            expect(
                failure(() =>
                    resolve(['--split', '2027-05-01'], {
                        [format]: { 'page-size': 'content' },
                    }).assertExportSettingsValid(format),
                ),
            ).toBe(
                `nowline: --split needs a fixed page size, not config ${format}.page-size content.`,
            );
            expect(
                failure(() =>
                    resolve(['--page-size', 'content'], {
                        split: ['2027-05-01'],
                    }).assertExportSettingsValid(format),
                ),
            ).toBe('nowline: config split needs a fixed page size, not --page-size content.');
            expect(() =>
                resolve(['--page-size', 'content']).assertExportSettingsValid(format),
            ).not.toThrow();
        });
    });
});

describe('windowSources', () => {
    it('names a flag by its flag and a config value by its key', () => {
        const options = resolve(['--from', '2027-05-01', '--page-size', 'content'], {
            until: '2027-09-01',
            split: ['2027-06-01'],
            pdf: { 'page-size': 'a4' },
        });
        expect(options.windowSources('pdf')).toStrictEqual({
            from: { kind: 'flag', name: '--from' },
            until: { kind: 'rc', key: 'until' },
            split: { kind: 'rc', key: 'split' },
            pageSize: { kind: 'flag', name: '--page-size' },
        });
    });

    it('takes the page size from the format block the render uses', () => {
        const options = resolve([], {
            pdf: { 'page-size': 'content' },
            pptx: { 'page-size': 'a4' },
        });
        expect(options.windowSources('pdf').pageSize).toStrictEqual({
            kind: 'rc',
            key: 'pdf.page-size',
        });
        expect(options.windowSources('pptx').pageSize).toStrictEqual({
            kind: 'rc',
            key: 'pptx.page-size',
        });
    });

    it('leaves out a value no layer set, and the page size of a format that holds no pages', () => {
        const options = resolve(['--until', '2027-09-01']);
        expect(options.windowSources('pdf')).toStrictEqual({
            until: { kind: 'flag', name: '--until' },
        });
        expect(resolve([], { pdf: { 'page-size': 'a4' } }).windowSources('svg')).toStrictEqual({});
    });
});

describe('--page-break', () => {
    const NOT_PAGED = ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json', 'nowline'];
    const IDS = ['docs', 'support'];

    it('reads a comma-separated flag for pdf and pptx, repeats and spaces dropped', () => {
        const options = resolve(['--page-break', 'docs, support,docs']);
        for (const format of ['pdf', 'pptx']) expect(options.pageBreakFor(format)).toEqual(IDS);
    });

    it('reads the config key as a list, a string or one id, and unset by default', () => {
        expect(resolve([], { 'page-break': ['docs', 'support'] }).pageBreakFor('pdf')).toEqual(IDS);
        expect(resolve([], { 'page-break': 'docs,support' }).pageBreakFor('pptx')).toEqual(IDS);
        expect(resolve([], { 'page-break': 'docs' }).pageBreakFor('pptx')).toEqual(['docs']);
        expect(resolve([]).pageBreakFor('pdf')).toBeUndefined();
        expect(resolve([], { 'page-break': [] }).pageBreakFor('pdf')).toBeUndefined();
    });

    it('lets the flag win over the config, and `-` clear it', () => {
        expect(
            resolve(['--page-break', 'docs'], { 'page-break': ['support'] }).pageBreakFor('pdf'),
        ).toEqual(['docs']);
        expect(
            resolve(['--page-break', '-'], { 'page-break': ['docs'] }).pageBreakFor('pdf'),
        ).toBeUndefined();
    });

    it('reports a bad value as a usage error, naming the flag or the config key', () => {
        for (const bad of ['docs,', ',docs', 'docs,,support']) {
            expect(
                failure(() => resolve(['--page-break', bad]).assertExportSettingsValid('pptx')),
            ).toBe('nowline: --page-break must be swimlane ids, comma-separated');
        }
        expect(
            failure(() =>
                resolve([], { 'page-break': ['docs', 3] }).assertExportSettingsValid('pdf'),
            ),
        ).toBe('nowline: config page-break must be swimlane ids, comma-separated');
    });

    it.each(NOT_PAGED)(
        'refuses an explicit --page-break with %s, naming pdf and pptx',
        (format) => {
            const options = resolve(['--page-break', 'docs']);
            expect(failure(() => options.assertExportSettingsValid(format))).toBe(
                `nowline: --page-break applies to pdf and pptx, not ${format}.`,
            );
            expect(options.pageBreakFor(format)).toBeUndefined();
        },
    );

    it.each(NOT_PAGED)('does not read the config key for %s, bad or not', (format) => {
        for (const value of [['docs'], 'docs,,x', [3]]) {
            const options = resolve([], { 'page-break': value });
            expect(() => options.assertExportSettingsValid(format)).not.toThrow();
            expect(options.pageBreakFor(format)).toBeUndefined();
        }
        expect(() => resolve(['--page-break', '-']).assertExportSettingsValid('svg')).not.toThrow();
    });

    it('needs a fixed page size, naming the source of each value', () => {
        expect(
            failure(() =>
                resolve([
                    '--page-break',
                    'docs',
                    '--page-size',
                    'content',
                ]).assertExportSettingsValid('pptx'),
            ),
        ).toBe('nowline: --page-break needs a fixed page size, not --page-size content.');
        expect(
            failure(() =>
                resolve([], {
                    'page-break': ['docs'],
                    pptx: { 'page-size': 'content' },
                }).assertExportSettingsValid('pptx'),
            ),
        ).toBe(
            'nowline: config page-break needs a fixed page size, not config pptx.page-size content.',
        );
    });

    it('needs a pdf that pages: the flag with no page count, or pages 1, fails', () => {
        const words = 'nowline: --page-break needs --pages auto for pdf.';
        expect(
            failure(() => resolve(['--page-break', 'docs']).assertExportSettingsValid('pdf')),
        ).toBe(words);
        expect(
            failure(() =>
                resolve(['--page-break', 'docs', '--pages', '1']).assertExportSettingsValid('pdf'),
            ),
        ).toBe(words);
        expect(
            failure(() =>
                resolve(['--page-break', 'docs'], { pdf: { pages: 1 } }).assertExportSettingsValid(
                    'pdf',
                ),
            ),
        ).toBe('nowline: --page-break needs config pdf.pages auto for pdf.');
        expect(() =>
            resolve(['--page-break', 'docs', '--pages', 'auto']).assertExportSettingsValid('pdf'),
        ).not.toThrow();
        expect(() =>
            resolve(['--page-break', 'docs'], { pdf: { pages: 'auto' } }).assertExportSettingsValid(
                'pdf',
            ),
        ).not.toThrow();
        // pptx always pages.
        expect(() =>
            resolve(['--page-break', 'docs']).assertExportSettingsValid('pptx'),
        ).not.toThrow();
    });

    it('leaves a config page-break with no pdf page count as a stored preference', () => {
        expect(() =>
            resolve([], { 'page-break': ['docs'] }).assertExportSettingsValid('pdf'),
        ).not.toThrow();
        expect(
            failure(() =>
                resolve([], {
                    'page-break': ['docs'],
                    pdf: { pages: 1 },
                }).assertExportSettingsValid('pdf'),
            ),
        ).toBe('nowline: config page-break needs config pdf.pages auto for pdf.');
    });

    it('records where the ids and the page count came from', () => {
        const options = resolve(['--page-break', 'docs'], { pdf: { pages: 'auto' } });
        expect(options.windowSources('pdf')).toStrictEqual({
            pageBreak: { kind: 'flag', name: '--page-break' },
            pages: { kind: 'rc', key: 'pdf.pages' },
        });
        expect(
            resolve([], { 'page-break': ['docs'] }).windowSources('pptx').pageBreak,
        ).toStrictEqual({ kind: 'rc', key: 'page-break' });
    });
});

describe('resolveCliOptions: background', () => {
    const NONE_PDF = 'nowline: --background none applies to svg, png and pptx, not pdf.';

    it('is none only for the formats that take it, from the flag or the config file', () => {
        expect(resolve([]).backgroundFor('svg')).toBeUndefined();
        expect(resolve(['--background', 'theme']).backgroundFor('svg')).toBeUndefined();
        for (const format of ['svg', 'png', 'pptx']) {
            expect(resolve(['--background', 'none']).backgroundFor(format), format).toBe('none');
            expect(resolve([], { background: 'None' }).backgroundFor(format), format).toBe('none');
        }
        for (const format of ['pdf', 'html', 'xlsx']) {
            expect(
                resolve([], { background: 'none' }).backgroundFor(format),
                format,
            ).toBeUndefined();
        }
        expect(
            resolve(['--background', 'theme'], { background: 'none' }).backgroundFor('svg'),
        ).toBe(undefined);
    });

    it('refuses an explicit none with any other format, and not a config file one', () => {
        for (const format of ['pdf', 'html', 'xlsx', 'msproj', 'mermaid', 'json', 'nowline']) {
            const options = resolve(['--background', 'none']);
            expect(
                failure(() => options.assertExportSettingsValid(format)),
                format,
            ).toBe(`nowline: --background none applies to svg, png and pptx, not ${format}.`);
        }
        expect(() =>
            resolve([], { background: 'none' }).assertExportSettingsValid('pdf'),
        ).not.toThrow();
        expect(() =>
            resolve(['--background', 'theme']).assertExportSettingsValid('pdf'),
        ).not.toThrow();
        expect(failure(() => resolve(['--background', 'none']).assertBackgroundValid('pdf'))).toBe(
            NONE_PDF,
        );
        expect(() => resolve(['--background', 'none']).assertBackgroundValid()).not.toThrow();
    });

    it('names the accepted values for any other flag value, whatever the format', () => {
        for (const format of ['svg', 'pdf']) {
            expect(
                failure(() => resolve(['--background', 'white']).assertExportSettingsValid(format)),
            ).toBe('nowline: invalid --background "white". Expected theme or none.');
        }
        expect(failure(() => resolve(['--background', 'white']).assertBackgroundValid())).toBe(
            'nowline: invalid --background "white". Expected theme or none.',
        );
    });

    it('names the config key for a bad config value, and reads it only where it applies', () => {
        const options = resolve([], { background: 'white' });
        expect(failure(() => options.assertExportSettingsValid('svg'))).toBe(
            'nowline: invalid config background "white". Expected theme or none.',
        );
        expect(() => options.assertExportSettingsValid('pdf')).not.toThrow();
        expect(failure(() => options.assertBackgroundValid())).toBe(
            'nowline: invalid config background "white". Expected theme or none.',
        );
    });
});

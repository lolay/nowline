// How the CLI turns flags and config-file keys into render options. The shared
// options (theme, width, now, non-working display) come from
// `@nowline/config`'s schema, and so do the export-only keys the VS Code
// extension reads too (`EXPORT_OPTION_SPECS`); the CLI-only keys are registered
// here as option specs over the same two layers, so adding an rc key is one
// entry in `CLI_OPTION_SPECS` rather than a hand-written merge in each command
// (specs/surface-options.md §3.1). Page options are per format: `--page-size`,
// `--orientation`, `--margin`, `--pages` and `--min-text-size` apply to the format `-f` or `-o` picked, read
// against that format's config block (`pageOptionSpecs`; specs/paged-export.md
// D1), and are an error with any other format.

import * as path from 'node:path';
import {
    ASSET_ROOT_SPEC,
    BACKGROUND_SPEC,
    type Background,
    checkBackgroundFormat,
    checkPageBreakPage,
    checkPageBreakPages,
    checkSplitPage,
    checkWindowDates,
    checkWindowFormat,
    describeBackgroundViolation,
    describeWindowViolation,
    EXPORT_OPTION_SPECS,
    FROM_SPEC,
    isBackgroundFormat,
    isPageFormat,
    isSplitFormat,
    isWindowFormat,
    minTextSizeSpec,
    type NowlineRc,
    type OptionError,
    type OptionLayer,
    type OptionParse,
    type OptionSpec,
    PAGE_BREAK_SPEC,
    type PageFormat,
    type PdfOrientation,
    type PdfPages,
    pageOptionSpecs,
    rcLayer,
    resolveOptions,
    resolveSurfaceOptions,
    SPLIT_SPEC,
    SURFACE_OPTION_SPECS,
    type SurfaceOptions,
    sourceName,
    UNTIL_SPEC,
    type WindowOption,
    type WindowSources,
    type WindowViolation,
} from '@nowline/config';
import { isRealIsoDate } from '@nowline/core/internal';
import type { PageMargin, PageSize } from '@nowline/export-core';
import { type NormalizedZone, normalizeZone, TimezoneError } from '@nowline/layout';
import { CliError, ExitCode } from '../io/exit-codes.js';
import type { ParsedArgs } from './args.js';

// ---- CLI option specs -------------------------------------------------------

export type { PdfOrientation, PdfPages };

/** An rc key the CLI reads as a string; any other type is ignored, as it always was. */
function lenientString(raw: unknown): OptionParse<string> {
    return { ok: true, value: typeof raw === 'string' ? raw : undefined };
}

// `--start` is the MS Project start date: a real calendar day, flag only. It is
// checked here, for every format, so a bad value is a usage error rather than an
// msproj exporter failure that other formats never see.
function parseStart(raw: unknown): OptionParse<string> {
    if (raw === undefined || raw === '') return { ok: true, value: undefined };
    if (typeof raw === 'string' && isRealIsoDate(raw)) return { ok: true, value: raw };
    return { ok: false, detail: 'must be YYYY-MM-DD, a real calendar date' };
}

/** Every option the CLI resolves over its flag and rc layers: the shared five, the export-only ones, then its own. */
export const CLI_OPTION_SPECS = Object.freeze({
    ...SURFACE_OPTION_SPECS,
    ...EXPORT_OPTION_SPECS,
    locale: { rcKey: 'locale', parse: lenientString } as OptionSpec<string>,
    assetRoot: ASSET_ROOT_SPEC as OptionSpec<string>,
    start: { parse: parseStart } as OptionSpec<string>,
    from: FROM_SPEC as OptionSpec<Date | null>,
    until: UNTIL_SPEC as OptionSpec<Date | null>,
    split: SPLIT_SPEC as OptionSpec<readonly Date[] | null>,
    pageBreak: PAGE_BREAK_SPEC as OptionSpec<readonly string[] | null>,
    background: BACKGROUND_SPEC as OptionSpec<Background>,
});

type CliSpecs = typeof CLI_OPTION_SPECS;
export type CliOptionKey = Extract<keyof CliSpecs, string>;

/** The flag each option is passed as, for an error that names its source. */
const FLAG_NAMES: Readonly<Partial<Record<CliOptionKey, string>>> = {
    theme: '--theme',
    width: '--width',
    now: '--now',
    nonWorking: '--non-working',
    fontSans: '--font-sans',
    fontMono: '--font-mono',
    headless: '--headless',
    useSystemFonts: '--use-system-fonts',
    assetRoot: '--asset-root',
    start: '--start',
    from: '--from',
    until: '--until',
    split: '--split',
    pageBreak: '--page-break',
    background: '--background',
};

const FONT_SPECS = {
    fontSans: CLI_OPTION_SPECS.fontSans,
    fontMono: CLI_OPTION_SPECS.fontMono,
};

// ---- Resolution -------------------------------------------------------------

/** The page options of one paged format, as the kernel takes them. */
export interface PageSettings {
    /** In the format's grammar: a PDF page or a PowerPoint slide size. */
    pageSize?: PageSize;
    orientation?: PdfOrientation;
    /** Four sides in points; for pptx also a named margin. */
    margin?: PageMargin;
    /** PDF only: `auto` splits a tall roadmap onto several pages. */
    pages?: PdfPages;
    /** The text-size floor in points: pptx, and PDF with `pages: auto`. */
    minTextSize?: number;
}

export interface CliOptions {
    /** Theme, width, now-line date and non-working display. */
    surface: SurfaceOptions;
    /** The rc `format`; the `--format` flag is resolved by `resolveFormat`. */
    defaultFormat?: string;
    /** `--font-sans` / `--font-mono` only; the rc fonts are `rcFontSans` / `rcFontMono`. */
    fontSans?: string;
    fontMono?: string;
    /**
     * The rc `fontSans` / `fontMono`, kept apart from the flags so the resolver
     * can rank them flag, then `NOWLINE_FONT_*`, then rc (`resolveFonts`).
     */
    rcFontSans?: string;
    rcFontMono?: string;
    headless: boolean;
    useSystemFonts: boolean;
    /**
     * Where `logo:` assets are read from, as an absolute path: `--asset-root`,
     * else the rc `assetRoot`. Unset means the input file's directory.
     */
    assetRoot?: string;
    /** The rc `locale`; the flag and the locale environment variables rank above it (`resolveLocaleOverride`). */
    rcLocale?: string;
    /** `--start`, the MS Project start date (`YYYY-MM-DD`). */
    start?: string;
    /**
     * The date a render of `format` starts at (UTC midnight; the first day drawn):
     * `--from`, else the config's `from:`. Undefined for a format that doesn't
     * draw, which never reads the config key, and for `--from -`
     * (specs/render-from.md D3, D7).
     */
    fromFor(format: string): Date | undefined;
    /**
     * Throw a bad `--from` (or config `from:`) for a format that draws, and a
     * `from` after the `until` it is drawn with; other formats never read them.
     */
    assertFromValid(format: string): void;
    /**
     * The date a render of `format` stops at (UTC midnight; the last day drawn):
     * `--until`, else the config's `until:`. Undefined for a format that doesn't
     * draw, which never reads the config key, and for `--until -`.
     */
    untilFor(format: string): Date | undefined;
    /** Throw a bad `--until` (or config `until:`) for a format that draws; other formats never read it. */
    assertUntilValid(format: string): void;
    /**
     * Where each window value of a render of `format` came from (a flag or
     * the config file), for a message that names it: `--until` or `config
     * until`. A value no layer set is left out, and a sentence names it as its flag.
     */
    windowSources(format: string): WindowSources;
    /**
     * The dates a render of `format` is split at (UTC midnight; each the first
     * day of a new piece): `--split`, else the config's `split:`. Undefined
     * for a format that doesn't hold pages, which never reads the config key,
     * and for `--split -` (specs/render-from.md D12).
     */
    splitFor(format: string): readonly Date[] | undefined;
    /**
     * The swimlane ids that each start a new page or slide of a render of
     * `format`: `--page-break`, else the config's `page-break:`. Undefined for
     * a format that doesn't hold pages, which never reads the config key, and
     * for `--page-break -`. Whether the ids name lanes is the kernel's check.
     */
    pageBreakFor(format: string): readonly string[] | undefined;
    /**
     * `none` when a render of `format` leaves out its canvas background:
     * `--background none`, else the config's `background: none`. Undefined
     * for `theme`, for no value, and for a format that cannot leave it out,
     * which never reads the config key (specs/cli.md "Leaving out the
     * background").
     */
    backgroundFor(format: string): 'none' | undefined;
    /**
     * Throw the first invalid option as a usage error, in the order the CLI
     * has always reported them: theme, timezone, now, width, non-working.
     */
    assertValid(): void;
    /**
     * The page options for `format`: the flags, then that format's rc block.
     * Empty for a format that doesn't page.
     */
    page(format: string): PageSettings;
    /**
     * Throw the first bad format-specific setting for `format`: a page flag
     * with a format that doesn't page, `--orientation` or `--pages` with pptx, a bad page
     * option of `format` (flag or its rc block), or a bad `--start`. Run after
     * validation, so these errors follow any diagnostics.
     */
    assertExportSettingsValid(format: string): void;
    /**
     * Throw a bad `--background` or config `background:`, and with a `format`
     * also an explicit `--background none` it cannot take. Without one, only
     * the value is checked: `--print-config effective` has no format to hold
     * the flag against.
     */
    assertBackgroundValid(format?: string): void;
}

/**
 * Resolve the CLI's options over the flag layer, then the config file's layer.
 * `render` and `--serve` both call this, so they read the same keys the same
 * way. `cwd` is what a relative `--asset-root` resolves against (default: the
 * process's). Nothing throws here: a caller reads `defaultFormat` early and reports bad
 * values at the point it always did, through `assertValid`.
 */
export function resolveCliOptions(
    args: ParsedArgs,
    config: NowlineRc | null,
    context: { configRoot?: string; cwd?: string; clock?: () => Date } = {},
): CliOptions {
    const { configRoot, cwd, clock } = context;
    const layers = [flagLayer(args), rcLayer(config ?? {}, CLI_OPTION_SPECS)];

    // `--timezone` is validated even when `--now` is explicit, as it always was.
    const zone = readZone(args.timezone);
    const { options, errors: surfaceErrors } = resolveSurfaceOptions(
        layers,
        { theme: 'light' },
        { zone: zone.zone, clock },
    );
    const { values, errors: cliErrors, sources } = resolveOptions(CLI_OPTION_SPECS, layers);
    // The fonts are not merged: the env sits between the flag and the rc.
    const flagFonts = resolveOptions(FONT_SPECS, layers.slice(0, 1)).values;
    const rcFonts = resolveOptions(FONT_SPECS, layers.slice(1)).values;
    const failures = new Map<string, OptionError<CliOptionKey>>(
        [...surfaceErrors, ...cliErrors].map((error) => [error.key, error]),
    );
    const failure = (key: CliOptionKey): CliError | undefined => {
        const error = failures.get(key);
        return error && new CliError(ExitCode.InputError, formatOptionError(error));
    };
    // The window rules are `@nowline/config`'s (window-rules.ts); the CLI words
    // a violation with the source of each value, a flag or the config file.
    const { from, until, split: rawSplit } = values;
    const dates = {
        from: from instanceof Date ? from : undefined,
        until: until instanceof Date ? until : undefined,
    };
    const splitDates =
        Array.isArray(rawSplit) && rawSplit.length > 0 ? (rawSplit as readonly Date[]) : undefined;
    const pageBreakIds =
        Array.isArray(values.pageBreak) && values.pageBreak.length > 0
            ? (values.pageBreak as readonly string[])
            : undefined;
    // A bad `--background` is an error whatever the format; a bad config value
    // only where it is read. `--background none` with a format that cannot
    // leave the background out is an error; a config file's `background: none`
    // is not read for it.
    const backgroundError = (format: string): CliError | undefined => {
        const source = sources.background;
        const bad = failures.get('background');
        if (bad)
            return bad.source.kind === 'flag' || isBackgroundFormat(format)
                ? failure('background')
                : undefined;
        if (source?.kind !== 'flag') return undefined;
        const violation = checkBackgroundFormat(values.background, format);
        return (
            violation &&
            new CliError(
                ExitCode.InputError,
                `nowline: ${describeBackgroundViolation(violation, source)}`,
            )
        );
    };
    // The page options are resolved per format, against that format's block.
    const pageFlags = pageFlagLayer(args);
    const pages = new Map<PageFormat, ReturnType<typeof resolvePage>>();
    const pageFor = (format: PageFormat) => {
        let resolved = pages.get(format);
        if (!resolved) {
            resolved = resolvePage(format, pageFlags, config ?? {});
            pages.set(format, resolved);
        }
        return resolved;
    };

    const windowSources = (format: string): WindowSources => {
        const named: WindowSources = {};
        for (const key of ['from', 'until', 'split'] as const) {
            const source = sources[key];
            if (source) named[key] = source;
        }
        if (sources.pageBreak) named.pageBreak = sources.pageBreak;
        const pageSize = isPageFormat(format) ? pageFor(format).sources.pageSize : undefined;
        if (pageSize) named.pageSize = pageSize;
        const pagesSource = isPageFormat(format) ? pageFor(format).sources.pages : undefined;
        if (pagesSource) named.pages = pagesSource;
        return named;
    };
    // A violation as a usage error, each value named by its source.
    const rule = (format: string, violation: WindowViolation | undefined): CliError | undefined =>
        violation &&
        new CliError(
            ExitCode.InputError,
            `nowline: ${describeWindowViolation(violation, windowSources(format))}`,
        );

    return {
        surface: options,
        defaultFormat: values.format,
        fontSans: flagFonts.fontSans,
        fontMono: flagFonts.fontMono,
        rcFontSans: configFontPath(rcFonts.fontSans, configRoot),
        rcFontMono: configFontPath(rcFonts.fontMono, configRoot),
        headless: values.headless ?? false,
        useSystemFonts: values.useSystemFonts ?? false,
        assetRoot: absoluteAssetRoot(
            values.assetRoot,
            args.assetRoot !== undefined,
            configRoot,
            cwd,
        ),
        rcLocale: values.locale,
        start: values.start,
        fromFor: (format) =>
            isWindowFormat(format) && values.from instanceof Date ? values.from : undefined,
        assertFromValid: (format) => {
            if (isWindowFormat(format)) {
                throwFirst([failure('from'), rule(format, checkWindowDates(dates))]);
            }
        },
        untilFor: (format) =>
            isWindowFormat(format) && values.until instanceof Date ? values.until : undefined,
        assertUntilValid: (format) => {
            if (isWindowFormat(format)) throwFirst([failure('until')]);
        },
        windowSources,
        splitFor: (format) =>
            isSplitFormat(format) && Array.isArray(values.split) && values.split.length > 0
                ? (values.split as readonly Date[])
                : undefined,
        pageBreakFor: (format) => (isSplitFormat(format) ? pageBreakIds : undefined),
        backgroundFor: (format) =>
            values.background === 'none' && isBackgroundFormat(format) ? 'none' : undefined,
        assertValid: () =>
            throwFirst([
                failure('theme'),
                zone.error,
                failure('now'),
                failure('width'),
                failure('nonWorking'),
                failure('assetRoot'),
            ]),
        page: (format) => {
            if (!isPageFormat(format)) return {};
            const { values: page } = pageFor(format);
            return {
                pageSize: page.pageSize,
                orientation: page.orientation,
                margin: page.margin,
                pages: page.pages,
                minTextSize: page.minTextSize,
            };
        },
        assertBackgroundValid: (format) => {
            if (format !== undefined) return throwFirst([backgroundError(format)]);
            throwFirst([failure('background')]);
        },
        assertExportSettingsValid: (format) => {
            throwFirst([
                misplacedWindowFlag(args, 'from', format),
                misplacedWindowFlag(args, 'until', format),
                misplacedSplitFlag(args, format),
                misplacedWindowOption(args, 'pageBreak', format),
                misplacedPageFlag(args, format),
                backgroundError(format),
            ]);
            // The config's `from:` and `until:` are read only for a drawn format.
            if (isWindowFormat(format)) {
                throwFirst([
                    failure('from'),
                    failure('until'),
                    rule(format, checkWindowDates(dates)),
                ]);
            }
            // The config's `split:` is read only for a format that holds pages.
            if (isSplitFormat(format)) {
                throwFirst([
                    failure('split'),
                    rule(format, checkWindowDates({ ...dates, split: splitDates })),
                ]);
                throwFirst([failure('pageBreak')]);
            }
            if (isPageFormat(format)) {
                const { errors, values: page } = pageFor(format);
                throwFirst(
                    errors.map(
                        (error) => new CliError(ExitCode.InputError, formatOptionError(error)),
                    ),
                );
                // One content-sized page cannot hold several pieces.
                throwFirst([
                    rule(format, checkSplitPage(splitDates, page.pageSize?.kind === 'content')),
                    rule(
                        format,
                        checkPageBreakPage(pageBreakIds, page.pageSize?.kind === 'content'),
                    ),
                    // A pdf breaks pages only with `pages: auto`; pptx always pages.
                    format === 'pdf'
                        ? rule(
                              format,
                              checkPageBreakPages(
                                  pageBreakIds,
                                  page.pages,
                                  sources.pageBreak?.kind === 'flag',
                              ),
                          )
                        : undefined,
                ]);
                // A floor given on the command line can't apply to a PDF that
                // stays one page; a config key is a stored preference, unused.
                if (format === 'pdf' && given(args.minTextSize) && page.pages !== 'auto') {
                    throwFirst([
                        new CliError(
                            ExitCode.InputError,
                            'nowline: --min-text-size applies to pdf with --pages auto, and to pptx.',
                        ),
                    ]);
                }
            }
            throwFirst([failure('start')]);
        },
    };
}

type PageFlagKey = 'pageSize' | 'orientation' | 'margin' | 'pages' | 'minTextSize';

/** The page flags under the page specs' keys, each naming its flag. */
function pageFlagLayer(args: ParsedArgs): OptionLayer<PageFlagKey> {
    const names = {
        pageSize: '--page-size',
        orientation: '--orientation',
        margin: '--margin',
        pages: '--pages',
        minTextSize: '--min-text-size',
    };
    return {
        source: (key) => ({ kind: 'flag', name: names[key] }),
        values: {
            pageSize: args.pageSize,
            orientation: args.orientation,
            margin: args.margin,
            pages: args.pages,
            minTextSize: args.minTextSize,
        },
    };
}

function resolvePage(format: PageFormat, flags: OptionLayer<PageFlagKey>, config: NowlineRc) {
    const specs = { ...pageOptionSpecs(format), minTextSize: minTextSizeSpec(format) };
    return resolveOptions(specs, [flags, rcLayer(config, specs)]);
}

const given = (value: string | undefined) => value !== undefined && value !== '';

/**
 * `--split` with a format that doesn't hold pages (specs/render-from.md D12).
 * `-` clears a value, so it is not one to refuse; a config file's `split:` is
 * never an error here, it is not read.
 */
function misplacedSplitFlag(args: ParsedArgs, format: string): CliError | undefined {
    return misplacedWindowOption(args, 'split', format);
}

/**
 * `--from` or `--until` with a format that doesn't draw (specs/render-cutoff.md
 * D5, specs/render-from.md D7). `-` clears a bound, so it is not one to refuse;
 * a config file's `from:` or `until:` is never an error here, it is not read.
 */
function misplacedWindowFlag(
    args: ParsedArgs,
    option: 'from' | 'until',
    format: string,
): CliError | undefined {
    return misplacedWindowOption(args, option, format);
}

function misplacedWindowOption(
    args: ParsedArgs,
    option: WindowOption,
    format: string,
): CliError | undefined {
    const raw = args[option];
    if (!given(raw) || raw === '-') return undefined;
    const violation = checkWindowFormat(option, format);
    return (
        violation &&
        new CliError(ExitCode.InputError, `nowline: ${describeWindowViolation(violation)}`)
    );
}

/**
 * A page flag the format can't use (specs/paged-export.md D1, D11, Q3): any of
 * them with a format that doesn't page; `--orientation` with pptx, whose
 * slide takes its shape from `--page-size`; and `--pages` with pptx, which
 * always splits when it must. An empty value counts as not given.
 */
function misplacedPageFlag(args: ParsedArgs, format: string): CliError | undefined {
    if (format === 'pptx' && given(args.orientation)) {
        return new CliError(
            ExitCode.InputError,
            "nowline: --orientation applies to pdf only; a PowerPoint slide's shape comes from --page-size.",
        );
    }
    if (format === 'pptx' && given(args.pages)) {
        return new CliError(
            ExitCode.InputError,
            'nowline: --pages applies to pdf only; PowerPoint export always splits when the text would fall below the floor (--min-text-size, default 8 pt).',
        );
    }
    if (isPageFormat(format)) return undefined;
    const flags: [string, string | undefined, string][] = [
        ['--page-size', args.pageSize, 'pdf and pptx'],
        ['--orientation', args.orientation, 'pdf'],
        ['--margin', args.margin, 'pdf and pptx'],
        ['--pages', args.pages, 'pdf'],
        ['--min-text-size', args.minTextSize, 'pdf and pptx'],
    ];
    const misplaced = flags.find(([, value]) => given(value));
    if (!misplaced) return undefined;
    const [flag, , formats] = misplaced;
    return new CliError(
        ExitCode.InputError,
        `nowline: ${flag} applies to ${formats} output, not ${format}.`,
    );
}

function throwFirst(candidates: readonly (CliError | undefined)[]): void {
    for (const candidate of candidates) {
        if (candidate) throw candidate;
    }
}

function flagLayer(args: ParsedArgs): OptionLayer<CliOptionKey> {
    return {
        source: (key) => ({ kind: 'flag', name: FLAG_NAMES[key] ?? `--${key}` }),
        values: {
            // An empty `--theme ""` has always meant "not passed", so the rc theme applies.
            theme: args.theme || undefined,
            width: args.width,
            now: args.now,
            nonWorking: args.nonWorking,
            fontSans: args.fontSans,
            fontMono: args.fontMono,
            assetRoot: args.assetRoot,
            background: args.background,
            start: args.start,
            from: args.from,
            until: args.until,
            split: args.split,
            pageBreak: args.pageBreak,
            // A switch flag is absent or on; absent leaves the rc to decide.
            headless: args.headless || undefined,
            useSystemFonts: args.useSystemFonts || undefined,
        },
    };
}

function readZone(raw: string | undefined): { zone?: NormalizedZone; error?: CliError } {
    if (!raw) return {};
    try {
        return { zone: normalizeZone(raw) };
    } catch (err) {
        if (err instanceof TimezoneError) {
            return { error: new CliError(ExitCode.InputError, err.message) };
        }
        throw err;
    }
}

// ---- Asset root -------------------------------------------------------------

/**
 * The asset root as an absolute path. A flag resolves against `cwd` (the
 * process's, unless a caller passes its own); a config value against the
 * config's root, the directory holding its `.config` (specs/paged-export.md
 * D2), so a checked-in `asset-root: assets` means the same directory wherever
 * `nowline` is run from.
 */
function absoluteAssetRoot(
    value: string | undefined,
    fromFlag: boolean,
    configRoot: string | undefined,
    cwd?: string,
): string | undefined {
    if (value === undefined) return undefined;
    if (fromFlag || configRoot === undefined) return path.resolve(cwd ?? '.', value);
    return path.resolve(configRoot, value);
}

/**
 * A config font resolved against the config's root when it is a relative
 * path, by the font resolver's own test (`loadFlag` in export-core); an alias
 * such as `dejavu`, or an absolute path, is kept as written.
 */
function configFontPath(
    value: string | undefined,
    configRoot: string | undefined,
): string | undefined {
    if (value === undefined || configRoot === undefined) return value;
    const looksLikePath =
        value.startsWith('.') ||
        value.includes('/') ||
        value.includes('\\') ||
        value.endsWith('.ttf') ||
        value.endsWith('.otf') ||
        value.endsWith('.ttc');
    if (!looksLikePath || path.isAbsolute(value)) return value;
    return path.resolve(configRoot, value);
}

// ---- Error text -------------------------------------------------------------

/**
 * An {@link OptionError} in the CLI's wording, naming the flag or config
 * key the value came from: `nowline: invalid --width "abc". Must be an integer
 * ≥ 320.` The templates are the ones the CLI used before the schema, so
 * scripts that match them keep working.
 */
export function formatOptionError(error: OptionError<string>): string {
    const lead = `nowline: invalid ${sourceName(error.source)} "${String(error.raw)}"`;
    // A page size that is no form of the format names it: `"letter" for pptx.`
    if (error.key === 'pageSize' && error.expected) {
        return `${lead} ${error.detail}. Expected ${formatChoices(error.expected)}.`;
    }
    if (error.expected) return `${lead}. Expected ${formatChoices(error.expected)}.`;
    switch (error.key) {
        // `nowline: --until must be YYYY-MM-DD, a real calendar date`.
        case 'from':
        case 'until':
        case 'split':
        case 'pageBreak':
            return `nowline: ${sourceName(error.source)} ${error.detail}`;
        // Detail reads "must be YYYY-MM-DD, ...": the CLI says "Expected".
        case 'now':
        case 'start':
            return `${lead}. Expected ${error.detail.replace(/^must be /, '')}.`;
        // These two carry the parser's own message after a colon.
        case 'pageSize':
        case 'margin':
            return `${lead}: ${error.detail}`;
        // The detail completes "Expected ...".
        case 'minTextSize':
            return `${lead}. Expected ${error.detail}.`;
        default:
            return `${lead}. ${error.detail.charAt(0).toUpperCase()}${error.detail.slice(1)}.`;
    }
}

// `a`, `a or b`, `a, b, or c`.
export function formatChoices(names: readonly string[]): string {
    if (names.length <= 2) return names.join(' or ');
    return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
}

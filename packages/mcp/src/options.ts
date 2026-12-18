// How an MCP tool call's arguments become render options: the shared schema
// from `@nowline/config`, over an `argument` layer and, below it, the config
// file under the server's root (specs/surface-options.md §3.2,
// specs/paged-export.md D8). MCP keeps its own wording for a bad value.

import {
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
    FROM_SPEC,
    isBackgroundFormat,
    isPageFormat,
    minTextSizeSpec,
    type OptionError,
    type OptionLayer,
    type OptionSource,
    PAGE_BREAK_SPEC,
    type PdfOrientation,
    type PdfPages,
    pageOptionSpecs,
    rcLayer,
    readConfigKey,
    resolveOptions,
    resolveSurfaceOptions,
    SPLIT_SPEC,
    SURFACE_OPTION_SPECS,
    type SurfaceOptions,
    UNTIL_SPEC,
    type WindowSources,
} from '@nowline/config';
import type { PageMargin, PageSize } from '@nowline/export-core';
import { type NormalizedZone, normalizeZone, type ThemeName, TimezoneError } from '@nowline/layout';
import { type McpConfigFile, NO_CONFIG_FILE } from './config-file.js';
import { InputRequiredError } from './diagnostics.js';

/** The option arguments a tool takes; each tool offers the subset it needs. */
export interface McpOptionArguments {
    theme?: string;
    width?: number;
    now?: string;
    /** Zone for the default now-line date; accepts what the CLI's `--timezone` does. */
    timezone?: string;
    nonWorking?: string;
}

export interface McpResolvedOptions {
    options: SurfaceOptions;
    /**
     * The theme the caller chose, by argument or config file; the preview
     * picks its own otherwise.
     */
    theme?: ThemeName;
}

// The config keys a tool reads: MCP always asks for headless fonts, so the
// font keys don't apply, and it takes no asset root.
const FILE_SPECS = { theme: SURFACE_OPTION_SPECS.theme, width: SURFACE_OPTION_SPECS.width };

function fileLayer(file: McpConfigFile): OptionLayer {
    const { values } = rcLayer(file.config, FILE_SPECS);
    return {
        source: (key) => ({ kind: 'rc', key: SURFACE_OPTION_SPECS[key].rcKey ?? key }),
        values,
    };
}

/**
 * Resolve a tool's option arguments over the config file (`file`, from
 * {@link readMcpConfig}; none by default). Throws `InputRequiredError` (the
 * tool's input-error result) for the first bad value. An omitted `now` draws
 * the now-line at today's civil date in the `timezone` argument's zone, or
 * the server's local zone without one, as on every other surface. `clock` is
 * a test seam.
 */
export function resolveMcpOptions(
    args: McpOptionArguments,
    clock?: () => Date,
    file: McpConfigFile = NO_CONFIG_FILE,
): McpResolvedOptions {
    const zone = readZone(args.timezone);
    const layer: OptionLayer = {
        source: (key) => ({ kind: 'argument', name: key }),
        values: {
            theme: args.theme,
            width: args.width,
            now: args.now,
            nonWorking: args.nonWorking,
        },
    };
    const { options, errors } = resolveSurfaceOptions(
        [layer, fileLayer(file)],
        { theme: 'light' },
        { zone, clock },
    );
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first, file.path));
    const chosen = args.theme !== undefined || readConfigKey(file.config, 'theme') != null;
    return { options, theme: chosen ? options.theme : undefined };
}

/** The bounds of a drawn render: the first and last day it shows. */
export interface McpWindow {
    from?: Date;
    until?: Date;
}

/**
 * How a window error names a value: an argument is named by its flag
 * (`--from`, as the tool descriptions and the kernel's notices do), a config
 * file's key as `config from`.
 */
function windowSource(
    key: 'from' | 'until' | 'split' | 'pageBreak',
    source: OptionSource,
): OptionSource {
    const flag = key === 'pageBreak' ? 'page-break' : key;
    return source.kind === 'argument' ? { kind: 'argument', name: `--${flag}` } : source;
}

/**
 * Resolve `from` and `until`, the bounds of a drawn render
 * (specs/render-cutoff.md D5, D7; specs/render-from.md D3, D7, D8): each is
 * its argument (`YYYY-MM-DD`; `-` clears the config value) over the config
 * file's key of the same name. Only the drawn formats take them: an explicit
 * date with another format is an input error naming the drawn formats, and
 * the config keys are not read for those formats. A `from` after the `until`
 * it is drawn with is an input error too. `sources` says where each set value
 * came from, for the errors the kernel throws once it has the axis
 * (`describeWindowError`): `--from` for an argument, `config from` for the
 * config file's key. Unset bounds are undefined.
 */
export function resolveMcpWindow(
    format: string,
    args: { from?: string; until?: string },
    file: McpConfigFile = NO_CONFIG_FILE,
): { window: McpWindow; sources: WindowSources } {
    for (const option of ['from', 'until'] as const) {
        const argument = args[option];
        const violation = checkWindowFormat(option, format);
        if (violation && argument !== undefined && argument !== '-') {
            throw new InputRequiredError(describeWindowViolation(violation));
        }
    }
    if (checkWindowFormat('from', format)) return { window: {}, sources: {} };
    const specs = { from: FROM_SPEC, until: UNTIL_SPEC };
    const layer: OptionLayer<'from' | 'until'> = {
        source: (key) => ({ kind: 'argument', name: key }),
        values: { from: args.from, until: args.until },
    };
    const { values, errors, sources } = resolveOptions(specs, [layer, rcLayer(file.config, specs)]);
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first, file.path));
    const from = values.from ?? undefined;
    const until = values.until ?? undefined;
    const named: WindowSources = {};
    if (sources.from) named.from = windowSource('from', sources.from);
    if (sources.until) named.until = windowSource('until', sources.until);
    const violation = checkWindowDates({ from, until });
    if (violation) throw new InputRequiredError(describeWindowViolation(violation, named));
    return { window: { from, until }, sources: named };
}

/**
 * Resolve `split`, the dates an export is cut into pieces at
 * (specs/render-from.md D12): the argument (an array of `YYYY-MM-DD` strings;
 * an empty array clears the config value) over the config file's `split:`.
 * Only pdf and pptx take it: an explicit list with another format is an input
 * error (`--split applies to pdf and pptx, not svg.`), and the config key is
 * not read for those formats. A content-sized page cannot hold several
 * pieces. The order of the dates, and `from` and `until` beside them, are the
 * kernel's checks (`SplitError`). `sources` names where the split and the page
 * size came from, for those errors. Undefined when unset.
 */
export function resolveMcpSplit(
    format: string,
    args: { split?: readonly string[] },
    page: McpPageOptions = {},
    file: McpConfigFile = NO_CONFIG_FILE,
): { split?: readonly Date[]; sources: WindowSources } {
    const formatViolation = checkWindowFormat('split', format);
    if (formatViolation) {
        if (args.split !== undefined && args.split.length > 0) {
            throw new InputRequiredError(describeWindowViolation(formatViolation));
        }
        return { sources: {} };
    }
    const specs = { split: SPLIT_SPEC };
    const layer: OptionLayer<'split'> = {
        source: () => ({ kind: 'argument', name: 'split' }),
        values: { split: args.split },
    };
    const { values, errors, sources } = resolveOptions(specs, [layer, rcLayer(file.config, specs)]);
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first, file.path));
    const split = values.split ?? undefined;
    const named: WindowSources = {};
    if (sources.split) named.split = windowSource('split', sources.split);
    if (page.pageSizeSource) named.pageSize = page.pageSizeSource;
    const violation = checkSplitPage(split, page.pageSize?.kind === 'content');
    if (violation) throw new InputRequiredError(describeWindowViolation(violation, named));
    return { split, sources: named };
}

/**
 * Resolve `pageBreak`, the swimlane ids that each start a new page or slide
 * (specs/paged-export.md D6): the argument (an array of ids; an empty array
 * clears the config value) over the config file's `page-break:`. Only pdf and
 * pptx take it: an explicit list with another format is an input error
 * (`--page-break applies to pdf and pptx, not svg.`), and the config key is
 * not read for those formats. A content-sized page cannot start new pages, and
 * a pdf needs `pdf.pages` `auto` (an argument for it is named `pdf.pages`).
 * Whether the ids name lanes of the roadmap is the kernel's check
 * (`PageBreakError`). `sources` names where the ids and the page options came
 * from, for those errors. Undefined when unset.
 */
export function resolveMcpPageBreak(
    format: string,
    args: { pageBreak?: readonly string[]; pdf?: { pages?: unknown } },
    page: McpPageOptions = {},
    file: McpConfigFile = NO_CONFIG_FILE,
): { pageBreak?: readonly string[]; sources: WindowSources } {
    const formatViolation = checkWindowFormat('pageBreak', format);
    if (formatViolation) {
        if (args.pageBreak !== undefined && args.pageBreak.length > 0) {
            throw new InputRequiredError(describeWindowViolation(formatViolation));
        }
        return { sources: {} };
    }
    const specs = { pageBreak: PAGE_BREAK_SPEC };
    const layer: OptionLayer<'pageBreak'> = {
        source: () => ({ kind: 'argument', name: 'pageBreak' }),
        values: { pageBreak: args.pageBreak },
    };
    const { values, errors, sources } = resolveOptions(specs, [layer, rcLayer(file.config, specs)]);
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first, file.path));
    const pageBreak = values.pageBreak ?? undefined;
    const named: WindowSources = {};
    if (sources.pageBreak) named.pageBreak = windowSource('pageBreak', sources.pageBreak);
    if (page.pageSizeSource) named.pageSize = page.pageSizeSource;
    // The page count is named as the argument unless only the config file set it.
    named.pages =
        args.pdf?.pages === undefined && readConfigKey(file.config, 'pdf.pages') != null
            ? { kind: 'rc', key: 'pdf.pages' }
            : { kind: 'argument', name: 'pdf.pages' };
    const violation =
        checkPageBreakPage(pageBreak, page.pageSize?.kind === 'content') ??
        (format === 'pdf'
            ? checkPageBreakPages(pageBreak, page.pages, sources.pageBreak?.kind === 'argument')
            : undefined);
    if (violation) throw new InputRequiredError(describeWindowViolation(violation, named));
    return { pageBreak, sources: named };
}

/**
 * Resolve `background`, whether an export leaves out its canvas background
 * (specs/cli.md "Leaving out the background"): the argument (`theme` or
 * `none`) over the config file's `background:`. Only svg, png and pptx take
 * `none`: an explicit one with another format is an input error worded by
 * `@nowline/config` (`background none applies to svg, png and pptx, not
 * pdf.`), and the config key is not read for those formats, so a project can
 * set it and still export pdf. `theme` is never an error. Returns `none` or
 * undefined: the kernel draws the theme's background unless told otherwise.
 */
export function resolveMcpBackground(
    format: string,
    args: { background?: string },
    file: McpConfigFile = NO_CONFIG_FILE,
): Extract<Background, 'none'> | undefined {
    const specs = { background: BACKGROUND_SPEC };
    const layer: OptionLayer<'background'> = {
        source: () => ({ kind: 'argument', name: 'background' }),
        values: { background: args.background },
    };
    // A bad value is an error where it is read: an argument for any format, a
    // config value only for a format that takes `none`.
    const { values, errors, sources } = resolveOptions(specs, [layer, rcLayer(file.config, specs)]);
    const [first] = errors;
    if (first && (first.source.kind === 'argument' || isBackgroundFormat(format))) {
        throw new InputRequiredError(describeOptionError(first, file.path));
    }
    const source = sources.background;
    if (source?.kind === 'argument') {
        const violation = checkBackgroundFormat(values.background, format);
        if (violation) {
            throw new InputRequiredError(describeBackgroundViolation(violation, source));
        }
    }
    return values.background === 'none' && isBackgroundFormat(format) ? 'none' : undefined;
}

/** `export_roadmap`'s `pdf` block. */
export interface McpPdfArguments {
    pageSize?: string;
    orientation?: string;
    /** 1 to 4 lengths in the CLI grammar (`"0.5in"`, `"1in,0.5in"`) or a number of points. */
    margin?: string | number;
    /** `1` (the default) or `"auto"`, as `--pages`. */
    pages?: string | number;
    /** The text-size floor in points (1 to 24), as `--min-text-size`; needs `pages: "auto"`. */
    minTextSize?: number;
}

/** `export_roadmap`'s `pptx` block. */
export interface McpPptxArguments {
    pageSize?: string;
    /** As `pdf.margin`, or a named margin (`"title-and-content"`). */
    margin?: string | number;
    /** The text-size floor in points (1 to 24), as `--min-text-size`. */
    minTextSize?: number;
}

export interface McpPageArguments {
    pdf?: McpPdfArguments;
    pptx?: McpPptxArguments;
}

export interface McpPageOptions {
    /** In the format's grammar: a PDF page or a PowerPoint slide size. */
    pageSize?: PageSize;
    /** Where `pageSize` came from (`pdf.pageSize`, or `config pdf.page-size`), for an error that names it. */
    pageSizeSource?: OptionSource;
    /** PDF only. */
    orientation?: PdfOrientation;
    /** Four sides in points; for pptx also a named margin. */
    margin?: PageMargin;
    /** PDF only: `auto` splits a tall roadmap onto several pages. */
    pages?: PdfPages;
    /** The text-size floor in points: pptx, and PDF with `pages: auto`. */
    minTextSize?: number;
}

/**
 * Resolve the page block of the export format (specs/paged-export.md D8)
 * through the parsers the CLI's `--page-size`, `--orientation`, `--margin`,
 * `--pages` and `--min-text-size` use, over the same format's block of the config file (`pdf: page-size`).
 * Only the block matching `format` is read: a `pdf` block on a pptx export,
 * or either block on a format that doesn't page, is ignored. Throws
 * `InputRequiredError` naming the argument (`pdf.pageSize`) or the config key
 * (`pdf.page-size`) for the first bad value.
 */
export function resolveMcpPageOptions(
    format: string,
    args: McpPageArguments,
    file: McpConfigFile = NO_CONFIG_FILE,
): McpPageOptions {
    if (!isPageFormat(format)) return {};
    const block: McpPdfArguments = args[format] ?? {};
    // The floor's spec is separate from `pageOptionSpecs`, as in the CLI.
    const specs = { ...pageOptionSpecs(format), minTextSize: minTextSizeSpec(format) };
    const layer: OptionLayer<'pageSize' | 'orientation' | 'margin' | 'pages' | 'minTextSize'> = {
        source: (key) => ({ kind: 'argument', name: `${format}.${key}` }),
        values: {
            pageSize: block.pageSize,
            orientation: block.orientation,
            margin: block.margin,
            pages: block.pages,
            minTextSize: block.minTextSize,
        },
    };
    const { values, errors, sources } = resolveOptions(specs, [layer, rcLayer(file.config, specs)]);
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first, file.path));
    const resolved: McpPageOptions = {};
    if (values.pageSize !== undefined) {
        resolved.pageSize = values.pageSize;
        if (sources.pageSize) resolved.pageSizeSource = sources.pageSize;
    }
    if (values.orientation !== undefined) resolved.orientation = values.orientation;
    if (values.margin !== undefined) resolved.margin = values.margin;
    if (values.pages !== undefined) resolved.pages = values.pages;
    if (values.minTextSize !== undefined) resolved.minTextSize = values.minTextSize;
    if (format === 'pdf' && block.minTextSize !== undefined && resolved.pages !== 'auto') {
        throw new InputRequiredError(
            'pdf.minTextSize applies to pdf with pdf.pages "auto", and to pptx.',
        );
    }
    return resolved;
}

// `--timezone`'s forms, through the same parser; the parser's text names the CLI.
function readZone(raw: string | undefined): NormalizedZone | undefined {
    if (raw === undefined) return undefined;
    try {
        return normalizeZone(raw);
    } catch (err) {
        if (!(err instanceof TimezoneError)) throw err;
        throw new InputRequiredError(`Invalid timezone: ${err.message.replace(/^nowline: /, '')}`);
    }
}

// Names the argument as the caller wrote it (`width`, or `pdf.pageSize` in a
// block), or the config key and its file: `Invalid config pdf.page-size
// "huge" in /repo/.config/nowline.yaml: ...`.
function describeOptionError<K extends string>(
    error: OptionError<K>,
    configPath: string | undefined,
): string {
    const fromFile = error.source.kind === 'rc';
    const raw = `"${String(error.raw)}"${fromFile && configPath ? ` in ${configPath}` : ''}`;
    const name =
        error.source.kind === 'argument'
            ? error.source.name
            : error.source.kind === 'rc'
              ? `config ${error.source.key}`
              : error.key;
    if (error.key === 'theme' && error.expected && !fromFile) {
        return `Unknown theme ${raw}. Expected one of: ${error.expected.join(', ')}.`;
    }
    if (error.expected) {
        return `Invalid ${name} ${raw}. Expected one of: ${error.expected.join(', ')}.`;
    }
    // The detail completes "Expected ...".
    if (error.key === 'minTextSize') return `Invalid ${name} ${raw}. Expected ${error.detail}.`;
    return `Invalid ${name} ${raw}: ${error.detail}`;
}

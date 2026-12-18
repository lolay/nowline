// The options the export paths read beyond the preview's: the page options of
// each paged format (PDF page size, orientation, margin, page count and text-size
// floor; PowerPoint slide size, margin and text-size floor), the font pair, the headless switch and the format the
// picker pre-selects. Each resolves over two layers through the specs in
// `@nowline/config`, so a value means here what it means to `nowline <file>`:
//
//   1. the `nowline.export.*` setting, when the user set it
//   2. the config file key (`.config/nowline.yaml` in the workspace folder,
//      else the user's), unless `nowline.ignoreConfigFile` is on
//
// Page options are format-specific (specs/paged-export.md D1): the
// `nowline.export.pdf.*` settings sit over the file's `pdf:` block and the
// `nowline.export.pptx.*` settings over its `pptx:` block, and an export reads
// only its own format's (see {@link pageOptionsFor}).
//
// then the built-in default, which is the kernel's. A setting left at its
// default is not a layer: VS Code reports a default through `get` exactly as
// it reports a value the user typed, so settings are read through `inspect`
// (see {@link readExportSettings}) and an untouched one counts as unset.
//
// Spec: specs/ide.md § Configuration.

import * as path from 'node:path';
import {
    BACKGROUND_FORMATS,
    BACKGROUND_SPEC,
    type Background,
    EXPORT_OPTION_SPECS,
    isBackgroundFormat,
    isSplitFormat,
    minTextSizeSpec,
    type NowlineRc,
    type OptionError,
    type OptionLayer,
    type OptionSource,
    PAGE_BREAK_FORMATS,
    PAGE_BREAK_SPEC,
    type PageFormat,
    pageOptionSpecs,
    rcLayer,
    resolveOptions,
    SPLIT_FORMATS,
    SPLIT_SPEC,
} from '@nowline/config';
import type { PageMargin, PageSize, PdfOrientation } from '@nowline/export-core';

/** `nowline.export.pdf.pages`: one page, or `auto` to split a tall roadmap. */
export type PdfPages = 'auto' | 1;

// ---- Settings ---------------------------------------------------------------

/**
 * The `nowline.export.*` settings the user actually set. A field is
 * `undefined` for a setting still at its default, so the rc can fill it and
 * the external CLI is not handed a flag nobody chose. `cliPath` and `width`
 * have no rc key; their defaults are their unset values.
 */
export interface ExportSettings {
    cliPath: string;
    pdfPageSize?: string;
    pdfOrientation?: string;
    pdfMargin?: string;
    /** `"1"` or `"auto"`. */
    pdfPages?: string;
    /** Points, 1 to 24; PDF reads it only with `pages: auto`. */
    pdfMinTextSize?: number;
    pptxPageSize?: string;
    pptxMargin?: string;
    /** Points, 1 to 24. */
    pptxMinTextSize?: number;
    fontSans?: string;
    fontMono?: string;
    headlessFonts?: boolean;
    pngScale?: number;
    msprojStart?: string;
    /**
     * The dates a PDF or PowerPoint export is cut into pieces at, as the
     * comma-separated string the CLI's `--split` takes (an array setting is
     * joined); `undefined` when empty or untouched.
     */
    split?: string;
    /**
     * The swimlane ids that each start a new page or slide of a PDF or
     * PowerPoint export, as the comma-separated string the CLI's `--page-break`
     * takes (an array setting is joined); `undefined` when empty or untouched.
     */
    pageBreak?: string;
    /** `nowline.export.background`: `theme` or `none`; `undefined` when untouched, so the config file's `background:` applies. */
    background?: string;
    /** Canvas-width cap in px. `0` leaves it unset, so the canvas fits its content. */
    width: number;
}

/** The slice of `WorkspaceConfiguration.inspect` that tells a user's value from the default. */
export interface SettingInspection<T> {
    globalValue?: T;
    workspaceValue?: T;
    workspaceFolderValue?: T;
    globalLanguageValue?: T;
    workspaceLanguageValue?: T;
    workspaceFolderLanguageValue?: T;
}

export type SettingInspector = <T>(key: string) => SettingInspection<T> | undefined;

/**
 * The value a user set, narrowest scope first, or `undefined` when only the
 * default is in play. `defaultValue` is deliberately not read.
 */
export function explicitValue<T>(inspection: SettingInspection<T> | undefined): T | undefined {
    if (!inspection) return undefined;
    return (
        inspection.workspaceFolderLanguageValue ??
        inspection.workspaceLanguageValue ??
        inspection.globalLanguageValue ??
        inspection.workspaceFolderValue ??
        inspection.workspaceValue ??
        inspection.globalValue
    );
}

/**
 * Read `nowline.export.*` through `inspect` (keys are relative to that
 * section, as `getConfiguration('nowline.export').inspect` takes them).
 */
export function readExportSettings(inspect: SettingInspector): ExportSettings {
    const explicit = <T>(key: string): T | undefined => explicitValue(inspect<T>(key));
    return {
        cliPath: explicit<string>('cliPath') ?? 'nowline',
        pdfPageSize: explicit<string>('pdf.pageSize'),
        pdfOrientation: explicit<string>('pdf.orientation'),
        pdfMargin: explicit<string>('pdf.margin'),
        pdfPages: explicit<string>('pdf.pages'),
        pdfMinTextSize: explicit<number>('pdf.minTextSize'),
        pptxPageSize: explicit<string>('pptx.pageSize'),
        pptxMargin: explicit<string>('pptx.margin'),
        pptxMinTextSize: explicit<number>('pptx.minTextSize'),
        fontSans: explicit<string>('fonts.sans'),
        fontMono: explicit<string>('fonts.mono'),
        headlessFonts: explicit<boolean>('fonts.headless'),
        pngScale: explicit<number>('png.scale'),
        msprojStart: explicit<string>('msproj.start'),
        split: splitSetting(explicit<string | readonly string[]>('split')),
        // An array of ids or one string, empty meaning unset, as the split dates are.
        pageBreak: splitSetting(explicit<string | readonly string[]>('pageBreak')),
        background: explicit<string>('background'),
        width: explicit<number>('width') ?? 0,
    };
}

/**
 * `nowline.export.split` as one comma-separated string: the setting is an
 * array of dates or one string, and empty (`""`, `[]`) means unset.
 */
function splitSetting(raw: string | readonly string[] | undefined): string | undefined {
    const text = Array.isArray(raw) ? raw.join(',') : raw;
    return typeof text === 'string' && text.trim() !== '' ? text : undefined;
}

// ---- Resolution -------------------------------------------------------------

/**
 * Who reads an export option, so a bad value is reported only where it
 * matters: the listed formats' exports, `all` of them, or `picker` for the
 * format the Export… command's picker pre-selects (read before any format is
 * chosen).
 */
export type ReadBy = readonly string[] | 'all' | 'picker';

export interface ExportOptionProblem {
    /** One line for the output channel and the warning toast. */
    message: string;
    /** The config file a bad value came from, so the toast can open it. */
    file?: string;
    /** Whose export reads the option (see {@link ReadBy}). */
    readBy: ReadBy;
}

/** The page options of one paged format, as the kernel takes them. */
export interface ResolvedPageOptions {
    /** In the format's grammar: a PDF page or a PowerPoint slide size. */
    pageSize?: PageSize;
    /** PDF only: a PowerPoint slide's shape comes from its size. */
    orientation?: PdfOrientation;
    /** Four sides in points; for PowerPoint also a named margin. */
    margin?: PageMargin;
    /** PDF only: PowerPoint always splits when one slide would be unreadable. */
    pages?: PdfPages;
    /**
     * The text-size floor in points: PowerPoint's, or PDF's with `pages:
     * auto` (see {@link pageOptionsFor}).
     */
    minTextSize?: number;
}

export interface ResolvedExportOptions {
    /** The `nowline.export.pdf.*` settings over the rc's `pdf:` block. */
    pdf: ResolvedPageOptions;
    /** The `nowline.export.pptx.*` settings over the rc's `pptx:` block. */
    pptx: Omit<ResolvedPageOptions, 'orientation' | 'pages'>;
    /** The `nowline.export.fonts.*` settings only; they rank as a flag does. */
    fontSans?: string;
    fontMono?: string;
    /** The rc fonts, which rank below `NOWLINE_FONT_*` (see `resolveFonts`). */
    rcFontSans?: string;
    rcFontMono?: string;
    headless: boolean;
    useSystemFonts: boolean;
    /** The rc `format`, as written; the format picker pre-selects it. */
    defaultFormat?: string;
    /**
     * `nowline.export.split` over the rc's `split:` (read by {@link splitFor},
     * for PDF and PowerPoint only): the first day of each new piece.
     */
    split?: readonly Date[];
    /**
     * `nowline.export.pageBreak` over the rc's `page-break:` (read by
     * {@link pageBreakFor}, for PDF and PowerPoint only): the swimlane ids that
     * each start a new page or slide.
     */
    pageBreak?: readonly string[];
    /**
     * `nowline.export.background` over the rc's `background:` (read by
     * {@link backgroundFor}, for svg, png and pptx only): `none` leaves the
     * canvas background out.
     */
    background?: Background;
    /**
     * Where the split and each page size came from (the setting, or the config
     * file's key), so an error about them names it. Absent for an object built
     * without {@link resolveExportOptions}.
     */
    sources?: {
        split?: OptionSource;
        pageBreak?: OptionSource;
        pdfPages?: OptionSource;
        background?: OptionSource;
        pdfPageSize?: OptionSource;
        pptxPageSize?: OptionSource;
    };
    /** Values that were rejected and replaced by the default; the export still runs. */
    problems: ExportOptionProblem[];
}

export interface ResolveExportContext {
    settings: ExportSettings;
    /** The loaded config file; `{}` when none was found or `nowline.ignoreConfigFile` is on. */
    rc: NowlineRc;
    /** The config file `rc` came from. */
    rcPath?: string;
    /**
     * What a relative font path in the file resolves against: the directory
     * holding its `.config` directory (`FoundConfig.root`).
     */
    rcRoot?: string;
}

const PDF_SPECS = pageOptionSpecs('pdf');
const PPTX_SPECS = pageOptionSpecs('pptx');

// Every page option is read for both formats up front (the format is picked
// after), so each format's keys are their own options here.
const EXPORT_SPECS = {
    pdfPageSize: PDF_SPECS.pageSize,
    // `pageOptionSpecs('pdf')` always carries one; the type is shared with pptx.
    pdfOrientation: PDF_SPECS.orientation as NonNullable<typeof PDF_SPECS.orientation>,
    pdfMargin: PDF_SPECS.margin,
    pdfPages: PDF_SPECS.pages as NonNullable<typeof PDF_SPECS.pages>,
    pdfMinTextSize: minTextSizeSpec('pdf'),
    pptxPageSize: PPTX_SPECS.pageSize,
    pptxMargin: PPTX_SPECS.margin,
    pptxMinTextSize: minTextSizeSpec('pptx'),
    fontSans: EXPORT_OPTION_SPECS.fontSans,
    fontMono: EXPORT_OPTION_SPECS.fontMono,
    headless: EXPORT_OPTION_SPECS.headless,
    useSystemFonts: EXPORT_OPTION_SPECS.useSystemFonts,
    format: EXPORT_OPTION_SPECS.format,
    split: SPLIT_SPEC,
    pageBreak: PAGE_BREAK_SPEC,
    background: BACKGROUND_SPEC,
};
type ExportKey = keyof typeof EXPORT_SPECS;

const FONT_SPECS = { fontSans: EXPORT_SPECS.fontSans, fontMono: EXPORT_SPECS.fontMono };

/** The setting each option reads; `undefined` for an rc-only key. */
const SETTING_NAMES: Readonly<Record<ExportKey, string | undefined>> = {
    pdfPageSize: 'nowline.export.pdf.pageSize',
    pdfOrientation: 'nowline.export.pdf.orientation',
    pdfMargin: 'nowline.export.pdf.margin',
    pdfPages: 'nowline.export.pdf.pages',
    pdfMinTextSize: 'nowline.export.pdf.minTextSize',
    pptxPageSize: 'nowline.export.pptx.pageSize',
    pptxMargin: 'nowline.export.pptx.margin',
    pptxMinTextSize: 'nowline.export.pptx.minTextSize',
    fontSans: 'nowline.export.fonts.sans',
    fontMono: 'nowline.export.fonts.mono',
    headless: 'nowline.export.fonts.headless',
    useSystemFonts: undefined,
    format: undefined,
    split: 'nowline.export.split',
    pageBreak: 'nowline.export.pageBreak',
    background: 'nowline.export.background',
};

// Each page option is read by its own format's export alone
// (specs/paged-export.md D1). The font options are read for PNG and PDF, but
// the formats that load fonts are the CLI's private set, so they are kept
// as `all` rather than copied here; split follows config's split formats.
const PDF: PageFormat = 'pdf';
const PPTX: PageFormat = 'pptx';

/** Whose export reads each option; a key with no entry here fails to compile. */
const READ_BY: Readonly<Record<ExportKey, ReadBy>> = {
    pdfPageSize: [PDF],
    pdfOrientation: [PDF],
    pdfMargin: [PDF],
    pdfPages: [PDF],
    pdfMinTextSize: [PDF],
    pptxPageSize: [PPTX],
    pptxMargin: [PPTX],
    pptxMinTextSize: [PPTX],
    fontSans: 'all',
    fontMono: 'all',
    headless: 'all',
    useSystemFonts: 'all',
    format: 'picker',
    split: SPLIT_FORMATS,
    pageBreak: PAGE_BREAK_FORMATS,
    background: BACKGROUND_FORMATS,
};

/** An empty string is the setting's "unset", as it is for the CLI's flags. */
function filled(value: string | undefined): string | undefined {
    return value === '' ? undefined : value;
}

function settingLayer(settings: ExportSettings): OptionLayer<ExportKey> {
    return {
        source: (key) => ({ kind: 'setting', name: SETTING_NAMES[key] ?? key }),
        values: {
            pdfPageSize: filled(settings.pdfPageSize),
            pdfOrientation: filled(settings.pdfOrientation),
            pdfMargin: filled(settings.pdfMargin),
            pdfPages: filled(settings.pdfPages),
            pdfMinTextSize: settings.pdfMinTextSize,
            pptxPageSize: filled(settings.pptxPageSize),
            pptxMargin: filled(settings.pptxMargin),
            pptxMinTextSize: settings.pptxMinTextSize,
            fontSans: filled(settings.fontSans),
            fontMono: filled(settings.fontMono),
            // A switch is on or left to the rc, as a flag is.
            headless: settings.headlessFonts || undefined,
            split: filled(settings.split),
            pageBreak: filled(settings.pageBreak),
            background: filled(settings.background),
        },
    };
}

/**
 * A font value from the config file, with a relative path resolved against
 * the project root (specs/paged-export.md D2). It counts as a path when the
 * font resolver would read it as one; an alias (`helvetica`) is kept.
 */
function configPath(value: string | undefined, root: string | undefined): string | undefined {
    if (value === undefined || root === undefined || path.isAbsolute(value)) return value;
    const isPath =
        value.startsWith('.') ||
        value.includes('/') ||
        value.includes(path.sep) ||
        /\.(ttf|otf|ttc)$/.test(value);
    return isPath ? path.resolve(root, value) : value;
}

function problemFor(
    error: OptionError<ExportKey>,
    rcPath: string | undefined,
): ExportOptionProblem {
    const fromRc = error.source.kind === 'rc';
    const name =
        error.source.kind === 'rc'
            ? `config ${error.source.key}`
            : error.source.kind === 'setting' || error.source.kind === 'flag'
              ? error.source.name
              : String(error.key);
    const accepted = error.expected ? ` (${error.expected.join(', ')})` : '';
    // A page size that is no form of its format reads `"letter" for pptx (...)`.
    const detail = error.detail.startsWith('for ') ? ` ${error.detail}` : `: ${error.detail}`;
    // The floor's detail completes "Expected ...".
    const floor = error.key === 'pdfMinTextSize' || error.key === 'pptxMinTextSize';
    const problem: ExportOptionProblem = {
        readBy: READ_BY[error.key],
        message: floor
            ? `Invalid ${name} "${String(error.raw)}". Expected ${error.detail}. Using the built-in default instead.`
            : `Invalid ${name} "${String(error.raw)}"${detail}${accepted}. Using the built-in default instead.`,
    };
    if (fromRc && rcPath) problem.file = rcPath;
    return problem;
}

/**
 * Resolve the export-only options over the settings and the rc. A value that
 * fails its parser is reported in `problems` and the option is left unset (so
 * the kernel's default applies), the way the preview treats a bad width; the
 * export still runs.
 */
export function resolveExportOptions(ctx: ResolveExportContext): ResolvedExportOptions {
    const layers = [settingLayer(ctx.settings), rcLayer(ctx.rc, EXPORT_SPECS)];
    const { values, errors, sources } = resolveOptions(EXPORT_SPECS, layers);
    // The fonts are not merged: the env sits between a setting and the rc.
    const settingFonts = resolveOptions(FONT_SPECS, layers.slice(0, 1)).values;
    const rcFonts = resolveOptions(FONT_SPECS, layers.slice(1)).values;
    return {
        pdf: {
            pageSize: values.pdfPageSize,
            orientation: values.pdfOrientation,
            margin: values.pdfMargin,
            pages: values.pdfPages,
            minTextSize: values.pdfMinTextSize,
        },
        pptx: {
            pageSize: values.pptxPageSize,
            margin: values.pptxMargin,
            minTextSize: values.pptxMinTextSize,
        },
        fontSans: settingFonts.fontSans,
        fontMono: settingFonts.fontMono,
        rcFontSans: configPath(rcFonts.fontSans, ctx.rcRoot),
        rcFontMono: configPath(rcFonts.fontMono, ctx.rcRoot),
        headless: values.headless ?? false,
        useSystemFonts: values.useSystemFonts ?? false,
        defaultFormat: values.format,
        // `-` (null) clears the file's value, as `--split -` does.
        split: values.split ?? undefined,
        pageBreak: values.pageBreak ?? undefined,
        background: values.background,
        sources: {
            ...(sources.split ? { split: sources.split } : {}),
            ...(sources.pageBreak ? { pageBreak: sources.pageBreak } : {}),
            ...(sources.pdfPages ? { pdfPages: sources.pdfPages } : {}),
            ...(sources.background ? { background: sources.background } : {}),
            ...(sources.pdfPageSize ? { pdfPageSize: sources.pdfPageSize } : {}),
            ...(sources.pptxPageSize ? { pptxPageSize: sources.pptxPageSize } : {}),
        },
        problems: errors.map((error) => problemFor(error, ctx.rcPath)),
    };
}

/**
 * The page options an export to `format` hands the kernel: the pdf block for
 * PDF, the pptx block for PowerPoint (never an orientation or a page count), and none for a
 * format that doesn't page, as the CLI reads no page key for it. PDF's text-size
 * floor is kept only with `pages: auto`: a stored preference is simply unused,
 * not an error, when the PDF stays one page (specs/paged-export-refinements.md Q3).
 */
export function pageOptionsFor(
    options: Pick<ResolvedExportOptions, 'pdf' | 'pptx'>,
    format: string,
): ResolvedPageOptions {
    if (format === 'pdf') {
        const { minTextSize: floor, ...rest } = options.pdf;
        return options.pdf.pages === 'auto' && floor !== undefined
            ? { ...rest, minTextSize: floor }
            : rest;
    }
    if (format === 'pptx') {
        return {
            pageSize: options.pptx.pageSize,
            margin: options.pptx.margin,
            minTextSize: options.pptx.minTextSize,
        };
    }
    return {};
}

/**
 * The dates an export to `format` is cut at: only PDF and PowerPoint hold
 * pages, and the config file's `split:` is not read for the others, so a
 * project can set it and still export SVG.
 */
export function splitFor(
    options: Pick<ResolvedExportOptions, 'split'>,
    format: string,
): readonly Date[] | undefined {
    return isSplitFormat(format) ? options.split : undefined;
}

/**
 * `none` when an export to `format` leaves out the canvas background: only
 * svg, png and pptx can, and the config file's `background:` is not read for
 * the others, so a project can set it and still export PDF.
 */
export function backgroundFor(
    options: Pick<ResolvedExportOptions, 'background'>,
    format: string,
): 'none' | undefined {
    return options.background === 'none' && isBackgroundFormat(format) ? 'none' : undefined;
}

/**
 * The swimlane ids an export to `format` starts new pages at: only PDF and
 * PowerPoint hold pages, and the config file's `page-break:` is not read for
 * the others, so a project can set it and still export SVG.
 */
export function pageBreakFor(
    options: Pick<ResolvedExportOptions, 'pageBreak'>,
    format: string,
): readonly string[] | undefined {
    return isSplitFormat(format) ? options.pageBreak : undefined;
}

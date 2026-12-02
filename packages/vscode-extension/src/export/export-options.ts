// The options the export paths read beyond the preview's: PDF page size,
// orientation and margin, the font pair, the headless switch and the format
// the picker pre-selects. Each resolves over two layers through the specs in
// `@nowline/config`, so a value means here what it means to `nowline <file>`:
//
//   1. the `nowline.export.*` setting, when the user set it
//   2. the `.nowlinerc` key, unless `nowline.ignoreRcFile` is on
//
// then the built-in default, which is the kernel's. A setting left at its
// default is not a layer: VS Code reports a default through `get` exactly as
// it reports a value the user typed, so settings are read through `inspect`
// (see {@link readExportSettings}) and an untouched one counts as unset.
//
// Spec: specs/ide.md § Configuration.

import {
    EXPORT_OPTION_SPECS,
    type NowlineRc,
    type OptionError,
    type OptionLayer,
    rcLayer,
    resolveOptions,
    SURFACE_OPTION_SPECS,
} from '@nowline/config';
import type { PdfOrientation, PdfPageSize } from '@nowline/export-core';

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
    fontSans?: string;
    fontMono?: string;
    headlessFonts?: boolean;
    pngScale?: number;
    msprojStart?: string;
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
        fontSans: explicit<string>('fonts.sans'),
        fontMono: explicit<string>('fonts.mono'),
        headlessFonts: explicit<boolean>('fonts.headless'),
        pngScale: explicit<number>('png.scale'),
        msprojStart: explicit<string>('msproj.start'),
        width: explicit<number>('width') ?? 0,
    };
}

// ---- Resolution -------------------------------------------------------------

export interface ExportOptionProblem {
    /** One line for the output channel and the warning toast. */
    message: string;
    /** The `.nowlinerc` a bad rc value came from, so the toast can open it. */
    file?: string;
}

export interface ResolvedExportOptions {
    pageSize?: PdfPageSize;
    orientation?: PdfOrientation;
    /** Page margin in points. */
    marginPt?: number;
    /** The `nowline.export.fonts.*` settings only; they rank as a flag does. */
    fontSans?: string;
    fontMono?: string;
    /** The rc fonts, which rank below `NOWLINE_FONT_*` (see `resolveFonts`). */
    rcFontSans?: string;
    rcFontMono?: string;
    headless: boolean;
    useSystemFonts: boolean;
    /** The rc `defaultFormat`, as written; the format picker pre-selects it. */
    defaultFormat?: string;
    /** Values that were rejected and replaced by the default; the export still runs. */
    problems: ExportOptionProblem[];
}

export interface ResolveExportContext {
    settings: ExportSettings;
    /** The loaded `.nowlinerc`; `{}` when none was found or `nowline.ignoreRcFile` is on. */
    rc: NowlineRc;
    /** The `.nowlinerc` the config came from. */
    rcPath?: string;
}

const EXPORT_SPECS = {
    pageSize: SURFACE_OPTION_SPECS.pageSize,
    orientation: EXPORT_OPTION_SPECS.orientation,
    margin: EXPORT_OPTION_SPECS.margin,
    fontSans: EXPORT_OPTION_SPECS.fontSans,
    fontMono: EXPORT_OPTION_SPECS.fontMono,
    headless: EXPORT_OPTION_SPECS.headless,
    useSystemFonts: EXPORT_OPTION_SPECS.useSystemFonts,
    defaultFormat: EXPORT_OPTION_SPECS.defaultFormat,
};
type ExportKey = keyof typeof EXPORT_SPECS;

const FONT_SPECS = { fontSans: EXPORT_SPECS.fontSans, fontMono: EXPORT_SPECS.fontMono };

/** The setting each option reads; `undefined` for an rc-only key. */
const SETTING_NAMES: Readonly<Record<ExportKey, string | undefined>> = {
    pageSize: 'nowline.export.pdf.pageSize',
    orientation: 'nowline.export.pdf.orientation',
    margin: 'nowline.export.pdf.margin',
    fontSans: 'nowline.export.fonts.sans',
    fontMono: 'nowline.export.fonts.mono',
    headless: 'nowline.export.fonts.headless',
    useSystemFonts: undefined,
    defaultFormat: undefined,
};

/** An empty string is the setting's "unset", as it is for the CLI's flags. */
function filled(value: string | undefined): string | undefined {
    return value === '' ? undefined : value;
}

function settingLayer(settings: ExportSettings): OptionLayer<ExportKey> {
    return {
        source: (key) => ({ kind: 'setting', name: SETTING_NAMES[key] ?? key }),
        values: {
            pageSize: filled(settings.pdfPageSize),
            orientation: filled(settings.pdfOrientation),
            margin: filled(settings.pdfMargin),
            fontSans: filled(settings.fontSans),
            fontMono: filled(settings.fontMono),
            // A switch is on or left to the rc, as a flag is.
            headless: settings.headlessFonts || undefined,
        },
    };
}

function problemFor(
    error: OptionError<ExportKey>,
    rcPath: string | undefined,
): ExportOptionProblem {
    const fromRc = error.source.kind === 'rc';
    const name =
        error.source.kind === 'rc'
            ? `.nowlinerc ${error.source.key}`
            : error.source.kind === 'setting' || error.source.kind === 'flag'
              ? error.source.name
              : String(error.key);
    const accepted = error.expected ? ` (${error.expected.join(', ')})` : '';
    const problem: ExportOptionProblem = {
        message: `Invalid ${name} "${String(error.raw)}": ${error.detail}${accepted}. Using the built-in default instead.`,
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
    const { values, errors } = resolveOptions(EXPORT_SPECS, layers);
    // The fonts are not merged: the env sits between a setting and the rc.
    const settingFonts = resolveOptions(FONT_SPECS, layers.slice(0, 1)).values;
    const rcFonts = resolveOptions(FONT_SPECS, layers.slice(1)).values;
    return {
        pageSize: values.pageSize,
        orientation: values.orientation,
        marginPt: values.margin,
        fontSans: settingFonts.fontSans,
        fontMono: settingFonts.fontMono,
        rcFontSans: rcFonts.fontSans,
        rcFontMono: rcFonts.fontMono,
        headless: values.headless ?? false,
        useSystemFonts: values.useSystemFonts ?? false,
        defaultFormat: values.defaultFormat,
        problems: errors.map((error) => problemFor(error, ctx.rcPath)),
    };
}

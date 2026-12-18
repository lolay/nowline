// The Export… command's format catalog and the `nowline` arguments an external
// CLI run is built from. Kept free of the `vscode` module so both are unit
// tested (specs/ide.md § Export to other formats).

import { isSplitFormat, isWindowFormat } from '@nowline/config';
import { type ResolvedRenderOptions, resolveExportWidth } from '../preview/option-resolver.js';
import type { ExportSettings, PdfPages } from './export-options.js';

/**
 * Catalog of export targets surfaced in the QuickPick. Each one becomes a
 * `nowline -f <format>` invocation; the runner derives sensible default
 * filenames and adds the format-specific flags from settings.
 */
export type ExportTarget = {
    format: 'pdf' | 'png' | 'svg' | 'html' | 'mermaid' | 'xlsx' | 'pptx' | 'msproj' | 'json';
    label: string;
    detail: string;
    extension: string;
    fileFilters: { [name: string]: string[] };
};

export const EXPORT_TARGETS: ExportTarget[] = [
    {
        format: 'pdf',
        label: 'PDF',
        detail: 'Print-ready (page size, margins from settings)',
        extension: 'pdf',
        fileFilters: { PDF: ['pdf'] },
    },
    {
        format: 'png',
        label: 'PNG',
        detail: 'High-quality raster (in-process via resvg WASM)',
        extension: 'png',
        fileFilters: { PNG: ['png'] },
    },
    {
        format: 'svg',
        label: 'SVG',
        detail: 'Scalable vector (in-process render)',
        extension: 'svg',
        fileFilters: { SVG: ['svg'] },
    },
    {
        format: 'html',
        label: 'HTML',
        detail: 'Standalone document',
        extension: 'html',
        fileFilters: { HTML: ['html'] },
    },
    {
        format: 'mermaid',
        label: 'Mermaid (Markdown)',
        detail: 'Gantt diagram for docs',
        extension: 'md',
        fileFilters: { Markdown: ['md', 'markdown'] },
    },
    {
        format: 'xlsx',
        label: 'Excel (XLSX)',
        detail: 'Tabular dump for analysis',
        extension: 'xlsx',
        fileFilters: { Excel: ['xlsx'] },
    },
    {
        format: 'pptx',
        label: 'PowerPoint (PPTX)',
        detail: 'One editable slide (page size, margins from settings)',
        extension: 'pptx',
        fileFilters: { PowerPoint: ['pptx'] },
    },
    {
        format: 'msproj',
        label: 'MS Project XML',
        detail: 'Microsoft Project import',
        extension: 'xml',
        fileFilters: { 'MS Project XML': ['xml'] },
    },
    {
        format: 'json',
        label: 'JSON (canonical)',
        detail: 'Round-trippable AST',
        extension: 'json',
        fileFilters: { JSON: ['json'] },
    },
];

// The CLI's shorthands for a format (`normalizeFormatAlias` in
// `packages/cli/src/cli/formats.ts`), so an rc `format: md` picks the
// same target here as it does there.
const FORMAT_ALIASES: Readonly<Record<string, ExportTarget['format']>> = {
    'ms-project': 'msproj',
    msproject: 'msproj',
    mspx: 'msproj',
    md: 'mermaid',
    markdown: 'mermaid',
    excel: 'xlsx',
    'ms-excel': 'xlsx',
    powerpoint: 'pptx',
    'ms-powerpoint': 'pptx',
};

/**
 * The target the picker pre-selects for an rc `format`, or `undefined`
 * when there is none or it names no target this command offers (`nowline` is
 * a CLI output format the picker has no row for).
 */
export function defaultExportTarget(defaultFormat: string | undefined): ExportTarget | undefined {
    if (!defaultFormat) return undefined;
    const lower = defaultFormat.trim().toLowerCase();
    const format = FORMAT_ALIASES[lower] ?? lower;
    return EXPORT_TARGETS.find((target) => target.format === format);
}

/**
 * The arguments for an external `nowline` run. The preview's resolved options
 * are always passed (the export must match the preview). The export-only
 * settings are passed only when the user set them: the CLI reads the same
 * config file itself, so a flag for an untouched default would shadow the
 * config key it is meant to defer to. `pdfPages` is the PDF page count the
 * export will use (the setting over the config file's `pdf: pages`); it gates
 * the PDF text-size floor, and defaults to the setting alone.
 */
export function buildCliArgs(
    target: ExportTarget,
    sourcePath: string,
    destPath: string,
    settings: ExportSettings,
    options: ResolvedRenderOptions,
    pdfPages: PdfPages | undefined = settings.pdfPages === 'auto' ? 'auto' : 1,
): string[] {
    const { theme, today, locale, showLinks, nonWorking, from, until, assetRoot } = options;
    const args: string[] = [sourcePath, '-f', target.format, '-o', destPath];
    args.push('--theme', theme);
    // `null` → suppress the now-line (CLI: `--now -`)
    // `Date` → pin to that date (CLI: `--now YYYY-MM-DD`)
    if (today === null) {
        args.push('--now', '-');
    } else {
        const y = today.getUTCFullYear();
        const m = String(today.getUTCMonth() + 1).padStart(2, '0');
        const d = String(today.getUTCDate()).padStart(2, '0');
        args.push('--now', `${y}-${m}-${d}`);
    }
    if (locale) args.push('--locale', locale);
    if (!showLinks) args.push('--no-links');
    // Only when set: a CLI older than the display option rejects an unknown
    // flag, and unset must let the file's own key apply.
    if (nonWorking) args.push('--non-working', nonWorking);
    // Drawn formats only, and only when set: the CLI refuses the flags for the
    // others, and a CLI older than the cutoff or the start bound rejects an
    // unknown flag.
    const drawn = isWindowFormat(target.format);
    // A bound the reader cleared in the preview is `-`: the CLI would otherwise
    // read the config file's own and draw what the preview does not.
    if (drawn) {
        if (from) args.push('--from', from.toISOString().slice(0, 10));
        else if (options.fromCleared) args.push('--from', '-');
        if (until) args.push('--until', until.toISOString().slice(0, 10));
        else if (options.untilCleared) args.push('--until', '-');
    }
    // Only when the setting is set (the CLI reads the config file's `background:`
    // itself), and it names its own error when `none` meets a format that
    // cannot leave the background out; a CLI older than `--background` rejects
    // an unknown flag.
    if (settings.background) args.push('--background', settings.background);
    // Only when the setting is set (the CLI reads the config file's `split:`
    // itself), and for the formats that hold pages: the CLI refuses it for the
    // others, and a CLI older than `--split` rejects an unknown flag.
    if (settings.split && isSplitFormat(target.format)) {
        args.push('--split', settings.split);
    }
    // The same for `--page-break`: only when set, and only for the paged formats.
    if (settings.pageBreak && isSplitFormat(target.format)) {
        args.push('--page-break', settings.pageBreak);
    }
    // Width cap (deliberate export setting; not preview-coupled). `0`/unset
    // omits the flag so the CLI fits the canvas to its content.
    const width = resolveExportWidth(settings.width);
    if (width !== undefined) args.push('--width', String(width));
    if (assetRoot) args.push('--asset-root', assetRoot);

    // Each paged format takes its own settings; the CLI rejects --orientation
    // and --pages for pptx and any page flag for a format that doesn't page.
    if (target.format === 'pdf') {
        if (settings.pdfPageSize) args.push('--page-size', settings.pdfPageSize);
        if (settings.pdfOrientation) args.push('--orientation', settings.pdfOrientation);
        if (settings.pdfMargin) args.push('--margin', settings.pdfMargin);
        if (settings.pdfPages) args.push('--pages', settings.pdfPages);
        // The CLI refuses a floor given with a PDF that stays one page, but a
        // setting is a stored preference: unused then, not an error.
        if (settings.pdfMinTextSize !== undefined && pdfPages === 'auto') {
            args.push('--min-text-size', String(settings.pdfMinTextSize));
        }
    } else if (target.format === 'pptx') {
        if (settings.pptxPageSize) args.push('--page-size', settings.pptxPageSize);
        if (settings.pptxMargin) args.push('--margin', settings.pptxMargin);
        if (settings.pptxMinTextSize !== undefined) {
            args.push('--min-text-size', String(settings.pptxMinTextSize));
        }
    }

    if (target.format === 'pdf' || target.format === 'png') {
        if (settings.fontSans) args.push('--font-sans', settings.fontSans);
        if (settings.fontMono) args.push('--font-mono', settings.fontMono);
        if (settings.headlessFonts) args.push('--headless');
    }

    if (target.format === 'png' && settings.pngScale !== undefined) {
        args.push('--scale', String(settings.pngScale));
    }

    if (target.format === 'msproj' && settings.msprojStart) {
        args.push('--start', settings.msprojStart);
    }

    return args;
}

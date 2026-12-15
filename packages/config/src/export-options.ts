// The export-only options a surface reads beside the shared five: the page
// options of each paged format, the default format, the font choices and the
// two font switches. They live next to {@link SURFACE_OPTION_SPECS} so the CLI
// and the VS Code extension parse the same config keys the same way
// (specs/surface-options.md §3.1); each surface adds them to its own table.
//
// Page options are format-specific (specs/paged-export.md D1): the config
// keeps them under the format's block (`pdf: page-size`, `pptx: margin`), and
// a surface reads the block of the format it exports with `pageOptionSpecs`.

import { lengthToPoints, type PdfOrientation, parseLength } from '@nowline/export-core';
import {
    type OptionParse,
    type OptionSpec,
    SURFACE_OPTION_SPECS,
    type SurfaceOptionSpecs,
} from './surface-options.js';

export type { PdfOrientation };

export const PDF_ORIENTATIONS: readonly PdfOrientation[] = ['portrait', 'landscape', 'auto'];

/** The formats with page options, and so a block in the config file. */
export const PAGE_FORMATS = ['pdf', 'pptx'] as const;
export type PageFormat = (typeof PAGE_FORMATS)[number];

export function isPageFormat(format: string): format is PageFormat {
    return (PAGE_FORMATS as readonly string[]).includes(format);
}

/** The keys each format's block takes, in the order they are documented. */
export const PAGE_KEYS: Readonly<Record<PageFormat, readonly string[]>> = {
    pdf: ['page-size', 'orientation', 'margin'],
    pptx: ['page-size', 'margin'],
};

/** An rc key read as a string; any other type is ignored, as it always was. */
function lenientString(raw: unknown): OptionParse<string> {
    return { ok: true, value: typeof raw === 'string' ? raw : undefined };
}

/** An rc or flag switch: only a literal `true` turns it on. */
function lenientSwitch(raw: unknown): OptionParse<boolean> {
    return { ok: true, value: raw === true ? true : undefined };
}

function parseOrientation(raw: unknown): OptionParse<PdfOrientation> {
    if (raw === '') return { ok: true, value: undefined };
    const lower = typeof raw === 'string' ? raw.toLowerCase() : undefined;
    const found = PDF_ORIENTATIONS.find((orientation) => orientation === lower);
    if (found) return { ok: true, value: found };
    return { ok: false, detail: 'must be an orientation', expected: PDF_ORIENTATIONS };
}

function parseMargin(raw: unknown): OptionParse<number> {
    if (raw === '') return { ok: true, value: undefined };
    // A bare number is points; YAML and JSON hand the config one over as a number.
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
        return { ok: true, value: raw };
    }
    const text = String(raw);
    if (/^\d+(?:\.\d+)?$/.test(text)) return { ok: true, value: Number(text) };
    try {
        return { ok: true, value: lengthToPoints(parseLength(text)) };
    } catch (err) {
        return { ok: false, detail: err instanceof Error ? err.message : String(err) };
    }
}

/** How `--orientation` and `pdf: orientation` are read. */
export const ORIENTATION_PARSE = parseOrientation;
/** How `--margin` and a block's `margin` are read: points. */
export const MARGIN_PARSE = parseMargin;

/** The page options of one format. `orientation` is PDF's only. */
export interface PageOptionSpecs {
    pageSize: SurfaceOptionSpecs['pageSize'];
    orientation?: OptionSpec<PdfOrientation>;
    /** Page margin in points. */
    margin: OptionSpec<number>;
}

const PAGE_OPTION_SPECS: Readonly<Record<PageFormat, Readonly<PageOptionSpecs>>> = {
    pdf: Object.freeze({
        pageSize: { rcKey: 'pdf.page-size', parse: SURFACE_OPTION_SPECS.pageSize.parse },
        orientation: { rcKey: 'pdf.orientation', parse: parseOrientation },
        margin: { rcKey: 'pdf.margin', parse: parseMargin },
    }),
    pptx: Object.freeze({
        pageSize: { rcKey: 'pptx.page-size', parse: SURFACE_OPTION_SPECS.pageSize.parse },
        margin: { rcKey: 'pptx.margin', parse: parseMargin },
    }),
};

/**
 * The page option specs of `format`, reading that format's config block. Pass
 * them to `resolveOptions` and `rcLayer` like any other table; the flag layer
 * supplies `--page-size`, `--orientation` and `--margin` under the same keys.
 */
export function pageOptionSpecs(format: PageFormat): Readonly<PageOptionSpecs> {
    return PAGE_OPTION_SPECS[format];
}

/** How the `locale` key is read: a BCP-47 tag as written (the CLI and `--serve` read it). */
export const LOCALE_SPEC: Readonly<OptionSpec<string>> = Object.freeze({
    rcKey: 'locale',
    parse: lenientString,
});

export interface ExportOptionSpecs {
    /** The default output format: the `format` key, used when no flag or extension gives one. */
    format: OptionSpec<string>;
    fontSans: OptionSpec<string>;
    fontMono: OptionSpec<string>;
    headless: OptionSpec<boolean>;
    useSystemFonts: OptionSpec<boolean>;
}

/**
 * The export-only option specs, in the order their errors are reported. Add
 * them to a surface's table after {@link SURFACE_OPTION_SPECS}; page options
 * come from {@link pageOptionSpecs} once the format is known.
 */
export const EXPORT_OPTION_SPECS: Readonly<ExportOptionSpecs> = Object.freeze({
    format: { rcKey: 'format', parse: lenientString },
    fontSans: { rcKey: 'font-sans', parse: lenientString },
    fontMono: { rcKey: 'font-mono', parse: lenientString },
    headless: { rcKey: 'headless', parse: lenientSwitch },
    useSystemFonts: { rcKey: 'use-system-fonts', parse: lenientSwitch },
});

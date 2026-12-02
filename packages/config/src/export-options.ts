// The export-only options a surface reads beside the shared five: PDF
// orientation and margin, the default format, the font choices and the two
// font switches. They live next to {@link SURFACE_OPTION_SPECS} so the CLI and
// the VS Code extension parse the same `.nowlinerc` keys the same way
// (specs/surface-options.md §3.1); each surface adds them to its own table.

import { lengthToPoints, type PdfOrientation, parseLength } from '@nowline/export-core';
import type { OptionParse, OptionSpec } from './surface-options.js';

export type { PdfOrientation };

export const PDF_ORIENTATIONS: readonly PdfOrientation[] = ['portrait', 'landscape', 'auto'];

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
    // A bare number is points; YAML and JSON hand the rc one over as a number.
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

export interface ExportOptionSpecs {
    orientation: OptionSpec<PdfOrientation>;
    /** Page margin in points. */
    margin: OptionSpec<number>;
    defaultFormat: OptionSpec<string>;
    fontSans: OptionSpec<string>;
    fontMono: OptionSpec<string>;
    headless: OptionSpec<boolean>;
    useSystemFonts: OptionSpec<boolean>;
}

/**
 * The export-only option specs, in the order their errors are reported. Add
 * them to a surface's table after {@link SURFACE_OPTION_SPECS}.
 */
export const EXPORT_OPTION_SPECS: Readonly<ExportOptionSpecs> = Object.freeze({
    orientation: { rcKey: 'pdfOrientation', parse: parseOrientation },
    margin: { rcKey: 'pdfMargin', parse: parseMargin },
    defaultFormat: { rcKey: 'defaultFormat', parse: lenientString },
    fontSans: { rcKey: 'fontSans', parse: lenientString },
    fontMono: { rcKey: 'fontMono', parse: lenientString },
    headless: { rcKey: 'headlessFonts', parse: lenientSwitch },
    useSystemFonts: { rcKey: 'useSystemFonts', parse: lenientSwitch },
});

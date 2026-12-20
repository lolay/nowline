// The export-only options a surface reads beside the shared five: the page
// options of each paged format, the default format, the font choices and the
// two font switches. They live next to {@link SURFACE_OPTION_SPECS} so the CLI
// and the VS Code extension parse the same config keys the same way
// (specs/surface-options.md §3.1); each surface adds them to its own table.
//
// Page options are format-specific (specs/paged-export.md D1): the config
// keeps them under the format's block (`pdf: page-size`, `pptx: margin`), and
// a surface reads the block of the format it exports with `pageOptionSpecs`.

import {
    isMinTextSize,
    MarginParseError,
    MIN_TEXT_SIZE_RANGE_PT,
    MinTextSizeParseError,
    type PageMargin,
    type PageSize,
    PageSizeParseError,
    type PdfOrientation,
    type PptxPageSize,
    parseMargin,
    parseMinTextSize,
    parsePptxPageSize,
} from '@nowline/export-core';
import {
    type OptionParse,
    type OptionSpec,
    pageSizeFailure,
    SURFACE_OPTION_SPECS,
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
    pdf: ['page-size', 'orientation', 'margin', 'pages', 'min-text-size'],
    pptx: ['page-size', 'margin', 'min-text-size'],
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

/** What `--pages` and `pdf: pages` take: one page, or as many as the text needs. */
export type PdfPages = 'auto' | 1;
export const PDF_PAGES: readonly string[] = ['1', 'auto'];

// `1` arrives as the number from YAML and MCP, and as the string from the flag.
function parsePages(raw: unknown): OptionParse<PdfPages> {
    if (raw === '' || raw === undefined) return { ok: true, value: undefined };
    if (raw === 1 || raw === '1') return { ok: true, value: 1 };
    if (typeof raw === 'string' && raw.toLowerCase() === 'auto') return { ok: true, value: 'auto' };
    return { ok: false, detail: 'must be 1 or auto', expected: PDF_PAGES };
}

/**
 * A margin in `format`'s grammar (specs/paged-export.md D5): 1 to 4 lengths,
 * and for pptx a named margin. A number is points on every side; YAML and
 * JSON hand the config one over as a number, and MCP takes one.
 */
function marginParser(format: PageFormat): (raw: unknown) => OptionParse<PageMargin> {
    return (raw) => {
        if (raw === '') return { ok: true, value: undefined };
        try {
            const input = typeof raw === 'number' ? raw : String(raw);
            return { ok: true, value: parseMargin(input, format) };
        } catch (err) {
            if (!(err instanceof MarginParseError)) throw err;
            return { ok: false, detail: err.message };
        }
    };
}

/**
 * A text-size floor in points (specs/paged-export-refinements.md Q2): a bare
 * number or `<n>pt`, 1 to 24. YAML and MCP hand the config a number; the flag
 * a string. The failure's detail completes "Expected ...".
 */
function parseMinTextSizeOption(raw: unknown): OptionParse<number> {
    if (raw === '' || raw === undefined) return { ok: true, value: undefined };
    if (typeof raw === 'number' && isMinTextSize(raw)) return { ok: true, value: raw };
    if (typeof raw === 'string') {
        try {
            return { ok: true, value: parseMinTextSize(raw) };
        } catch (err) {
            if (!(err instanceof MinTextSizeParseError)) throw err;
        }
    }
    return {
        ok: false,
        detail: `a size in points from ${MIN_TEXT_SIZE_RANGE_PT.min} to ${MIN_TEXT_SIZE_RANGE_PT.max}, like 8 or 7.5pt`,
    };
}

function parsePptxPageSizeOption(raw: unknown): OptionParse<PptxPageSize> {
    if (raw === '') return { ok: true, value: undefined };
    try {
        return { ok: true, value: parsePptxPageSize(String(raw)) };
    } catch (err) {
        if (!(err instanceof PageSizeParseError)) throw err;
        return pageSizeFailure(err);
    }
}

const WINDOW_DATE_DETAIL = 'must be YYYY-MM-DD, a real calendar date';
const WINDOW_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A bound of a drawn render's window: the cutoff `until` (specs/render-cutoff.md
 * D2) or the start bound `from` (specs/render-from.md D3). A real calendar day
 * as `YYYY-MM-DD`, read as UTC midnight. A config file may write it unquoted,
 * which YAML hands over as a Date. `-` is a parsed "unset", so a flag can
 * clear a config value (`null`, as `--now -`); empty is unset too.
 */
function parseWindowDate(raw: unknown): OptionParse<Date | null> {
    if (raw === '' || raw === undefined) return { ok: true, value: undefined };
    if (raw === '-') return { ok: true, value: null };
    const day = parseDay(raw);
    return day ? { ok: true, value: day } : { ok: false, detail: WINDOW_DATE_DETAIL };
}

/** A real calendar day as UTC midnight: a `YYYY-MM-DD` string, or the Date YAML makes of one. */
function parseDay(raw: unknown): Date | undefined {
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
        const day = new Date(raw);
        day.setUTCHours(0, 0, 0, 0);
        return day;
    }
    const match = typeof raw === 'string' ? WINDOW_DAY.exec(raw) : null;
    if (match) {
        const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
        const date = new Date(Date.UTC(2000, 0, 1));
        date.setUTCFullYear(year, month - 1, day);
        if (
            date.getUTCFullYear() === year &&
            date.getUTCMonth() === month - 1 &&
            date.getUTCDate() === day
        ) {
            return date;
        }
    }
    return undefined;
}

/**
 * How `--until` and the `until` key are read. Drawn formats only: a surface
 * ignores the key for the others, and an explicit flag with one is its error.
 */
export const UNTIL_SPEC: Readonly<OptionSpec<Date | null>> = Object.freeze({
    rcKey: 'until',
    parse: parseWindowDate,
});

/**
 * How `--from` and the `from` key are read (specs/render-from.md D3): the first
 * day a drawn render shows, read as `until` is. Drawn formats only, as
 * {@link UNTIL_SPEC}. It is `from`, not `start`: the DSL's `start:` and
 * MS Project's `--start` are different things (D2).
 */
export const FROM_SPEC: Readonly<OptionSpec<Date | null>> = Object.freeze({
    rcKey: 'from',
    parse: parseWindowDate,
});

const SPLIT_DETAIL = 'must be dates YYYY-MM-DD, comma-separated';

/**
 * The split dates (specs/render-from.md D12): real calendar days as UTC
 * midnight, each the first day of a new piece. A flag gives them as one
 * comma-separated string; a config file as a YAML list, one comma-separated
 * string, or a single bare date (which YAML hands over as a Date). `-` is a
 * parsed "unset" (`null`) so a flag can clear a config value; empty, and an
 * empty list, are unset too. The order of the dates, and how they sit beside
 * `from` and `until`, are the surface's checks.
 */
function parseSplit(raw: unknown): OptionParse<readonly Date[] | null> {
    if (raw === '' || raw === undefined) return { ok: true, value: undefined };
    if (raw === '-') return { ok: true, value: null };
    let parts: unknown[];
    if (Array.isArray(raw)) {
        parts = raw;
    } else if (typeof raw === 'string') {
        parts = raw.split(',').map((part) => part.trim());
    } else {
        parts = [raw];
    }
    if (parts.length === 0) return { ok: true, value: undefined };
    const days: Date[] = [];
    for (const part of parts) {
        const day = parseDay(typeof part === 'string' ? part.trim() : part);
        if (!day) return { ok: false, detail: SPLIT_DETAIL };
        days.push(day);
    }
    return { ok: true, value: days };
}

/**
 * How `--split` and the `split` key are read (specs/render-from.md D12). pdf
 * and pptx only: a surface ignores the key for the other formats, and an
 * explicit flag with one is its error.
 */
export const SPLIT_SPEC: Readonly<OptionSpec<readonly Date[] | null>> = Object.freeze({
    rcKey: 'split',
    parse: parseSplit,
});

const PAGE_BREAK_DETAIL = 'must be swimlane ids, comma-separated';

/**
 * The swimlanes that each start a new page or slide: ids, as a flag gives them
 * (one comma-separated string) or a config file does (a YAML list, one
 * comma-separated string, or a single id). Duplicates are dropped, first
 * occurrence kept. `-` is a parsed "unset" (`null`) so a flag can clear a
 * config value; empty, and an empty list, are unset too. Whether the ids name
 * lanes of the roadmap is the kernel's check, once includes have resolved.
 */
function parsePageBreak(raw: unknown): OptionParse<readonly string[] | null> {
    if (raw === '' || raw === undefined) return { ok: true, value: undefined };
    if (raw === '-') return { ok: true, value: null };
    let parts: unknown[];
    if (Array.isArray(raw)) {
        parts = raw;
    } else if (typeof raw === 'string') {
        parts = raw.split(',');
    } else {
        parts = [raw];
    }
    if (parts.length === 0) return { ok: true, value: undefined };
    const ids: string[] = [];
    for (const part of parts) {
        const id = typeof part === 'string' ? part.trim() : '';
        if (id === '') return { ok: false, detail: PAGE_BREAK_DETAIL };
        if (!ids.includes(id)) ids.push(id);
    }
    return { ok: true, value: ids };
}

/**
 * How `--page-break` and the `page-break` key are read: the swimlanes that
 * start a new page or slide (specs/paged-export.md D6). pdf and pptx only: a
 * surface ignores the key for the other formats, and an explicit flag with one
 * is its error. A top-level key, like `split`, not inside the `pdf:` or `pptx:` block.
 */
export const PAGE_BREAK_SPEC: Readonly<OptionSpec<readonly string[] | null>> = Object.freeze({
    rcKey: 'page-break',
    parse: parsePageBreak,
});

/** How `--orientation` and `pdf: orientation` are read. */
export const ORIENTATION_PARSE = parseOrientation;
/** How `--pages` and `pdf: pages` are read: `1` (a number or a string) or `auto`. */
export const PAGES_PARSE = parsePages;
/** How `--margin` and a block's `margin` are read, per format: four sides in points, or a pptx name. */
export const MARGIN_PARSE: Readonly<Record<PageFormat, (raw: unknown) => OptionParse<PageMargin>>> =
    Object.freeze({ pdf: marginParser('pdf'), pptx: marginParser('pptx') });

/** The page options of one format. `orientation` and `pages` are PDF's only. */
export interface PageOptionSpecs {
    /** A PDF page size for `pdf`, a PowerPoint slide size for `pptx`. */
    pageSize: OptionSpec<PageSize>;
    orientation?: OptionSpec<PdfOrientation>;
    /** Four sides in points; for pptx also a named margin. */
    margin: OptionSpec<PageMargin>;
    /** PDF: one page (`1`), or `auto` to split; pptx always splits when it must. */
    pages?: OptionSpec<PdfPages>;
}

const PAGE_OPTION_SPECS: Readonly<Record<PageFormat, Readonly<PageOptionSpecs>>> = {
    pdf: Object.freeze({
        pageSize: { rcKey: 'pdf.page-size', parse: SURFACE_OPTION_SPECS.pageSize.parse },
        orientation: { rcKey: 'pdf.orientation', parse: parseOrientation },
        margin: { rcKey: 'pdf.margin', parse: MARGIN_PARSE.pdf },
        pages: { rcKey: 'pdf.pages', parse: parsePages },
    }),
    pptx: Object.freeze({
        pageSize: { rcKey: 'pptx.page-size', parse: parsePptxPageSizeOption },
        margin: { rcKey: 'pptx.margin', parse: MARGIN_PARSE.pptx },
    }),
};

const MIN_TEXT_SIZE_SPECS: Readonly<Record<PageFormat, Readonly<OptionSpec<number>>>> = {
    pdf: Object.freeze({ rcKey: 'pdf.min-text-size', parse: parseMinTextSizeOption }),
    pptx: Object.freeze({ rcKey: 'pptx.min-text-size', parse: parseMinTextSizeOption }),
};

/**
 * The page option specs of `format`, reading that format's config block. Pass
 * them to `resolveOptions` and `rcLayer` like any other table; the flag layer
 * supplies `--page-size`, `--orientation`, `--margin` and `--pages` under the
 * same keys.
 */
export function pageOptionSpecs(format: PageFormat): Readonly<PageOptionSpecs> {
    return PAGE_OPTION_SPECS[format];
}

/**
 * The text-size floor spec of `format`, reading that format's `min-text-size`
 * key (specs/paged-export-refinements.md Q2): the size in points the smallest
 * regular text may print at before the export splits. pptx uses it, and PDF
 * with `pages: auto`. Kept apart from {@link pageOptionSpecs} so a surface
 * adds it to its table when it takes the option (`--min-text-size`).
 */
export function minTextSizeSpec(format: PageFormat): Readonly<OptionSpec<number>> {
    return MIN_TEXT_SIZE_SPECS[format];
}

/** How the `locale` key is read: a BCP-47 tag as written (the CLI and `--serve` read it). */
export const LOCALE_SPEC: Readonly<OptionSpec<string>> = Object.freeze({
    rcKey: 'locale',
    parse: lenientString,
});

/** What `--background` and the `background` key take: the theme's page color, or none. */
export const BACKGROUNDS = ['theme', 'none'] as const;
export type Background = (typeof BACKGROUNDS)[number];

function parseBackground(raw: unknown): OptionParse<Background> {
    if (raw === '') return { ok: true, value: undefined };
    const lower = typeof raw === 'string' ? raw.toLowerCase() : undefined;
    const found = BACKGROUNDS.find((background) => background === lower);
    if (found) return { ok: true, value: found };
    return { ok: false, detail: 'must be a background', expected: BACKGROUNDS };
}

/**
 * How `--background` and the `background` key are read: `theme` (the default)
 * paints the canvas the theme's page color, `none` leaves it out so svg and
 * png come out transparent and a slide shows the deck's own. The formats that
 * take `none` are {@link BACKGROUND_FORMATS} in `background-rules.ts`; a
 * surface ignores the key for the others, and an explicit flag with one is
 * its error.
 */
export const BACKGROUND_SPEC: Readonly<OptionSpec<Background>> = Object.freeze({
    rcKey: 'background',
    parse: parseBackground,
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

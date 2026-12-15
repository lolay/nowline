// PDF page-size parsing, preset table, and orientation/margin resolution.
//
// Spec: specs/handoffs/m2c.md § 4 "PDF — vector PDF via PDFKit", and
// specs/paged-export.md D5 for the grammar shared with PowerPoint
//   - Default: US Letter (8.5 × 11 in) portrait.
//   - Presets: imperial (letter, legal, tabloid, ledger) + ISO 216 (a5–a1, b5–b3).
//   - Custom: WxHunit (mixed units rejected); units pt, in, mm, cm, px.
//   - "content": page = content dimensions, no scaling, no upper bound.
//   - A ratio (16:9, 1.43) or a PowerPoint name is a PowerPoint size, an error here.

import type {
    MarginSides,
    PageFormat,
    PdfLength,
    PdfOrientation,
    PdfPageSize,
    PdfPresetName,
} from './types.js';
import { LengthParseError, lengthToPoints, parseLength } from './units.js';

interface PresetDimensions {
    widthPt: number;
    heightPt: number;
}

function fromMm(widthMm: number, heightMm: number): PresetDimensions {
    const factor = 72 / 25.4;
    return {
        widthPt: roundToMicropoint(widthMm * factor),
        heightPt: roundToMicropoint(heightMm * factor),
    };
}

function roundToMicropoint(n: number): number {
    return Math.round(n * 1000) / 1000;
}

const PRESETS: Readonly<Record<PdfPresetName, PresetDimensions>> = {
    letter: { widthPt: 612, heightPt: 792 },
    legal: { widthPt: 612, heightPt: 1008 },
    tabloid: { widthPt: 792, heightPt: 1224 },
    ledger: { widthPt: 1224, heightPt: 792 },
    a1: fromMm(594, 841),
    a2: fromMm(420, 594),
    a3: fromMm(297, 420),
    a4: fromMm(210, 297),
    a5: fromMm(148, 210),
    b3: fromMm(353, 500),
    b4: fromMm(250, 353),
    b5: fromMm(176, 250),
};

const PRESET_NAMES = Object.keys(PRESETS) as readonly PdfPresetName[];

export class PageSizeParseError extends Error {
    /** The format whose grammar rejected the value, when the value is no form of it. */
    readonly format?: PageFormat;
    /** That format's accepted forms, in the order messages list them. */
    readonly forms?: readonly string[];

    constructor(message: string, expected?: { format: PageFormat; forms: readonly string[] }) {
        super(message);
        this.name = 'PageSizeParseError';
        if (expected) {
            this.format = expected.format;
            this.forms = expected.forms;
        }
    }
}

/** The PDF page-size forms, as an error lists them. */
export const PDF_PAGE_SIZE_FORMS: readonly string[] = [
    'letter (default)',
    'legal',
    'tabloid',
    'ledger',
    'a1-a5',
    'b3-b5',
    'content',
    'WxH with a unit (8.5x11in, 210x297mm)',
];

/** `a`, `a or b`, `a, b, or c`: how an error lists forms. */
export function listForms(forms: readonly string[]): string {
    if (forms.length <= 2) return forms.join(' or ');
    return `${forms.slice(0, -1).join(', ')}, or ${forms[forms.length - 1]}`;
}

/**
 * The error for a value that is no form of `format`'s grammar:
 * `invalid page size "16:9" for pdf. Expected letter (default), ...`.
 */
export function pageSizeFormError(
    input: string,
    format: PageFormat,
    forms: readonly string[],
): PageSizeParseError {
    return new PageSizeParseError(
        `invalid page size "${input.trim()}" for ${format}. Expected ${listForms(forms)}.`,
        { format, forms },
    );
}

export function isPdfPresetName(value: string): value is PdfPresetName {
    return (PRESET_NAMES as readonly string[]).includes(value.toLowerCase());
}

export function presetNames(): readonly PdfPresetName[] {
    return PRESET_NAMES;
}

export function presetDimensions(name: PdfPresetName): PresetDimensions {
    return PRESETS[name];
}

// Canonical form: `<W>x<H><unit>` — single trailing unit applies to both
// (e.g. `8.5x11in`).
// Explicit form: `<W><unit>x<H><unit>` — both dimensions tagged. Same unit
// required; mismatch is rejected as "mixed units".
const CUSTOM_RE = /^(\d+(?:\.\d+)?)([a-z]+)?x(\d+(?:\.\d+)?)([a-z]+)$/i;

/** `W:H`: a slide ratio (PowerPoint only). */
export const RATIO_RE = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/;
/** A bare decimal: a slide ratio `W:1` (PowerPoint only; never a page size). */
export const DECIMAL_RATIO_RE = /^(\d+(?:\.\d+)?)$/;

/**
 * Parse `<W>x<H><unit>`, or return undefined when `lower` (trimmed and
 * lowercased) isn't of that shape. Throws for mixed units or a bad length.
 * `input` is the value as given, for the message. Shared with the PowerPoint
 * parser, whose `WxH` is the same.
 */
export function parseCustomSize(
    input: string,
    lower: string,
): { kind: 'custom'; width: PdfLength; height: PdfLength } | undefined {
    const match = CUSTOM_RE.exec(lower);
    if (!match) return undefined;
    const [, wRaw, wUnitMaybe, hRaw, hUnit] = match;
    if (wUnitMaybe !== undefined && wUnitMaybe !== hUnit) {
        throw new PageSizeParseError(
            `invalid page size "${input}": mixed units (${wUnitMaybe} vs ${hUnit}); use the same unit for width and height`,
        );
    }
    try {
        return {
            kind: 'custom',
            width: parseLength(`${wRaw}${hUnit}`),
            height: parseLength(`${hRaw}${hUnit}`),
        };
    } catch (err) {
        if (err instanceof LengthParseError) {
            throw new PageSizeParseError(`invalid page size "${input}": ${err.message}`);
        }
        throw err;
    }
}

/**
 * Parse a PDF `--page-size` value: preset name, custom `WxHunit`, or
 * `content`. Case-insensitive. A PowerPoint form (a ratio such as `16:9`, or
 * a name such as `widescreen`) is an error that lists the PDF forms, like any
 * other value that is no PDF form. Every value this accepted before the
 * PowerPoint forms existed parses to the same size.
 */
export function parsePageSize(input: string): PdfPageSize {
    const lower = input.trim().toLowerCase();
    if (!lower) throw new PageSizeParseError('empty page size');
    if (lower === 'content') return { kind: 'content' };
    if (isPdfPresetName(lower)) {
        return { kind: 'preset', name: lower as PdfPresetName };
    }
    const custom = parseCustomSize(input, lower);
    if (!custom) throw pageSizeFormError(input, 'pdf', PDF_PAGE_SIZE_FORMS);
    return custom;
}

export interface ResolvedPage {
    widthPt: number;
    heightPt: number;
    orientation: 'portrait' | 'landscape';
    isContentSized: boolean;
}

/** A margin as four sides; a number is the same on every side. */
export function marginSides(margin: MarginSides | number): MarginSides {
    if (typeof margin === 'number') {
        return { top: margin, right: margin, bottom: margin, left: margin };
    }
    return margin;
}

/**
 * Resolve the final page rectangle (in points) from page size, orientation,
 * and content dimensions. `margin` is four sides in points, or one number for
 * every side.
 *
 * Rules per § 4 "Orientation" / "Scaling":
 *  - `--page-size content` → page = content + the margins; orientation derived from
 *    the resulting aspect; `orientation` argument is ignored.
 *  - Fixed page (preset or custom):
 *      `auto` → portrait if content taller-than-wide, landscape otherwise.
 *      `portrait` / `landscape` → swap the preset W/H if the preset is in the
 *      opposite orientation.
 */
export function resolvePage(args: {
    pageSize: PdfPageSize;
    orientation: PdfOrientation;
    contentWidthPt: number;
    contentHeightPt: number;
    margin: MarginSides | number;
}): ResolvedPage {
    const { pageSize, orientation, contentWidthPt, contentHeightPt } = args;
    const margin = marginSides(args.margin);

    if (pageSize.kind === 'content') {
        // `left + right` first: for equal sides it is exactly `2 × margin`,
        // so a one-value margin gives the same page, bit for bit, as before.
        const widthPt = contentWidthPt + (margin.left + margin.right);
        const heightPt = contentHeightPt + (margin.top + margin.bottom);
        return {
            widthPt,
            heightPt,
            orientation: widthPt >= heightPt ? 'landscape' : 'portrait',
            isContentSized: true,
        };
    }

    let widthPt: number;
    let heightPt: number;
    if (pageSize.kind === 'preset') {
        ({ widthPt, heightPt } = PRESETS[pageSize.name]);
    } else {
        widthPt = lengthToPoints(pageSize.width);
        heightPt = lengthToPoints(pageSize.height);
    }

    const resolvedOrientation: 'portrait' | 'landscape' =
        orientation === 'auto'
            ? contentWidthPt > contentHeightPt
                ? 'landscape'
                : 'portrait'
            : orientation;

    if (resolvedOrientation === 'landscape' && widthPt < heightPt) {
        [widthPt, heightPt] = [heightPt, widthPt];
    } else if (resolvedOrientation === 'portrait' && widthPt > heightPt) {
        [widthPt, heightPt] = [heightPt, widthPt];
    }

    return { widthPt, heightPt, orientation: resolvedOrientation, isContentSized: false };
}

/**
 * Validate a margin against the resolved page: when the left and right
 * margins together reach the page width, or the top and bottom reach its
 * height, the printable area collapses; throw with a pointer at `--margin`.
 * `margin` is four sides in points, or one number for every side.
 */
export function validateMargin(
    margin: MarginSides | number,
    page: { widthPt: number; heightPt: number },
): void {
    const sides = marginSides(margin);
    const values = [sides.top, sides.right, sides.bottom, sides.left];
    if (values.some((value) => !Number.isFinite(value) || value < 0)) {
        throw new PageSizeParseError('invalid margin: must be a non-negative number of points');
    }
    if (sides.left + sides.right >= page.widthPt || sides.top + sides.bottom >= page.heightPt) {
        const uniform = values.every((value) => value === sides.top);
        const described = uniform
            ? `margin ${sides.top}pt consumes`
            : `margins (top ${sides.top}, right ${sides.right}, bottom ${sides.bottom}, left ${sides.left} pt) consume`;
        throw new PageSizeParseError(
            `${described} the entire ${page.widthPt}x${page.heightPt}pt page`,
        );
    }
}

export interface ContentScale {
    /** Factor applied to content; 1 = native, < 1 = shrink to fit. */
    factor: number;
    /** Top-left of where the (scaled) content begins inside the page. */
    offsetX: number;
    offsetY: number;
}

/**
 * For fixed-page mode, fit (centered, never up-scaled) the content rectangle
 * inside the printable area (the page less its margins). For content-sized
 * pages, the factor is always 1 and the offset is the top and left margin.
 */
export function fitContent(args: {
    page: ResolvedPage;
    contentWidthPt: number;
    contentHeightPt: number;
    margin: MarginSides | number;
}): ContentScale {
    const { page, contentWidthPt, contentHeightPt } = args;
    const margin = marginSides(args.margin);
    if (page.isContentSized) {
        return { factor: 1, offsetX: margin.left, offsetY: margin.top };
    }
    // `left + right` is exactly `2 × margin` for equal sides: one-value
    // margins place the content where they always did, bit for bit.
    const printableW = page.widthPt - (margin.left + margin.right);
    const printableH = page.heightPt - (margin.top + margin.bottom);
    const scaleX = printableW / contentWidthPt;
    const scaleY = printableH / contentHeightPt;
    const factor = Math.min(scaleX, scaleY, 1);
    const scaledW = contentWidthPt * factor;
    const scaledH = contentHeightPt * factor;
    return {
        factor,
        offsetX: margin.left + (printableW - scaledW) / 2,
        offsetY: margin.top + (printableH - scaledH) / 2,
    };
}

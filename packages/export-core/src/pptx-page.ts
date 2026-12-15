// PowerPoint slide sizes, ratios and named-margin geometry.
//
// Spec: specs/paged-export.md D5. A slide has no orientation: its shape is the
// size as written. Names and ratios draw 7.5 in tall, PowerPoint's own slide
// height; `WxH` takes the PDF grammar's custom form; a PDF preset is an error,
// since `letter` would be a portrait slide nobody asked for. PowerPoint caps a
// slide at 1 to 56 in each way.

import {
    DECIMAL_RATIO_RE,
    isPdfPresetName,
    PageSizeParseError,
    pageSizeFormError,
    parseCustomSize,
    parsePageSize,
    RATIO_RE,
} from './pdf-page.js';
import type {
    MarginSides,
    PageFormat,
    PageSize,
    PdfPageSize,
    PptxMarginName,
    PptxPageSize,
    PptxPresetName,
    SlideLayouts,
} from './types.js';
import { lengthToPoints } from './units.js';

/** The height a named size or a ratio draws at: 7.5 in. */
export const SLIDE_HEIGHT_PT = 540;
/** PowerPoint's slide limits: 1 to 56 inches in each dimension. */
export const MIN_SLIDE_PT = 72;
export const MAX_SLIDE_PT = 4032;

// In points, so `widescreen` is exactly 12,192,000 × 6,858,000 EMU (13 1/3 in,
// not the rounded 13.333 in a `WxH` would spell).
const PPTX_PRESETS: Readonly<Record<PptxPresetName, { widthPt: number; heightPt: number }>> = {
    widescreen: { widthPt: 960, heightPt: 540 },
    standard: { widthPt: 720, heightPt: 540 },
    google: { widthPt: 720, heightPt: 405 },
};

const PPTX_PRESET_NAMES = Object.keys(PPTX_PRESETS) as readonly PptxPresetName[];

/** The PowerPoint slide-size forms, as an error lists them. */
export const PPTX_PAGE_SIZE_FORMS: readonly string[] = [
    'widescreen (16:9)',
    'standard (4:3)',
    '16:10',
    'google',
    'a ratio like 3:2',
    'WxH with a unit',
    'content',
];

export function isPptxPresetName(value: string): value is PptxPresetName {
    return (PPTX_PRESET_NAMES as readonly string[]).includes(value.toLowerCase());
}

export function pptxPresetNames(): readonly PptxPresetName[] {
    return PPTX_PRESET_NAMES;
}

/**
 * Parse a PowerPoint `--page-size` value, in D5's order so a new form can't
 * shadow an old one: `content`; a name (`widescreen`, `standard`, `google`);
 * `W:H`; a decimal ratio (`1.43`, meaning 1.43:1); then `WxH` with a unit.
 * Case-insensitive. A PDF preset, or anything else, is an error that lists
 * the PowerPoint forms; a fixed size outside 1 to 56 in each way is an error
 * naming the limit.
 */
export function parsePptxPageSize(input: string): PptxPageSize {
    const lower = input.trim().toLowerCase();
    if (!lower) throw new PageSizeParseError('empty page size');
    if (lower === 'content') return { kind: 'content' };
    let size: Exclude<PptxPageSize, { kind: 'content' }>;
    if (isPptxPresetName(lower)) {
        size = { kind: 'preset', name: lower as PptxPresetName };
    } else if (isPdfPresetName(lower)) {
        throw pageSizeFormError(input, 'pptx', PPTX_PAGE_SIZE_FORMS);
    } else {
        const ratio = RATIO_RE.exec(lower);
        const decimal = DECIMAL_RATIO_RE.exec(lower);
        if (ratio) {
            size = { kind: 'ratio', width: Number(ratio[1]), height: Number(ratio[2]) };
        } else if (decimal) {
            size = { kind: 'ratio', width: Number(decimal[1]), height: 1 };
        } else {
            const custom = parseCustomSize(input, lower);
            if (!custom) throw pageSizeFormError(input, 'pptx', PPTX_PAGE_SIZE_FORMS);
            size = custom;
        }
        if (size.kind === 'ratio' && !(size.width > 0 && size.height > 0)) {
            throw new PageSizeParseError(
                `invalid page size "${input.trim()}" for pptx: both sides of a ratio must be positive`,
            );
        }
    }
    const { widthPt, heightPt } = pptxSlideSize(size);
    if (!withinSlideLimits(widthPt, heightPt)) {
        throw new PageSizeParseError(
            `invalid page size "${input.trim()}" for pptx: the slide would be ${inches(widthPt)}x${inches(heightPt)}in; ${SLIDE_LIMIT_RULE}`,
        );
    }
    return size;
}

const SLIDE_LIMIT_RULE = 'each side must be 1 to 56 in';

function inches(points: number): string {
    return String(Math.round((points / 72) * 1000) / 1000);
}

/** True when a slide of this size is within PowerPoint's 1 to 56 in each way. */
export function withinSlideLimits(widthPt: number, heightPt: number): boolean {
    return (
        widthPt >= MIN_SLIDE_PT &&
        heightPt >= MIN_SLIDE_PT &&
        widthPt <= MAX_SLIDE_PT &&
        heightPt <= MAX_SLIDE_PT
    );
}

/** The error for a slide outside PowerPoint's limits, as the exporter reports it. */
export function slideLimitError(widthPt: number, heightPt: number): PageSizeParseError {
    return new PageSizeParseError(
        `slide ${widthPt}x${heightPt}pt is outside PowerPoint's limits: ${SLIDE_LIMIT_RULE}`,
    );
}

/** A fixed slide size in points, as written (a slide has no orientation). */
export function pptxSlideSize(size: Exclude<PptxPageSize, { kind: 'content' }>): {
    widthPt: number;
    heightPt: number;
} {
    switch (size.kind) {
        case 'preset':
            return PPTX_PRESETS[size.name];
        case 'ratio':
            // `540 × W / H` in that order: 16:9 is exactly 960, 4:3 exactly 720.
            return {
                widthPt: (SLIDE_HEIGHT_PT * size.width) / size.height,
                heightPt: SLIDE_HEIGHT_PT,
            };
        case 'custom':
            return { widthPt: lengthToPoints(size.width), heightPt: lengthToPoints(size.height) };
    }
}

/** Whose default layouts a named margin follows on this slide: Google's for `google`. */
export function slideLayoutsFor(size: PptxPageSize): SlideLayouts {
    return size.kind === 'preset' && size.name === 'google' ? 'google' : 'office';
}

/**
 * Parse a `--page-size` value in `format`'s grammar. For PDF a PowerPoint
 * form is an error listing the PDF forms; for pptx a PDF preset is one
 * listing the PowerPoint forms.
 */
export function parsePageSizeFor(format: 'pdf', input: string): PdfPageSize;
export function parsePageSizeFor(format: 'pptx', input: string): PptxPageSize;
export function parsePageSizeFor(format: PageFormat, input: string): PageSize;
export function parsePageSizeFor(format: PageFormat, input: string): PageSize {
    return format === 'pptx' ? parsePptxPageSize(input) : parsePageSize(input);
}

/**
 * A parsed page size as a PDF size; a PowerPoint name or ratio throws the
 * error listing the PDF forms. For an exporter handed an already-parsed value.
 */
export function toPdfPageSize(size: PageSize): PdfPageSize {
    if (size.kind === 'ratio' || (size.kind === 'preset' && isPptxPresetName(size.name))) {
        const spelled = size.kind === 'ratio' ? `${size.width}:${size.height}` : size.name;
        throw parsePageSizeError(spelled, 'pdf');
    }
    return size as PdfPageSize;
}

/**
 * A parsed page size as a PowerPoint size; a PDF preset throws the error
 * listing the PowerPoint forms.
 */
export function toPptxPageSize(size: PageSize): PptxPageSize {
    if (size.kind === 'preset' && isPdfPresetName(size.name)) {
        throw parsePageSizeError(size.name, 'pptx');
    }
    return size as PptxPageSize;
}

function parsePageSizeError(spelled: string, format: PageFormat): PageSizeParseError {
    try {
        parsePageSizeFor(format, spelled);
    } catch (err) {
        if (err instanceof PageSizeParseError) return err;
        throw err;
    }
    // Unreachable: the caller only passes a value the format rejects.
    return new PageSizeParseError(`invalid page size "${spelled}" for ${format}`);
}

// ---- Named margins ------------------------------------------------------------

/**
 * The body areas of the default layouts, in EMU, read from the decks recorded
 * in D5: PowerPoint for Mac 16.0's Office Theme at 16:9 (its 4:3 layouts are
 * the same fractions), and Google Slides' Simple Light. `side` is the left and
 * the right margin.
 */
const LAYOUT_EMU: Readonly<
    Record<
        SlideLayouts,
        {
            slide: { width: number; height: number };
            margins: Readonly<
                Record<
                    Exclude<PptxMarginName, 'blank'>,
                    { top: number; side: number; bottom: number }
                >
            >;
        }
    >
> = {
    office: {
        slide: { width: 12_192_000, height: 6_858_000 },
        margins: {
            // The "Title and Content" body placeholder.
            'title-and-content': { top: 1_825_625, side: 838_200, bottom: 681_037 },
            // Below "Title Only"'s title, down to the footer placeholders' top.
            'title-only': { top: 1_690_688, side: 838_200, bottom: 501_650 },
        },
    },
    google: {
        slide: { width: 9_144_000, height: 5_143_500 },
        margins: {
            // The "Title and body" body placeholder.
            'title-and-content': { top: 1_152_475, side: 311_700, bottom: 574_625 },
            // Below "Title only"'s title, down to the slide-number placeholder's top.
            'title-only': { top: 1_017_725, side: 311_700, bottom: 480_283 },
        },
    },
};

/**
 * A named margin's sides as fractions of the slide: `top` and `bottom` of
 * its height, `left` and `right` of its width.
 */
export function namedMarginFractions(
    name: Exclude<PptxMarginName, 'blank'>,
    layouts: SlideLayouts,
): MarginSides {
    const { slide, margins } = LAYOUT_EMU[layouts];
    const emu = margins[name];
    const side = emu.side / slide.width;
    return {
        top: emu.top / slide.height,
        right: side,
        bottom: emu.bottom / slide.height,
        left: side,
    };
}

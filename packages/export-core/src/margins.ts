// The margin grammar shared by PDF and PowerPoint (specs/paged-export.md D5).
//
// 1 to 4 lengths in CSS order: one is every side; two are top and bottom,
// then the sides; three are top, the sides, bottom; four are top, right,
// bottom, left. Separated by commas (spaces after a comma are allowed) or by
// spaces, which a shell needs quoted. Units may differ per side; a bare
// number is points; zero is allowed. PowerPoint also takes a named margin
// (`blank`, `title-and-content`, `title-only`), resolved against the slide;
// a named margin with PDF is an error.

import { namedMarginFractions } from './pptx-page.js';
import type { MarginSides, PageFormat, PageMargin, PptxMarginName, SlideLayouts } from './types.js';
import { LengthParseError, lengthToPoints, parseLength } from './units.js';

/** The named PowerPoint margins, in the order messages list them. */
export const PPTX_MARGIN_NAMES: readonly PptxMarginName[] = [
    'blank',
    'title-and-content',
    'title-only',
];

/** `blank`: 0.5 in on every side, at every slide size. */
export const BLANK_MARGIN_PT = 36;

export class MarginParseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'MarginParseError';
    }
}

export function isPptxMarginName(value: string): value is PptxMarginName {
    return (PPTX_MARGIN_NAMES as readonly string[]).includes(value);
}

/** The same margin on every side. */
export function uniformMargin(points: number): MarginSides {
    return { top: points, right: points, bottom: points, left: points };
}

const LENGTH_FORMS = 'a number with a unit (pt, in, mm, cm, px) or a bare number of points';

/**
 * Parse a `--margin` value for `format`: 1 to 4 lengths, or for pptx a named
 * margin. A number (a config or MCP value) is points on every side. Names
 * are case-insensitive, like units. Throws `MarginParseError`, whose message
 * is the detail after the value (`invalid length "abc": ...`).
 */
export function parseMargin(input: string | number, format: PageFormat): PageMargin {
    if (typeof input === 'number') {
        if (!Number.isFinite(input) || input < 0) {
            throw new MarginParseError('must be a non-negative number of points');
        }
        return uniformMargin(input);
    }
    const trimmed = input.trim();
    if (!trimmed) throw new MarginParseError('empty margin');
    const lower = trimmed.toLowerCase();
    if (isPptxMarginName(lower)) {
        if (format === 'pptx') return lower;
        throw new MarginParseError(
            `${lower} is a PowerPoint margin; pdf takes 1 to 4 lengths (0.5in, or 1in,0.5in)`,
        );
    }
    const parts = trimmed.includes(',') ? trimmed.split(/\s*,\s*/) : trimmed.split(/\s+/);
    if (parts.length > 4) {
        throw new MarginParseError(`expected 1 to 4 lengths, got ${parts.length}`);
    }
    const points = parts.map((part) => lengthPoints(part, format));
    const [top, right = top, bottom = top, left = right] = points;
    return { top, right, bottom, left };
}

function lengthPoints(part: string, format: PageFormat): number {
    if (!part) {
        throw new MarginParseError('empty length between commas; expected 1 to 4 lengths');
    }
    try {
        return lengthToPoints(parseLength(part, { allowZero: true, allowBareNumber: true }));
    } catch (err) {
        if (!(err instanceof LengthParseError)) throw err;
        const names =
            format === 'pptx' ? `; PowerPoint also takes ${PPTX_MARGIN_NAMES.join(', ')}` : '';
        if (err.message.endsWith('expected <number><unit>')) {
            throw new MarginParseError(
                `invalid length "${part}": expected ${LENGTH_FORMS}${names}`,
            );
        }
        throw new MarginParseError(`${err.message}${names}`);
    }
}

/**
 * A parsed margin as four sides in points on a `widthPt` × `heightPt` page.
 * Sides pass through; `blank` is 0.5 in on every side; the other names are
 * the default layouts' body area as fractions of the slide, PowerPoint's
 * Office Theme or, for `layouts: 'google'`, Google Slides'.
 */
export function resolveMargin(
    margin: PageMargin,
    page: { widthPt: number; heightPt: number },
    layouts: SlideLayouts = 'office',
): MarginSides {
    if (typeof margin !== 'string') return margin;
    if (margin === 'blank') return uniformMargin(BLANK_MARGIN_PT);
    const fractions = namedMarginFractions(margin, layouts);
    return {
        top: fractions.top * page.heightPt,
        right: fractions.right * page.widthPt,
        bottom: fractions.bottom * page.heightPt,
        left: fractions.left * page.widthPt,
    };
}

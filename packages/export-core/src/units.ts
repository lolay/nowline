// Length conversions and parsing for page sizes and margins.
//
// PDF native unit is the "PostScript point": 1 pt = 1/72 in. Every length
// resolves to points before the page is laid out — see specs/handoffs/m2c.md
// § 4 "Unit conversion". `px` is the CSS pixel, 96 per inch, so 0.75 pt
// (specs/paged-export.md D5).

import type { PdfLength, PdfLengthUnit } from './types.js';

const POINTS_PER_UNIT: Readonly<Record<PdfLengthUnit, number>> = {
    pt: 1,
    in: 72,
    mm: 72 / 25.4, // ≈ 2.83464567
    cm: 72 / 2.54, // ≈ 28.3464567
    px: 0.75, // 72 / 96
};

/** Convert a tagged length to PDF points. */
export function lengthToPoints(length: PdfLength): number {
    return length.value * POINTS_PER_UNIT[length.unit];
}

/** Convert a raw point count back to a tagged length in the requested unit. */
export function pointsToLength(points: number, unit: PdfLengthUnit): PdfLength {
    return { value: points / POINTS_PER_UNIT[unit], unit };
}

export class LengthParseError extends Error {
    constructor(input: string, reason: string) {
        super(`invalid length "${input}": ${reason}`);
        this.name = 'LengthParseError';
    }
}

const LENGTH_RE = /^(-?\d+(?:\.\d+)?)([a-z]+)$/i;
const BARE_RE = /^-?\d+(?:\.\d+)?$/;
/** The length units, in the order messages list them. */
export const LENGTH_UNITS: readonly PdfLengthUnit[] = ['pt', 'in', 'mm', 'cm', 'px'];

export interface ParseLengthOptions {
    /**
     * Accept zero (`0`, `0in`). Margins may be zero; page dimensions may not.
     * Default false.
     */
    allowZero?: boolean;
    /** Read a bare number (`36`) as points, as margins do. Default false. */
    allowBareNumber?: boolean;
}

/**
 * Parse a unit-tagged length like `36pt`, `0.5in`, `10mm`, `1cm`, `48px`.
 * With `allowBareNumber`, `36` is 36 pt; with `allowZero`, zero is accepted.
 *
 * Throws `LengthParseError` on missing unit, unknown unit, non-numeric,
 * negative, or (unless allowed) zero values.
 */
export function parseLength(input: string, options: ParseLengthOptions = {}): PdfLength {
    const trimmed = input.trim();
    if (!trimmed) throw new LengthParseError(input, 'empty');
    let value: number;
    let unit: string;
    const match = LENGTH_RE.exec(trimmed);
    if (match) {
        value = Number(match[1]);
        unit = match[2].toLowerCase();
    } else if (BARE_RE.test(trimmed)) {
        if (!options.allowBareNumber) {
            throw new LengthParseError(input, 'missing unit (expected pt, in, mm, cm, or px)');
        }
        value = Number(trimmed);
        unit = 'pt';
    } else {
        throw new LengthParseError(input, 'expected <number><unit>');
    }
    if (!(LENGTH_UNITS as readonly string[]).includes(unit)) {
        throw new LengthParseError(
            input,
            `unknown unit "${unit}"; expected one of ${LENGTH_UNITS.join(', ')}`,
        );
    }
    if (!Number.isFinite(value)) throw new LengthParseError(input, 'non-numeric value');
    if (options.allowZero) {
        if (value < 0) throw new LengthParseError(input, 'must not be negative');
    } else if (value <= 0) {
        throw new LengthParseError(input, 'must be positive');
    }
    return { value, unit: unit as PdfLengthUnit };
}

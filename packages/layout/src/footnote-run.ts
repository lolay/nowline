// Footnote numbers as one run of text: the format every host draws them in
// (item bars, swimlane frame tabs, wave strip cells, group and parallel
// headers, anchor and milestone labels), so they read the same everywhere
// (specs/rendering.md § Footnotes, "Footnote indicators").
//
//   "4,12"     every number, ascending and comma-joined, no space
//   "1,2,+"    past FOOTNOTE_RUN_MAX_NUMBERS: the first two, then "+";
//              the footnote panel lists them all, and the validator
//              warns (NL.W0706)
//
// The text depends only on the numbers, never on the room a host has, so
// the same entity reads the same at any scale. Layout measures a run with
// `footnoteRunWidth` to place and reserve it, and the renderer paints the
// `text` layout chose, so the painted run and the space kept for it can't
// disagree.

import { FOOTNOTE_NUMBERS_SHOWN_MAX } from '@nowline/core';
import { estimateTextWidth } from './text-measure.js';

/** Separator between numbers in a run. */
export const FOOTNOTE_RUN_SEPARATOR = ',';

/**
 * Most numbers a run shows in full; past this it truncates. Core's
 * constant, which NL.W0706 also reads.
 */
export const FOOTNOTE_RUN_MAX_NUMBERS = FOOTNOTE_NUMBERS_SHOWN_MAX;

/** How many numbers a truncated run keeps before the marker. */
export const FOOTNOTE_RUN_TRUNCATED_NUMBERS = 2;

/** Ends a truncated run: `"1,2,+"`. */
export const FOOTNOTE_RUN_MORE_MARKER = '+';

/** A run of footnote numbers as painted. */
export interface FootnoteRun {
    /** The painted text: `"4,12"`, or `"1,2,+"` when truncated. */
    text: string;
    /** Estimated width (px) at the host's font size. */
    width: number;
    /** True when `text` drops numbers (more than `FOOTNOTE_RUN_MAX_NUMBERS`). */
    truncated: boolean;
}

/** True when a run of `count` numbers drops some of them. */
export function isFootnoteRunTruncated(count: number): boolean {
    return count > FOOTNOTE_RUN_MAX_NUMBERS;
}

/**
 * The painted text, in integer order whatever order the caller passed:
 * `"2,4"`, never `"4,2"`; `"1,2,+"` for four or more numbers.
 */
export function footnoteRunText(numbers: readonly number[]): string {
    const sorted = [...numbers].sort((a, b) => a - b);
    if (!isFootnoteRunTruncated(sorted.length)) return sorted.join(FOOTNOTE_RUN_SEPARATOR);
    return [...sorted.slice(0, FOOTNOTE_RUN_TRUNCATED_NUMBERS), FOOTNOTE_RUN_MORE_MARKER].join(
        FOOTNOTE_RUN_SEPARATOR,
    );
}

/** Estimated width (px) of a run's text at `fontSize`. */
export function footnoteRunWidth(text: string, fontSize: number): number {
    return estimateTextWidth(text, fontSize);
}

/** The run for `numbers` at `fontSize`; undefined without numbers. */
export function footnoteRun(numbers: readonly number[], fontSize: number): FootnoteRun | undefined {
    if (numbers.length === 0) return undefined;
    const text = footnoteRunText(numbers);
    return {
        text,
        width: footnoteRunWidth(text, fontSize),
        truncated: isFootnoteRunTruncated(numbers.length),
    };
}

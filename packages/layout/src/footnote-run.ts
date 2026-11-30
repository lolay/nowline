// Footnote numbers as one run of text: the format every host draws them in
// (item bars, swimlane frame tabs, wave strip cells, group and parallel
// headers, anchor and milestone labels), so they read the same everywhere
// (specs/rendering.md § Footnotes, "Footnote indicators").
//
//   full       "4,12"  every number, comma-joined, no space
//   collapsed  "1 +10" the first number, then how many more; the footnote
//                      panel lists them all
//
// Layout measures a run with `footnoteRunWidth` to place and reserve it,
// and the renderer paints the `text` layout chose, so the painted run and
// the space kept for it can't disagree.

import { estimateTextWidth } from './text-measure.js';

/** Separator between numbers in a full run. */
export const FOOTNOTE_RUN_SEPARATOR = ',';

/**
 * Most numbers a run that moves out of an item bar keeps in full; past
 * this it collapses. Beside the caption there is room, but a long list
 * trailing a short title outweighs it.
 */
export const FOOTNOTE_RUN_SPILL_MAX_NUMBERS = 3;

/** A run of footnote numbers as painted. */
export interface FootnoteRun {
    /** The painted text: `"4,12"`, or `"1 +10"` when collapsed. */
    text: string;
    /** Estimated width (px) at the host's font size. */
    width: number;
    /** True when `text` is the collapsed form. */
    collapsed: boolean;
}

/** The numbers in integer order, whatever order the caller passed. */
function ascending(numbers: readonly number[]): number[] {
    return [...numbers].sort((a, b) => a - b);
}

/** Every number, ascending and comma-joined: `"4,12"`, never `"12,4"`. */
export function footnoteRunText(numbers: readonly number[]): string {
    return ascending(numbers).join(FOOTNOTE_RUN_SEPARATOR);
}

/** The lowest number, then how many more: `"1 +10"`. One number is itself. */
export function collapsedFootnoteRunText(numbers: readonly number[]): string {
    if (numbers.length <= 1) return footnoteRunText(numbers);
    return `${ascending(numbers)[0]} +${numbers.length - 1}`;
}

/** Estimated width (px) of a run's text at `fontSize`. */
export function footnoteRunWidth(text: string, fontSize: number): number {
    return estimateTextWidth(text, fontSize);
}

function run(text: string, fontSize: number, collapsed: boolean): FootnoteRun {
    return { text, width: footnoteRunWidth(text, fontSize), collapsed };
}

/** The full run; undefined without numbers. */
export function fullFootnoteRun(
    numbers: readonly number[],
    fontSize: number,
): FootnoteRun | undefined {
    if (numbers.length === 0) return undefined;
    return run(footnoteRunText(numbers), fontSize, false);
}

/** The collapsed run (the full one for a single number); undefined without numbers. */
export function collapsedFootnoteRun(
    numbers: readonly number[],
    fontSize: number,
): FootnoteRun | undefined {
    if (numbers.length === 0) return undefined;
    return run(collapsedFootnoteRunText(numbers), fontSize, numbers.length > 1);
}

/**
 * The run for a slot `maxWidth` px wide: the full run when it fits, else
 * the collapsed one when that fits, else undefined (the host decides where
 * it goes instead). Undefined without numbers.
 */
export function fitFootnoteRun(
    numbers: readonly number[],
    fontSize: number,
    maxWidth: number,
): FootnoteRun | undefined {
    const full = fullFootnoteRun(numbers, fontSize);
    if (!full) return undefined;
    if (full.width <= maxWidth) return full;
    const collapsed = collapsedFootnoteRun(numbers, fontSize);
    if (collapsed?.collapsed && collapsed.width <= maxWidth) return collapsed;
    return undefined;
}

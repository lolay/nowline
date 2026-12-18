// The rules every surface applies to the window options: which formats take
// `from`, `until`, `split` and `page-break`, the order the dates must keep, and
// that a split or a page break needs a fixed page. Each surface used to carry
// its own copy (the export kernel, the CLI, the MCP server, the VS Code
// extension); they call this module instead, so a new rule or a new wording is
// written once.
//
// A check returns a violation as data. {@link describeWindowViolation} words
// it, naming each value by where it came from (`--until`, `config until`, a
// setting, an Action input), which the caller passes as {@link WindowSources}.
//
// This file is browser-safe: it imports nothing from `node:`, and the export
// kernel reaches it through the `@nowline/config/window-rules` subpath so its
// own entry stays browser-safe too.

import {
    CutoffBeforeStartError,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
} from '@nowline/layout';
import { PAGE_FORMATS, type PageFormat } from './export-options.js';
import { type OptionSource, sourceName } from './surface-options.js';

// ---- Formats ----------------------------------------------------------------

/**
 * The formats that draw the chart, so the ones `from` and `until` apply to
 * (specs/render-cutoff.md D5, specs/render-from.md D7). The others carry the
 * schedule or the source, not a view, and refuse them.
 */
export type WindowFormat = 'svg' | 'png' | 'pdf' | 'pptx' | 'html';
export const WINDOW_FORMATS: readonly WindowFormat[] = ['svg', 'png', 'pdf', 'pptx', 'html'];

/** The formats `split` applies to: the ones that hold pages (specs/render-from.md D12). */
export const SPLIT_FORMATS: readonly PageFormat[] = PAGE_FORMATS;

/** The formats `page-break` applies to: the ones that hold pages, as {@link SPLIT_FORMATS}. */
export const PAGE_BREAK_FORMATS: readonly PageFormat[] = PAGE_FORMATS;

export type WindowOption = 'from' | 'until' | 'split' | 'pageBreak';

export function isWindowFormat(format: string): format is WindowFormat {
    return (WINDOW_FORMATS as readonly string[]).includes(format);
}

export function isSplitFormat(format: string): format is PageFormat {
    return (SPLIT_FORMATS as readonly string[]).includes(format);
}

/** Whether `format` takes `option`: `from` and `until` the drawn formats, `split` and `pageBreak` the paged ones. */
export function takesWindowOption(option: WindowOption, format: string): boolean {
    return option === 'split' || option === 'pageBreak'
        ? isSplitFormat(format)
        : isWindowFormat(format);
}

// ---- Sources ----------------------------------------------------------------

/** Where each value came from, as data. A missing entry is named as its flag. */
export interface WindowSources {
    from?: OptionSource;
    until?: OptionSource;
    split?: OptionSource;
    pageBreak?: OptionSource;
    pageSize?: OptionSource;
    /** PDF's page count, which `page-break` needs to be `auto`. */
    pages?: OptionSource;
}

/** The flag each window value is passed as, for a sentence with no source to name. */
export const FLAG_SOURCES: Readonly<Required<WindowSources>> = Object.freeze({
    from: { kind: 'flag', name: '--from' },
    until: { kind: 'flag', name: '--until' },
    split: { kind: 'flag', name: '--split' },
    pageBreak: { kind: 'flag', name: '--page-break' },
    pageSize: { kind: 'flag', name: '--page-size' },
    pages: { kind: 'flag', name: '--pages' },
});

// ---- Violations -------------------------------------------------------------

export type SplitViolation =
    | { rule: 'split-order'; date: Date; previous: Date }
    | { rule: 'from-not-before-split'; from: Date; first: Date }
    | { rule: 'until-before-split'; until: Date; last: Date }
    | { rule: 'split-after-end'; date: Date; end: Date }
    | { rule: 'split-not-after-start'; date: Date; start: Date };

export type WindowDatesViolation =
    | { rule: 'from-after-until'; from: Date; until: Date }
    | SplitViolation;

/**
 * A `page-break` that names no swimlane of the roadmap: the ids it names that
 * are not, and every id it could have named (the top-level lanes, then the
 * lanes inside an isolated include region), in roadmap order.
 */
export type PageBreakViolation = {
    rule: 'page-break-unknown';
    unknown: readonly string[];
    valid: readonly string[];
};

export type WindowViolation =
    | WindowDatesViolation
    | PageBreakViolation
    | { rule: 'format'; option: WindowOption; format: string }
    | { rule: 'until-before-start'; until: Date; start: Date }
    | { rule: 'from-after-end'; from: Date; end: Date }
    | { rule: 'split-needs-fixed-page' }
    | { rule: 'page-break-needs-fixed-page' }
    | { rule: 'page-break-needs-auto-pages' };

export interface WindowDates {
    from?: Date;
    until?: Date;
    split?: readonly Date[];
}

const DAY_MS = 86_400_000;

function utcDayMs(date: Date): number {
    return Math.floor(date.getTime() / DAY_MS);
}

function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/** `format` is a violation when it does not take `option`. */
export function checkWindowFormat(
    option: WindowOption,
    format: string,
): WindowViolation | undefined {
    return takesWindowOption(option, format) ? undefined : { rule: 'format', option, format };
}

/**
 * The first violation among the dates, compared by UTC day, in this order:
 * `from` after `until`, split dates out of order, `from` not before the first
 * split date, `until` before the last. Equal days are fine for `from` and
 * `until` and for `until` and the last split date; a repeated split date is not.
 */
export function checkWindowDates(dates: WindowDates): WindowDatesViolation | undefined {
    const { from, until, split } = dates;
    if (from && until && utcDayMs(from) > utcDayMs(until)) {
        return { rule: 'from-after-until', from, until };
    }
    if (!split?.length) return undefined;
    for (let i = 1; i < split.length; i++) {
        if (utcDayMs(split[i]) <= utcDayMs(split[i - 1])) {
            return { rule: 'split-order', date: split[i], previous: split[i - 1] };
        }
    }
    if (from && utcDayMs(from) >= utcDayMs(split[0])) {
        return { rule: 'from-not-before-split', from, first: split[0] };
    }
    const last = split[split.length - 1];
    if (until && utcDayMs(until) < utcDayMs(last)) {
        return { rule: 'until-before-split', until, last };
    }
    return undefined;
}

/** One content-sized page cannot hold several pieces. */
export function checkSplitPage(
    split: readonly Date[] | undefined,
    contentSized: boolean,
): WindowViolation | undefined {
    return split?.length && contentSized ? { rule: 'split-needs-fixed-page' } : undefined;
}

/** One content-sized page cannot start a new page at a lane. */
export function checkPageBreakPage(
    pageBreak: readonly string[] | undefined,
    contentSized: boolean,
): WindowViolation | undefined {
    return pageBreak?.length && contentSized ? { rule: 'page-break-needs-fixed-page' } : undefined;
}

/**
 * A PDF starts new pages only with `pages: auto`. One page (`pages: 1`, from
 * any layer) cannot, so it is a violation. With no page count set, the PDF is
 * one page too: that is a violation when `explicit` (the surface's own layer
 * set the ids, such as a flag or an argument), and a stored preference left
 * unused when only the config file set them.
 */
export function checkPageBreakPages(
    pageBreak: readonly string[] | undefined,
    pages: 'auto' | 1 | undefined,
    explicit: boolean,
): WindowViolation | undefined {
    if (!pageBreak?.length || pages === 'auto') return undefined;
    return pages === 1 || explicit ? { rule: 'page-break-needs-auto-pages' } : undefined;
}

/**
 * The ids in `pageBreak` that name no swimlane in `validIds` (the roadmap's
 * top-level lanes, then the lanes inside an isolated include region, in
 * roadmap order); undefined when each does. The first lane on the roadmap is a
 * valid id: it starts the first page already, so breaking at it changes nothing.
 */
export function checkPageBreakIds(
    pageBreak: readonly string[] | undefined,
    validIds: readonly string[],
): PageBreakViolation | undefined {
    const valid = new Set(validIds);
    const unknown = [...new Set(pageBreak ?? [])].filter((id) => !valid.has(id));
    return unknown.length > 0
        ? { rule: 'page-break-unknown', unknown, valid: [...validIds] }
        : undefined;
}

// ---- Wording ----------------------------------------------------------------

/** `svg, png, pdf, pptx and html`: a list of formats as prose. */
export function formatList(formats: readonly string[]): string {
    return formats.length < 2
        ? formats.join('')
        : `${formats.slice(0, -1).join(', ')} and ${formats[formats.length - 1]}`;
}

/**
 * A violation as a sentence without a lead (each surface adds its own), each
 * value named by `sourceName(sources.x ?? FLAG_SOURCES.x)`.
 */
export function describeWindowViolation(v: WindowViolation, sources: WindowSources = {}): string {
    const name = (key: keyof WindowSources): string =>
        sourceName(sources[key] ?? FLAG_SOURCES[key]);
    switch (v.rule) {
        case 'format': {
            const formats =
                v.option === 'split'
                    ? SPLIT_FORMATS
                    : v.option === 'pageBreak'
                      ? PAGE_BREAK_FORMATS
                      : WINDOW_FORMATS;
            return `${name(v.option)} applies to ${formatList(formats)}, not ${v.format}.`;
        }
        case 'from-after-until':
            return `${name('from')} ${isoDay(v.from)} is after ${name('until')} ${isoDay(v.until)}`;
        case 'until-before-start':
            return `${name('until')} ${isoDay(v.until)} is before the roadmap's start, ${isoDay(v.start)}`;
        case 'from-after-end':
            return `${name('from')} ${isoDay(v.from)} is after the roadmap's end, ${isoDay(v.end)}`;
        case 'split-order':
            return `${name('split')} dates must be ascending with no repeats; ${isoDay(v.date)} follows ${isoDay(v.previous)}`;
        case 'from-not-before-split':
            return `${name('from')} ${isoDay(v.from)} must be before the first ${name('split')} date, ${isoDay(v.first)}`;
        case 'until-before-split':
            return `${name('until')} ${isoDay(v.until)} must be on or after the last ${name('split')} date, ${isoDay(v.last)}`;
        case 'split-after-end':
            return `${name('split')} ${isoDay(v.date)} is after the roadmap's end, ${isoDay(v.end)}`;
        case 'split-not-after-start':
            return `${name('split')} ${isoDay(v.date)} is on or before the roadmap's start, ${isoDay(v.start)}`;
        case 'split-needs-fixed-page':
            return `${name('split')} needs a fixed page size, not ${name('pageSize')} content.`;
        case 'page-break-needs-fixed-page':
            return `${name('pageBreak')} needs a fixed page size, not ${name('pageSize')} content.`;
        case 'page-break-needs-auto-pages':
            return `${name('pageBreak')} needs ${name('pages')} auto for pdf.`;
        case 'page-break-unknown': {
            const quoted = v.unknown.map((id) => `"${id}"`).join(', ');
            const valid = v.valid.length > 0 ? v.valid.join(', ') : 'none: no swimlane has an id';
            return `${name('pageBreak')} names ${v.unknown.length === 1 ? 'a swimlane' : 'swimlanes'} the roadmap does not have: ${quoted}; the swimlane ids are: ${valid}`;
        }
    }
}

/**
 * A `split` that cannot make its pieces (specs/render-from.md D12): dates out
 * of order, a `from` or `until` that leaves a piece empty, a date outside the
 * axis. `sentence` is the message without a lead, in the flags' words
 * (`--split dates must be ascending with no repeats; 2027-05-01 follows
 * 2027-09-01`); a surface that knows where each value came from words
 * `violation` itself with {@link describeWindowViolation}.
 */
export class SplitError extends Error {
    readonly sentence: string;
    constructor(readonly violation: SplitViolation) {
        const sentence = describeWindowViolation(violation);
        super(`@nowline/export: ${sentence}`);
        this.name = 'SplitError';
        this.sentence = sentence;
    }
}

/**
 * A `page-break` that names a swimlane the roadmap does not have. `sentence`
 * is the message without a lead, in the flags' words; a surface that knows
 * where each value came from words `violation` itself with
 * {@link describeWindowViolation}.
 */
export class PageBreakError extends Error {
    readonly sentence: string;
    constructor(readonly violation: PageBreakViolation) {
        const sentence = describeWindowViolation(violation);
        super(`@nowline/export: ${sentence}`);
        this.name = 'PageBreakError';
        this.sentence = sentence;
    }
}

/** The violation carried by the three layout errors, by {@link SplitError} or by {@link PageBreakError}; undefined for any other error. */
export function windowViolationOf(err: unknown): WindowViolation | undefined {
    if (err instanceof CutoffBeforeStartError) {
        return { rule: 'until-before-start', until: err.until, start: err.start };
    }
    if (err instanceof StartBoundAfterEndError) {
        return { rule: 'from-after-end', from: err.from, end: err.end };
    }
    if (err instanceof StartBoundAfterCutoffError) {
        return { rule: 'from-after-until', from: err.from, until: err.until };
    }
    if (err instanceof SplitError) return err.violation;
    if (err instanceof PageBreakError) return err.violation;
    return undefined;
}

/** A window error from layout or the kernel as a sentence without a lead; undefined for any other error. */
export function describeWindowError(err: unknown, sources?: WindowSources): string | undefined {
    const violation = windowViolationOf(err);
    return violation && describeWindowViolation(violation, sources);
}

// @nowline/export — the shared export kernel.
//
// The single code path from `.nowline` source to any of the nine export
// artifacts (stageRoadmap: parse → resolve includes → load logo → schedule →
// layout; then renderSvg → format adapter).
// Every surface — the CLI, the `@nowline/mcp` server, the VS Code extension,
// and the Free/Pro web apps — runs this same code with the same inputs, so
// they all produce byte-for-byte identical output for the same source and the
// same pinned toolchain version.
//
// Spec: specs/export-determinism.md (the byte-identity precedent and the
// HostEnv / RenderInputs contract this surface implements).
//
// Staging is `@nowline/renderer`'s `stageRoadmap` (specs/surface-options.md
// §3.3); `exportStaged` exports a roadmap a caller already staged.

import {
    type Background,
    checkBackgroundFormat,
    describeBackgroundViolation,
} from '@nowline/config/background-rules';
import {
    checkPageBreakIds,
    checkWindowDates,
    checkWindowFormat,
    describeWindowViolation,
    isSplitFormat,
    PAGE_BREAK_FORMATS as PAGE_BREAK_FORMAT_LIST,
    PageBreakError,
    SPLIT_FORMATS as SPLIT_FORMAT_LIST,
    SplitError,
    WINDOW_FORMATS as WINDOW_FORMAT_LIST,
    type WindowDates,
    type WindowSources,
} from '@nowline/config/window-rules';
import {
    createNowlineServices,
    type IncludePolicy,
    type NowlineFile,
    type NowlineServices,
    type RawDiagnostic,
    type ResolveDiagnostic,
    serializeToJson,
    tr,
} from '@nowline/core';
import {
    type ExportInputs,
    isMinTextSize,
    MIN_TEXT_SIZE_RANGE_PT,
    type PagedFormat,
    planPages,
    type ResolvedFontPair,
    splitNotice,
} from '@nowline/export-core';
import {
    CutoffBeforeStartError,
    type NonWorkingDisplay,
    type PagePlan,
    type PositionedRoadmap,
    type PositionedTrackChild,
    paginate,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
    type ThemeName,
} from '@nowline/layout';
import {
    type AssetResolver,
    type FontFamilies,
    renderPageSvgs,
    renderSvg,
    type StagedRoadmap,
    type StageInputs,
    type StageLayout,
    type StageResult,
    stageRoadmap,
} from '@nowline/renderer';
import type { LangiumDocument } from 'langium';
import { guessMime } from './mime.js';

export type { PdfOrientation, ResolvedFontPair } from '@nowline/export-core';
export type { NonWorkingDisplay, ThemeName } from '@nowline/layout';
export {
    CutoffBeforeStartError,
    civilDateInZone,
    type NormalizedZone,
    normalizeZone,
    type ResolveTodayOptions,
    resolveToday,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
    TimezoneError,
} from '@nowline/layout';
export type { StagedRoadmap, StageResult } from '@nowline/renderer';

/**
 * Thrown when include resolution reports a routed error (a coded include
 * error such as NL.E0203, a wave rule, or an included file's syntax error;
 * specs/waves.md §6.1). Every include error the resolver reports is coded.
 * `message` is `@nowline/export: include error in …` with the first error's
 * text; `diagnostics` carries every resolver diagnostic, errors and
 * warnings, so a surface can report the routed ones (see
 * `isRoutedResolveDiagnostic`) with file and line, like validator
 * diagnostics. An uncoded error (none today) would stay a plain `Error`.
 */
export class IncludeResolveError extends Error {
    readonly diagnostics: ResolveDiagnostic[];

    constructor(message: string, diagnostics: ResolveDiagnostic[]) {
        super(message);
        this.name = 'IncludeResolveError';
        this.diagnostics = diagnostics;
    }
}

/** The nine canonical export formats. Every surface produces exactly these. */
export type ExportFormat =
    | 'svg'
    | 'png'
    | 'pdf'
    | 'html'
    | 'mermaid'
    | 'xlsx'
    | 'msproj'
    | 'json'
    | 'pptx';

/**
 * The formats that draw the chart, so the ones `RenderInputs.from` and
 * `RenderInputs.until` apply to (specs/render-cutoff.md D5,
 * specs/render-from.md D7). The others carry the schedule or the source, not
 * a view, and refuse them. The list lives in `@nowline/config`
 * (`window-rules.ts`); this is it, typed as the kernel's formats.
 */
export const WINDOW_FORMATS: readonly ExportFormat[] = WINDOW_FORMAT_LIST;

/** The old name of {@link WINDOW_FORMATS}, kept while its readers move. */
export const UNTIL_FORMATS: readonly ExportFormat[] = WINDOW_FORMATS;

/** The formats `RenderInputs.split` applies to: the ones that hold pages (specs/render-from.md D12). */
export const SPLIT_FORMATS: readonly ExportFormat[] = SPLIT_FORMAT_LIST;

/** The formats `RenderInputs.pageBreak` applies to: the ones that hold pages, as {@link SPLIT_FORMATS}. */
export const PAGE_BREAK_FORMATS: readonly ExportFormat[] = PAGE_BREAK_FORMAT_LIST;

export { PageBreakError, SplitError };

/**
 * How a sentence names the bounds it is about: the CLI flags by default
 * (`--from`), or the config key where the value came from the config file
 * (`config from`), as a surface that knows the source words it.
 *
 * @deprecated Pass `WindowSources` to `describeWindowViolation` from
 * `@nowline/config` instead.
 */
export interface WindowBoundNames {
    from?: string;
    until?: string;
}

function boundSources(names: WindowBoundNames): WindowSources {
    const sources: WindowSources = {};
    if (names.from !== undefined) sources.from = { kind: 'flag', name: names.from };
    if (names.until !== undefined) sources.until = { kind: 'flag', name: names.until };
    return sources;
}

/**
 * The cutoff-before-start error as a sentence without a lead: each surface adds its own.
 *
 * @deprecated Use `describeWindowError` from `@nowline/config`.
 */
export function describeCutoffBeforeStart(
    err: CutoffBeforeStartError,
    names: WindowBoundNames = {},
): string {
    return describeWindowViolation(
        { rule: 'until-before-start', until: err.until, start: err.start },
        boundSources(names),
    );
}

/**
 * The start bound after the axis's end, as a sentence without a lead
 * (specs/render-from.md D8): `--from 2028-03-01 is after the roadmap's end,
 * 2027-12-31`. `err.end` is the last day of the uncut axis, inclusive.
 *
 * @deprecated Use `describeWindowError` from `@nowline/config`.
 */
export function describeStartBoundAfterEnd(
    err: StartBoundAfterEndError,
    names: WindowBoundNames = {},
): string {
    return describeWindowViolation(
        { rule: 'from-after-end', from: err.from, end: err.end },
        boundSources(names),
    );
}

/**
 * The start bound after the cutoff, as a sentence without a lead: `--from 2027-07-01 is after --until 2027-06-30`.
 *
 * @deprecated Use `describeWindowError` from `@nowline/config`.
 */
export function describeStartBoundAfterCutoff(
    err: StartBoundAfterCutoffError,
    names: WindowBoundNames = {},
): string {
    return describeWindowViolation(
        { rule: 'from-after-until', from: err.from, until: err.until },
        boundSources(names),
    );
}

function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * `--from` or `--until` is for the drawn formats; `format` isn't one.
 *
 * @deprecated Use `checkWindowFormat` and `describeWindowViolation` from `@nowline/config`.
 */
export function windowFormatMessage(option: 'from' | 'until', format: string): string {
    return describeWindowViolation({ rule: 'format', option, format });
}

/**
 * `--until` is for the drawn formats; `format` isn't one.
 *
 * @deprecated Use `checkWindowFormat` and `describeWindowViolation` from `@nowline/config`.
 */
export function untilFormatMessage(format: string): string {
    return windowFormatMessage('until', format);
}

/**
 * `--split` is for the formats that hold pages; `format` isn't one.
 *
 * @deprecated Use `checkWindowFormat` and `describeWindowViolation` from `@nowline/config`.
 */
export function splitFormatMessage(format: string): string {
    return describeWindowViolation({ rule: 'format', option: 'split', format });
}

function assertWindowFormat(
    format: ExportFormat,
    inputs: RenderInputs,
    windows?: readonly RenderWindow[],
): void {
    const bounded = (key: 'from' | 'until'): boolean =>
        inputs[key] !== undefined || (windows?.some((w) => w[key] !== undefined) ?? false);
    const options = [
        ...(['from', 'until'] as const).filter(bounded),
        ...(inputs.split?.length ? (['split'] as const) : []),
        ...(inputs.pageBreak?.length ? (['pageBreak'] as const) : []),
    ];
    for (const option of options) {
        const violation = checkWindowFormat(option, format);
        if (violation) {
            throw new TypeError(`@nowline/export: ${describeWindowViolation(violation)}`);
        }
    }
    if (windows && windows.length > 1 && !isSplitFormat(format)) {
        throw new TypeError(
            `@nowline/export: several windows fill the pages of pdf and pptx, not ${format}.`,
        );
    }
}

/** `background: none` is for the formats that can show another background through the drawing. */
function assertBackgroundFormat(format: ExportFormat, inputs: RenderInputs): void {
    const violation = checkBackgroundFormat(inputs.background, format);
    if (violation) {
        throw new TypeError(`@nowline/export: ${describeBackgroundViolation(violation)}`);
    }
}

function utcDayMs(date: Date): number {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

const DAY_MS = 86_400_000;

/**
 * The pieces of a `split`, as windows (specs/render-from.md D12). Each date
 * is the first day of a new piece, so the pieces are `[from, s1 - 1]`,
 * `[s1, s2 - 1]`, ..., `[sN, until]`; an unset `from` or `until` is the
 * axis's natural start or end. The dates are not validated here
 * (`assertWindowDates` does that).
 */
export function splitWindows(split: readonly Date[], bounds: RenderWindow = {}): RenderWindow[] {
    const dayBefore = (date: Date): Date => new Date(utcDayMs(date) - DAY_MS);
    const starts = [bounds.from, ...split.map((date) => new Date(utcDayMs(date)))];
    return starts.map((from, i) => ({
        ...(from ? { from } : {}),
        ...(i < split.length
            ? { until: dayBefore(split[i]) }
            : bounds.until
              ? { until: bounds.until }
              : {}),
    }));
}

/**
 * The date rules that need no layout (specs/render-from.md D12), checked
 * before parsing and layout so MCP, VS Code and the embed get the typed error
 * without the work: `from` after `until` is {@link StartBoundAfterCutoffError}
 * (layout checks it again as its last line), and a `split` that cannot make
 * its pieces is a {@link SplitError}. The rules are `checkWindowDates`'s.
 */
function assertWindowDates(dates: WindowDates): void {
    const violation = checkWindowDates(dates);
    if (!violation) return;
    if (violation.rule === 'from-after-until') {
        throw new StartBoundAfterCutoffError(violation.from, violation.until);
    }
    throw new SplitError(violation);
}

/**
 * The only environment-specific seam in the kernel. The host supplies I/O —
 * reading source/include/asset files and the resvg wasm bytes — and nothing
 * else. Every implementation must return identical bytes for identical inputs;
 * the host contributes I/O only, never a byte of the artifact (see
 * specs/export-determinism.md § Invariant).
 */
export interface HostEnv {
    /** Read a source / include / asset text file as UTF-8. Drives `include` resolution. */
    readSource(path: string): Promise<string>;
    /** Read a binary asset (logos, icons) referenced by the roadmap. */
    readAsset(path: string): Promise<Uint8Array>;
    /** Return the `resvg.wasm` bytes used by the PNG rasterizer. */
    loadWasm(): Promise<ArrayBuffer>;
}

/**
 * Everything the kernel needs that is neither the source text nor host I/O.
 * `today`, `locale`, `theme`, and `fonts` are explicit inputs — never ambient
 * reads of the system clock, time zone, or `navigator.language` — so the output
 * bytes are a pure function of (source, these inputs, pinned toolchain version).
 */
export interface RenderInputs {
    /**
     * Absolute path to the `.nowline` source file. Used as the base for
     * resolving relative `include` directives and relative asset references.
     * For in-memory sources with no includes/assets, pass any stable path
     * string (e.g. `'/dev/null/unnamed.nowline'`).
     */
    sourcePath: string;
    /** Now-line date. Always an explicit UTC midnight; never `Date.now()`. Omit to suppress the now-line. */
    today?: Date;
    /** Locale tag used to format timeline tick labels. Explicit; never the host's. */
    locale: string;
    /** Theme (light / dark / grayscale). */
    theme: ThemeName;
    /**
     * Pinned font byte buffers — canonical export embeds the bundled DejaVu
     * pair. Required for formats that rasterize or embed fonts (png, pdf).
     * Optional for the formats that need no fonts (svg, html, json, mermaid, msproj, xlsx, pptx).
     */
    fonts?: ResolvedFontPair;

    // ---- layout / render knobs ------------------------------------------
    /** Optional best-effort maximum canvas width in px; unset fits the content. */
    width?: number;
    /**
     * How the chart shows a calendar's non-working days (`hide` collapses them,
     * `show` draws shaded bands). Wins over the file's
     * `default roadmap non-working:` key; leave it unset (undefined) to let the
     * key apply, then `hide`. The schedule exporters (mermaid, msproj, xlsx)
     * take no display input, so their bytes are the same in both views.
     */
    nonWorking?: NonWorkingDisplay;
    /**
     * Stop a drawn render at this date (UTC midnight; inclusive: the last day
     * drawn). The whole roadmap is scheduled and laid out, then what falls
     * past the date is left out and what crosses it is clipped
     * (specs/render-cutoff.md). Only the drawn formats take it
     * ({@link WINDOW_FORMATS}); the others throw. A date before the roadmap's
     * start throws `CutoffBeforeStartError`.
     */
    until?: Date;
    /**
     * Start a drawn render at this date (UTC midnight; inclusive: the first
     * day drawn). The whole roadmap is scheduled and laid out, then what
     * lies wholly before the date is left out and what crosses it is clipped
     * (specs/render-from.md). Beside `until` it makes a window. Only the
     * drawn formats take it ({@link WINDOW_FORMATS}); the others throw. A
     * date after `until` throws `StartBoundAfterCutoffError`, one after the
     * roadmap's end `StartBoundAfterEndError`; on or before the roadmap's
     * start it changes nothing.
     */
    from?: Date;
    /**
     * Split a pdf or pptx render into pieces in one file
     * (specs/render-from.md D12): each date is the first day of a new piece,
     * so `[2027-05-01, 2027-09-01]` makes the pieces up to April 30, May 1 to
     * August 31, and September 1 on, each starting a new page or slide at one
     * shared scale. `from` and `until` bound the whole set. The dates ascend
     * with no repeats, `from` is before the first and `until` on or after the
     * last; one that breaks a rule, or lies outside the axis, throws
     * {@link SplitError}. Only `exportDocument` takes it (staging is per
     * piece), and only pdf and pptx; the others throw. Not with `windows`.
     */
    split?: readonly Date[];
    /**
     * Swimlane ids that each start a new page or slide of a pdf or pptx render
     * (specs/paged-export.md D6). A valid id is a top-level swimlane's, or a
     * swimlane's inside an isolated include region (the only nested lanes the
     * positioned model has); the first lane on the roadmap is allowed and
     * changes nothing, and duplicates and order don't matter. An id that names
     * no lane throws {@link PageBreakError} once includes have resolved, listing
     * the valid ids. Only pdf and pptx take it; the others throw. A pdf breaks
     * only with `pages: 'auto'`; the surfaces check that, as they do for `split`.
     */
    pageBreak?: readonly string[];
    /** Drop `<a>` links from the rendered SVG. */
    noLinks?: boolean;
    /**
     * The canvas background: `theme` (the default) paints the theme's page
     * color, `none` leaves it out (svg and png come out transparent, pptx
     * writes no slide background). Only svg, png and pptx take `none`
     * ({@link BACKGROUND_FORMATS} in `@nowline/config`); the others throw.
     */
    background?: Background;
    /** Treat render warnings (e.g. missing assets) as hard errors. */
    strict?: boolean;

    // ---- format-specific options ----------------------------------------
    /**
     * PDF page size, or the pptx slide size, in that format's grammar: a
     * string as `--page-size` takes it, or a value already parsed with
     * `parsePageSizeFor` (so a caller can reject a bad one before rendering).
     * PDF takes its presets, `content` or `WxH`; pptx takes `widescreen`,
     * `standard`, `google`, a ratio, `content` or `WxH`.
     */
    pageSize?: import('@nowline/export-core').PageSize | string;
    /** PDF only: page orientation (default auto). A slide's shape comes from its size. */
    orientation?: import('@nowline/export-core').PdfOrientation;
    /**
     * PDF margin, or the pptx slide margin: four sides in points, a named
     * pptx margin (`blank`, `title-and-content`, `title-only`), or a string
     * as `--margin` takes it (`0.5in`, `1in,0.5in`). Replaces `marginPt`.
     */
    margin?: import('@nowline/export-core').PageMargin | string;
    /**
     * PDF only: `auto` splits a roadmap whose labels would print below the
     * floor (`minTextSize`; default 6 pt) onto several pages
     * (specs/paged-export.md D6); `1` (the default) keeps one page. pptx
     * always splits when one slide would print labels below its floor
     * (default 8 pt), and never on a `content` slide.
     */
    pages?: 'auto' | 1;
    /**
     * PDF with `pages: 'auto'`, and pptx: the smallest size, in points, that
     * a 10 px label may print at before the export splits (1 to 24; default
     * 6 pt for PDF, 8 pt for pptx). The `--min-text-size` setting.
     */
    minTextSize?: number;
    /** PNG pixel-density multiplier (default 1, `DEFAULT_PNG_SCALE` in `@nowline/export-png`). */
    pngScale?: number;
    /** MS Project start-date override (YYYY-MM-DD). */
    msprojStart?: string;

    // ---- host callbacks ---------------------------------------------------
    /**
     * Called before layout with the routed (wave-rule) resolver diagnostics
     * when include resolution succeeds, which leaves only warnings (possibly
     * none). Errors throw `IncludeResolveError` instead. Never affects output.
     */
    onResolveDiagnostics?: (diagnostics: ResolveDiagnostic[]) => void;
    /**
     * Where includes may be read from (`resolveIncludes`), for every stage this export runs,
     * a split's pieces included. Omitted: anywhere the host reads. A caller that passes
     * `stageForExport` an `includePolicy` of its own wins for that stage.
     */
    includePolicy?: IncludePolicy;
    /**
     * Receives non-fatal notices about the artifact, such as the MS Project
     * lossy-feature summary. Never affects output. Omit to keep each
     * exporter's default (stderr), as before.
     */
    onNotice?: (message: string) => void;
    /**
     * Receives asset warnings, such as a `logo:` file that is missing or
     * unreadable (the render then proceeds without the logo) or SVG logo
     * content the sanitizer removed. Under `strict` they throw instead and
     * this is not called.
     */
    onWarning?: (message: string) => void;
}

/**
 * One window of a drawn render: the bounds `RenderInputs.from` and
 * `RenderInputs.until` give, as a value. A paged export (pdf, pptx) takes a
 * list of them and draws each as its own pages under one scale
 * (specs/render-from.md D11); `split` passes the pieces. Named for the
 * render, not the DOM's `Window`.
 */
export interface RenderWindow {
    /** The first day drawn (UTC midnight); unset: the axis's natural start. */
    from?: Date;
    /** The last day drawn (UTC midnight); unset: the axis's natural end. */
    until?: Date;
    /**
     * Lay this window out at this density, in px per day, instead of fitting
     * it to `width`. The pieces of a `split` share one, so a week is as wide in
     * every piece. Unset: the natural density, shrunk to fit `width`.
     */
    pixelsPerDay?: number;
}

// ---- Langium services singleton -----------------------------------------------
//
// One dedicated service instance for the export kernel, independent of the
// browser preview singleton. Mirrors the CLI pattern (packages/cli/src/core/parse.ts).

type Services = {
    shared: ReturnType<typeof createNowlineServices>['shared'];
    Nowline: NowlineServices;
};

let cachedServices: Services | undefined;

function getExportServices(): Services {
    if (!cachedServices) cachedServices = createNowlineServices();
    return cachedServices;
}

// ---- JSON serializer ---------------------------------------------------------
//
// Delegates to core's `serializeToJson`. The one envelope difference: the
// stage parses from a synthetic `memory:///stage-N.nowline` URI, so it
// overrides `file.uri` with the raw `file://${sourcePath}` concatenation —
// not `URI.file()`, which would percent-encode and change the bytes the
// determinism gate hashes.

function serializeDocumentToJson(
    document: LangiumDocument<NowlineFile>,
    source: string,
    sourcePath: string,
): string {
    const doc = serializeToJson(document, source, {
        includePositions: true,
        uri: `file://${sourcePath}`,
    });
    return JSON.stringify(doc, null, 2);
}

function hostAssetResolver(host: HostEnv): AssetResolver {
    return async (ref: string) => {
        const bytes = await host.readAsset(ref);
        return { bytes, mime: guessMime(ref) };
    };
}

// ---- Argument checks ---------------------------------------------------------

function checkHostAndInputs(host: HostEnv, inputs: RenderInputs): void {
    if (
        typeof host?.readSource !== 'function' ||
        typeof host.readAsset !== 'function' ||
        typeof host.loadWasm !== 'function'
    ) {
        throw new TypeError('@nowline/export: host must implement the HostEnv interface.');
    }
    if (!(inputs?.today instanceof Date) && inputs?.today !== undefined) {
        throw new TypeError(
            '@nowline/export: inputs.today must be a Date (UTC midnight) or undefined.',
        );
    }
    if (typeof inputs?.sourcePath !== 'string' || inputs.sourcePath.length === 0) {
        throw new TypeError('@nowline/export: inputs.sourcePath must be a non-empty string.');
    }
    if (inputs.minTextSize !== undefined && !isMinTextSize(inputs.minTextSize)) {
        throw new TypeError(
            `@nowline/export: inputs.minTextSize must be a number of points from ${MIN_TEXT_SIZE_RANGE_PT.min} to ${MIN_TEXT_SIZE_RANGE_PT.max}.`,
        );
    }
    if (inputs.split?.length) {
        for (const date of inputs.split) {
            if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
                throw new TypeError('@nowline/export: inputs.split must hold Dates.');
            }
        }
    }
    if (inputs.pageBreak?.length) {
        for (const id of inputs.pageBreak) {
            if (typeof id !== 'string' || id === '') {
                throw new TypeError('@nowline/export: inputs.pageBreak must hold swimlane ids.');
            }
        }
    }
    assertWindowDates({ from: inputs.from, until: inputs.until, split: inputs.split });
}

/**
 * The swimlane ids a `pageBreak` may name, in roadmap order: the top-level
 * lanes, then the lanes inside each isolated include region. A lane with no id
 * can't be named. `PositionedSwimlane.nested` is always empty, so the include
 * regions' `nestedSwimlanes` are the only nested lanes there are.
 */
function pageBreakLaneIds(model: PositionedRoadmap): string[] {
    const lanes = [
        ...model.swimlanes,
        ...model.includes.flatMap((region) => region.nestedSwimlanes),
    ];
    return [...new Set(lanes.flatMap((lane) => (lane.id ? [lane.id] : [])))];
}

/**
 * The ids that take effect. A pdf breaks only when it may split (`pages:
 * 'auto'`): with one page the ids are a stored preference left unused, so a
 * project-wide `page-break` neither fails a one-page pdf nor adds pages to it.
 * The surfaces refuse an explicit id with one page; this is for the rest.
 */
function effectivePageBreak(format: ExportFormat, inputs: RenderInputs): readonly string[] {
    if (!inputs.pageBreak?.length) return [];
    return format === 'pdf' && inputs.pages !== 'auto' ? [] : inputs.pageBreak;
}

/** `inputs.pageBreak` names only lanes of the staged roadmap, after includes resolve (D6); throws {@link PageBreakError} otherwise. */
function assertPageBreakIds(stage: StagedRoadmap, inputs: RenderInputs): void {
    const violation = checkPageBreakIds(inputs.pageBreak, pageBreakLaneIds(stage.model));
    if (violation) throw new PageBreakError(violation);
}

const STAGE_LAYOUT_KEYS = [
    'theme',
    'today',
    'width',
    'locale',
    'nonWorking',
    'until',
    'from',
    'pixelsPerDay',
] as const;

/** `RenderInputs` as one window's layout takes them: with the window's own density. */
type WindowInputs = RenderInputs & { pixelsPerDay?: number };

function sameLayoutValue(a: StageLayout[keyof StageLayout], b: unknown): boolean {
    if (a instanceof Date || b instanceof Date) {
        return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
    }
    return a === b;
}

/** A stage laid out with other options would export a different chart than `inputs` asks for. */
function checkStageMatches(stage: StagedRoadmap, inputs: WindowInputs): void {
    for (const key of STAGE_LAYOUT_KEYS) {
        if (!sameLayoutValue(stage.layout[key], inputs[key])) {
            throw new Error(
                `@nowline/export: the staged roadmap was laid out with a different ${key} than inputs.${key}.`,
            );
        }
    }
}

// ---- Staging -----------------------------------------------------------------

/** Lexer, parser and validator error messages, in document order. */
function errorMessages(diagnostics: RawDiagnostic[]): string[] {
    const errors: string[] = [];
    for (const raw of diagnostics) {
        if (raw.origin === 'lexer') {
            errors.push(raw.error.message);
        } else if (raw.origin === 'parser') {
            errors.push(raw.error.message);
        } else if (raw.diagnostic.severity === 1 /* DiagnosticSeverity.Error */) {
            errors.push(raw.diagnostic.message);
        }
    }
    return errors;
}

/** What a caller that has already parsed `source` may hand to {@link stageForExport}. */
export interface StageForExportOptions {
    /** A document the caller already parsed and validated from `source`. */
    document?: StageInputs['document'];
    /** The caller's Langium services, which built `document`. Omitted: the kernel's own. */
    services?: StageInputs['services'];
    /** Where includes may be read from (`resolveIncludes`). Omitted: anywhere the host reads. */
    includePolicy?: IncludePolicy;
}

/**
 * Stage `source` the way the kernel does (`stageRoadmap` with the host's
 * source and asset reads, laid out with `inputs`) and return the raw result:
 * `invalid`, `include-error` or `staged`. A surface that reports the stage's
 * own diagnostics maps them itself, then hands a `staged` result to
 * {@link exportStaged}; {@link acceptStagedRoadmap} is the kernel's mapping.
 */
export function stageForExport(
    source: string,
    inputs: RenderInputs,
    host: HostEnv,
    options: StageForExportOptions = {},
): Promise<StageResult> {
    assertWindowDates({ from: inputs.from, until: inputs.until });
    return stageRoadmap({
        source,
        sourcePath: inputs.sourcePath,
        services: options.services ?? getExportServices(),
        readSource: host.readSource.bind(host),
        assetResolver: hostAssetResolver(host),
        document: options.document,
        layout: inputs,
        includePolicy: options.includePolicy ?? inputs.includePolicy,
    });
}

/**
 * Map a stage result to the kernel's contract: validation and include errors
 * throw, routed warnings reach `onResolveDiagnostics`, and logo warnings
 * reach `onWarning` (or throw under `strict`). Returns the staged roadmap.
 */
export function acceptStagedRoadmap(stage: StageResult, inputs: RenderInputs): StagedRoadmap {
    return acceptStaged(stage, inputs, cutsEverythingNotice);
}

/** {@link acceptStagedRoadmap} with its own notice about the stage (a split's piece words its own). */
function acceptStaged(
    stage: StageResult,
    inputs: RenderInputs,
    noticeOf: (stage: StagedRoadmap) => string | undefined,
): StagedRoadmap {
    if (stage.kind === 'invalid') {
        throw new Error(
            `@nowline/export: validation errors in ${inputs.sourcePath}: ${errorMessages(stage.diagnostics).join('; ')}`,
        );
    }

    // Include errors are more fundamental than wave-rule errors: any of them
    // keeps the plain throw. Wave-rule errors alone travel on a typed error.
    const includeError = (diag: ResolveDiagnostic): string =>
        `@nowline/export: include error in ${inputs.sourcePath}: ${diag.message}`;
    if (stage.kind === 'include-error') {
        if (stage.legacy) throw new Error(includeError(stage.legacy));
        const firstError = stage.routed.filter((d) => d.severity === 'error')[0];
        throw new IncludeResolveError(includeError(firstError), stage.resolved.diagnostics);
    }
    inputs.onResolveDiagnostics?.(stage.routed);

    // A failed logo load warns (throws under strict); the stage laid out as
    // if no logo were declared.
    if (inputs.strict && stage.warnings.length > 0) {
        throw new Error(
            `@nowline/export: render warnings (--strict): ${stage.warnings.join('; ')}`,
        );
    }
    for (const msg of stage.warnings) inputs.onWarning?.(msg);
    const notice = noticeOf(stage);
    if (notice) inputs.onNotice?.(notice);

    return stage;
}

/** Whether `children` (or what they hold) include an item. */
function hasItem(children: readonly PositionedTrackChild[]): boolean {
    return children.some((child) => child.kind === 'item' || hasItem(child.children));
}

function hasItemInLanes(lanes: PositionedRoadmap['swimlanes']): boolean {
    return lanes.some((lane) => hasItem(lane.children) || hasItemInLanes(lane.nested));
}

/** A roadmap that has items, of which the stage draws none. */
function drawsNoItem(stage: StagedRoadmap): boolean {
    if (stage.schedule.items.size === 0) return false;
    if (hasItemInLanes(stage.model.swimlanes)) return false;
    return !stage.model.includes.some((region) => hasItemInLanes(region.nestedSwimlanes));
}

/**
 * The notice for a window that leaves out every item, which leaves only the
 * axis and the lanes (specs/render-cutoff.md D6, specs/render-from.md D8):
 * a cutoff on or after the roadmap's start but before every item's start,
 * a start bound after every item's end, or both bounds together; undefined
 * otherwise. Layout doesn't report it, so it is derived from the cut model:
 * a cut, and no item drawn, for a roadmap that has items. With both bounds
 * one notice names both, so it never doubles up. It is a notice, not a
 * warning, so `strict` leaves it alone.
 */
export function cutsEverythingNotice(stage: StagedRoadmap): string | undefined {
    const left = stage.model.cut?.left;
    const right = stage.model.cut?.right;
    if (!left && !right) return undefined;
    if (!drawsNoItem(stage)) return undefined;
    if (left && right) {
        return `--from ${isoDay(left.date)} and --until ${isoDay(right.date)} leave out every item; only the axis and lanes are drawn.`;
    }
    if (left) {
        return `--from ${isoDay(left.date)} is after every item's end; only the axis and lanes are drawn.`;
    }
    if (right) {
        return `--until ${isoDay(right.date)} is before every item's start; only the axis and lanes are drawn.`;
    }
    return undefined;
}

/** The formats that draw the "Powered by nowline" mark, so a slot with no room matters. */
const ATTRIBUTION_FORMATS: ReadonlySet<ExportFormat> = new Set([
    'svg',
    'png',
    'html',
    'pdf',
    'pptx',
]);

/**
 * The notice for an explicit `attribution-position` that had no room (NL.I1009):
 * `swimlane` under the last swimlane's tab, or `header` with no card. Layout
 * records it as `model.attribution.fallback`, as `cutsEverythingNotice` reads
 * the cut model; the wording is core's, once, in the render's locale. A paged
 * export's own (some page's last lane had no room) comes from `paginate`.
 */
export function attributionFallbackNotice(
    stage: StagedRoadmap,
    locale: string,
): string | undefined {
    const fallback = stage.model.attribution.fallback;
    return fallback ? tr(locale, 'NL.I1009', { slot: fallback.from }) : undefined;
}

/** Stage `source` and map the result to the kernel's contract. */
async function stageDocument(
    source: string,
    inputs: RenderInputs,
    host: HostEnv,
): Promise<StagedRoadmap> {
    return acceptStagedRoadmap(await stageForExport(source, inputs, host), inputs);
}

// ---- Rendering ---------------------------------------------------------------

/**
 * Pin the renderer's per-role families to the resolved fonts' real family
 * names so raster/preview SVG names exactly the bundled face. `serif` maps to
 * the sans family: the resolver has no serif role and raster already falls
 * back serif->sans (resvg has no serif face loaded), so this is behavior-
 * preserving while making the SVG explicit.
 */
function pinnedFamilies(fonts: ResolvedFontPair): FontFamilies {
    return { sans: fonts.sans.name, serif: fonts.sans.name, mono: fonts.mono.name };
}

/**
 * Render the staged model. The portable render (no `fontFamilies`, the
 * FONT_STACK) reports non-strict warnings to `onWarning`; a font-pinned
 * raster re-render does not repeat them. Every render embeds the stage's
 * logo bytes, so the logo is read once.
 */
async function renderStaged(
    stage: StagedRoadmap,
    inputs: RenderInputs,
    assetResolver: AssetResolver,
    fontFamilies?: FontFamilies,
): Promise<string> {
    const [svg] = await renderStagedPages(stage, inputs, assetResolver, fontFamilies);
    return svg;
}

/** `renderStaged`, one SVG per page of `plan` (a paged export); no plan: the one SVG. */
async function renderStagedPages(
    stage: StagedRoadmap,
    inputs: RenderInputs,
    assetResolver: AssetResolver,
    fontFamilies?: FontFamilies,
    plan?: PagePlan,
): Promise<string[]> {
    const warnings: string[] = [];
    const options = {
        assetResolver,
        logo: stage.logo,
        noLinks: inputs.noLinks ?? false,
        background: inputs.background,
        strict: inputs.strict ?? false,
        warn: (msg: string) => warnings.push(msg),
        fontFamilies,
    };
    const svgs = plan
        ? await renderPageSvgs(stage.model, plan, options)
        : [await renderSvg(stage.model, options)];
    if (inputs.strict && warnings.length > 0) {
        throw new Error(
            `@nowline/export: render warnings (--strict): ${[...new Set(warnings)].join('; ')}`,
        );
    }
    if (!fontFamilies) for (const msg of new Set(warnings)) inputs.onWarning?.(msg);
    return svgs;
}

/** The printable area a paged export packs into, from the format's exporter. */
interface PrintableArea {
    printableWidthPt: number;
    printableHeightPt: number;
}

/** What {@link planPagedExport} decides for a paged export. */
interface PagedExportPlan {
    /** The one scale every page of every window draws at. */
    scale: number;
    /** One page plan per window, in window order. */
    plans: PagePlan[];
}

/**
 * Choose the pages of a paged export (D6): `planPages` picks the scale and
 * whether to split, `paginate` cuts the model. Its notices reach `onNotice`.
 * Null: one page, exactly as a single-page export.
 *
 * `stages` is one laid-out window each, in window order (specs/render-from.md
 * D11). Each window is planned on its own, then all of them share the
 * smallest scale any of them needs, so a week is the same width on every
 * page of the file and text never shrinks below the floor; each is paginated
 * at that scale's page height. One window is the single-page export it always
 * was: null when it needs no split. Several windows always make pages (at
 * least one each), so the result is never null; `split: false` (a PDF that
 * may not split) keeps each window to one page at the shared fit.
 */
function planPagedExport(
    stages: readonly StagedRoadmap[],
    inputs: RenderInputs,
    format: PagedFormat,
    area: PrintableArea,
    split = true,
): PagedExportPlan | null {
    // The listed swimlanes (validated in exportStagedWindows) each start a page, in every window.
    const forcedBreaks = effectivePageBreak(format, inputs);
    const ptPerPx = format === 'pdf' ? 1 : 0.75;
    const results = stages.map((stage) => {
        const model = stage.model;
        return planPages({
            format,
            contentWidthPx: model.width,
            contentHeightPx: model.height,
            printableWidthPt: area.printableWidthPt,
            printableHeightPt: area.printableHeightPt,
            ptPerPx,
            maxScale: format === 'pdf' ? 1 : undefined,
            split,
            forcedBreaks: forcedBreaks.length > 0,
            floorPt: inputs.minTextSize,
            // The scale search counts with the footnote panel as one block, so the
            // footnotes never move the text size (m4.20 D7); the flow below only
            // places entries once the scale is chosen.
            countPages: (pageHeightPx) =>
                paginate(model, {
                    pageHeightPx,
                    locale: inputs.locale,
                    footnotes: 'block',
                    forcedBreaks,
                }).pages.length,
        });
    });
    if (stages.length === 1) {
        const [result] = results;
        if (!result.split) {
            for (const notice of result.notices) inputs.onNotice?.(notice);
            return null;
        }
        const plan = paginate(stages[0].model, {
            pageHeightPx: result.pageHeightPx,
            locale: inputs.locale,
            forcedBreaks,
        });
        if (plan.pages.length < 2) {
            // The panel-as-a-block count said split; the real flow fits one page.
            // Keep the width notice a one-page export prints.
            const { noticeParts } = result;
            if (noticeParts?.limit) inputs.onNotice?.(`${format}: ${noticeParts.limit}`);
            return null;
        }
        // The notice counts the real pages: footnote entries can add one the
        // planner's block count didn't.
        if (result.noticeParts) {
            inputs.onNotice?.(splitNotice(format, plan.pages.length, result.noticeParts));
        }
        for (const notice of plan.notices) inputs.onNotice?.(`${format}: ${notice}`);
        return { scale: result.scale, plans: [plan] };
    }
    const scale = Math.min(...results.map((result) => result.scale));
    const pageHeightPx = area.printableHeightPt / (scale * ptPerPx);
    const plans = stages.map((stage) =>
        paginate(stage.model, { pageHeightPx, locale: inputs.locale, forcedBreaks }),
    );
    // One notice for the whole export, counting every page of every window. It
    // prints only when some window the planner split really drew several pages
    // (the planner counts the footnote panel as one block, so it can overcount).
    // Any other window keeps its own width notice, as before. "Keeps one" is left
    // out: windows are pages anyway.
    const drawnSplit = results.flatMap((result, i) =>
        result.noticeParts && plans[i].pages.length > 1
            ? [{ scale: result.scale, parts: result.noticeParts }]
            : [],
    );
    const own = results.flatMap((result, i) => {
        if (!result.noticeParts) return result.notices;
        if (plans[i].pages.length > 1 || !result.noticeParts.limit) return [];
        return [`${format}: ${result.noticeParts.limit}`];
    });
    for (const notice of new Set(own)) inputs.onNotice?.(notice);
    if (drawnSplit.length > 0) {
        // The smallest scale is the one every page draws at, so its window's
        // width sentence (if any) says what the labels are.
        const { parts } = drawnSplit.reduce((a, b) => (b.scale < a.scale ? b : a));
        const pages = plans.reduce((total, plan) => total + plan.pages.length, 0);
        inputs.onNotice?.(splitNotice(format, pages, parts, false));
    }
    const pageNotices = plans.flatMap((plan) => plan.notices.map((n) => `${format}: ${n}`));
    for (const notice of new Set(pageNotices)) inputs.onNotice?.(notice);
    return { scale, plans };
}

// ---- Text encoding -----------------------------------------------------------

const encoder = new TextEncoder();

function toUtf8(text: string): Uint8Array {
    return encoder.encode(text);
}

// ---- Public API --------------------------------------------------------------

/**
 * Produce the export artifact for `source` in `format`. This is the single
 * code path to any exported artifact — no surface re-implements a stage.
 * It is `stageRoadmap` plus the kernel's error mapping, then `exportStaged`.
 *
 * Text formats (svg / json / html / mermaid / msproj) are returned as UTF-8
 * bytes; binary formats (png / pdf / xlsx / pptx) as their native bytes. Returning
 * Uint8Array for every format keeps the determinism gate able to `sha256` one
 * value per (fixture, format).
 *
 * `windows` is the paged formats' list of windows (specs/render-from.md D11):
 * each is laid out with its own `from` and `until`, and their pages follow in
 * order in one pdf or pptx under one scale. Omitted, the one window is
 * `inputs.from` and `inputs.until`, as always; several windows are for pdf
 * and pptx only, and each window's bounds replace the inputs' for its stage.
 */
export async function exportDocument(
    source: string,
    format: ExportFormat,
    inputs: RenderInputs,
    host: HostEnv,
    windows?: readonly RenderWindow[],
): Promise<Uint8Array> {
    if (typeof source !== 'string') {
        throw new TypeError('@nowline/export: source must be a string.');
    }
    checkHostAndInputs(host, inputs);
    assertWindowFormat(format, inputs, windows);
    assertBackgroundFormat(format, inputs);
    if (inputs.split?.length) {
        if (windows) {
            throw new TypeError(
                '@nowline/export: inputs.split and windows both say how to cut the pieces; give one.',
            );
        }
        const pieces = await stageSplitPieces(source, inputs, host);
        return exportStagedWindows(pieces.stages, format, inputs, host, pieces.windows);
    }
    if (!windows) {
        const stage = await stageDocument(source, inputs, host);
        return exportStaged(stage, format, inputs, host);
    }
    if (windows.length === 0) {
        throw new TypeError('@nowline/export: windows must hold at least one window.');
    }
    for (const window of windows) assertWindowDates({ from: window.from, until: window.until });
    // One logo, one warning: every window stages the same source.
    const seen = new Set<string>();
    const staging: RenderInputs = {
        ...inputs,
        onWarning: (message) => {
            if (seen.has(message)) return;
            seen.add(message);
            inputs.onWarning?.(message);
        },
    };
    const stages: StagedRoadmap[] = [];
    for (const window of windows) {
        stages.push(await stageDocument(source, windowInputs(staging, window), host));
    }
    return exportStagedWindows(stages, format, inputs, host, windows);
}

/**
 * Stage the pieces of `inputs.split` (specs/render-from.md D12): one stage per
 * piece, all at one pixels-per-day, the one the longest piece needs to fit
 * `width` (the natural density without it), so a week is as wide in every
 * piece. Without `width` every piece's natural density is the same and each is
 * staged once; with it the pieces are staged to measure, and those wider than
 * the smallest are staged again at it. Layout's typed errors that name a split
 * date come back as {@link SplitError}; a piece with no items is a notice.
 */
async function stageSplitPieces(
    source: string,
    inputs: RenderInputs,
    host: HostEnv,
): Promise<{ stages: StagedRoadmap[]; windows: RenderWindow[] }> {
    const split = inputs.split ?? [];
    const windows = splitWindows(split, { from: inputs.from, until: inputs.until });
    // One logo, one warning: every piece stages the same source.
    const seen = new Set<string>();
    const staging: RenderInputs = {
        ...inputs,
        onWarning: (message) => {
            if (seen.has(message)) return;
            seen.add(message);
            inputs.onWarning?.(message);
        },
    };
    const stageAt = async (index: number, pixelsPerDay?: number): Promise<StageResult> => {
        try {
            return await stageForExport(
                source,
                windowInputs(staging, { ...windows[index], pixelsPerDay }),
                host,
            );
        } catch (err) {
            throw pieceError(err, index, split);
        }
    };
    const measured: StageResult[] = [];
    for (let i = 0; i < windows.length; i++) measured.push(await stageAt(i));

    // A piece that doesn't stage (a source error) throws here as it does unsplit.
    const staged = measured.map((result) =>
        result.kind === 'staged' ? result : acceptStagedRoadmap(result, staging),
    );
    const shared = Math.min(...staged.map((stage) => stage.model.timeline.pixelsPerDay));
    const finals: StageResult[] = [];
    for (let i = 0; i < staged.length; i++) {
        const density = staged[i].model.timeline.pixelsPerDay;
        if (density === shared) {
            finals.push(staged[i]);
        } else {
            finals.push(await stageAt(i, shared));
        }
    }
    const stages = finals.map((result, i) =>
        acceptStaged(result, staging, (stage) => pieceNotice(stage, windows[i])),
    );
    return {
        stages,
        windows: windows.map((window, i) =>
            stages[i].layout.pixelsPerDay === undefined
                ? window
                : { ...window, pixelsPerDay: stages[i].layout.pixelsPerDay },
        ),
    };
}

/** A typed layout error on a piece's bound, in the words of the `split` date that made it. */
function pieceError(err: unknown, index: number, split: readonly Date[]): unknown {
    if (err instanceof StartBoundAfterEndError && index > 0) {
        return new SplitError({ rule: 'split-after-end', date: err.from, end: err.end });
    }
    if (err instanceof CutoffBeforeStartError && index === 0) {
        return new SplitError({ rule: 'split-not-after-start', date: split[0], start: err.start });
    }
    return err;
}

/** The notice for a piece that draws no item: its window, as `--split` named it. */
function pieceNotice(stage: StagedRoadmap, window: RenderWindow): string | undefined {
    if (!drawsNoItem(stage)) return undefined;
    const first = window.from ?? stage.model.timeline.startDate;
    // The axis's end is exclusive; an unset `until` names the day before it.
    const last = window.until ?? new Date(utcDayMs(stage.model.timeline.endDate) - DAY_MS);
    return `--split piece ${isoDay(first)} to ${isoDay(last)} has no items; only the axis and lanes are drawn.`;
}

function windowInputs(inputs: RenderInputs, window: RenderWindow): WindowInputs {
    return {
        ...inputs,
        from: window.from,
        until: window.until,
        pixelsPerDay: window.pixelsPerDay,
    };
}

/**
 * Export a roadmap the caller already staged with `stageRoadmap`, so a
 * surface that stages once (for diagnostics or layout insights) does not
 * parse and lay out again. The stage must have been laid out with the same
 * theme, today, width, locale, non-working display, cutoff and start bound as
 * `inputs`; a mismatch throws. The caller owns the stage's own errors and
 * warnings (`exportDocument` maps them to the kernel's contract first); this
 * applies `noLinks`, `strict` and `onWarning` to the render only.
 *
 * The SVG is rendered only for the formats that use it (svg, html, pptx, png, pdf).
 */
export async function exportStaged(
    stage: StagedRoadmap,
    format: ExportFormat,
    inputs: RenderInputs,
    host: HostEnv,
): Promise<Uint8Array> {
    return exportStagedWindows([stage], format, inputs, host);
}

/**
 * {@link exportStaged} for several windows: `stages` holds one laid-out window
 * each, in window order, and `windows` (default: the one from `inputs.from`
 * and `inputs.until`) says which bounds each stage was laid out with; a stage
 * that differs from its window throws, as one that differs from `inputs` does
 * in `exportStaged`. Several windows are for pdf and pptx: their pages
 * concatenate in window order into one file, planned together under one scale
 * (the smallest any window needs; D11), on a page sized from the widest
 * window. A content-sized page holds one window and refuses several.
 */
export async function exportStagedWindows(
    stages: readonly StagedRoadmap[],
    format: ExportFormat,
    inputs: RenderInputs,
    host: HostEnv,
    windows: readonly RenderWindow[] = [{ from: inputs.from, until: inputs.until }],
): Promise<Uint8Array> {
    checkHostAndInputs(host, inputs);
    assertWindowFormat(format, inputs, windows);
    assertBackgroundFormat(format, inputs);
    if (stages.length === 0 || stages.length !== windows.length) {
        throw new TypeError(
            '@nowline/export: exportStagedWindows takes one staged roadmap per window.',
        );
    }
    stages.forEach((staged, i) => {
        checkStageMatches(staged, windowInputs(inputs, windows[i]));
    });
    // Every window draws the same lanes, so the first stage's are the roadmap's.
    if (effectivePageBreak(format, inputs).length) assertPageBreakIds(stages[0], inputs);
    // One notice however many windows or split pieces lay the same fallback out.
    if (ATTRIBUTION_FORMATS.has(format)) {
        const notices = stages.map((staged) => attributionFallbackNotice(staged, inputs.locale));
        for (const notice of new Set(notices)) if (notice) inputs.onNotice?.(notice);
    }
    // The widest window leads: it sets the page's shape, the title and the model
    // the exporters read; with one window it is that window.
    const stage = stages.reduce((lead, next) =>
        next.model.width > lead.model.width ? next : lead,
    );

    const assetResolver = hostAssetResolver(host);
    const portableSvg = (): Promise<string> => renderStaged(stage, inputs, assetResolver);
    const rasterSvg = (fonts: ResolvedFontPair): Promise<string> =>
        renderStaged(stage, inputs, assetResolver, pinnedFamilies(fonts));
    /**
     * Every window's SVGs in window order: a window that fits one page draws as the
     * single render it is, a taller one as its pages.
     */
    const windowSvgs = async (
        paged: PagedExportPlan,
        fontFamilies?: FontFamilies,
    ): Promise<string[]> => {
        const svgs: string[] = [];
        for (const [i, staged] of stages.entries()) {
            const plan = paged.plans[i];
            if (plan.pages.length < 2) {
                svgs.push(await renderStaged(staged, inputs, assetResolver, fontFamilies));
            } else {
                svgs.push(
                    ...(await renderStagedPages(staged, inputs, assetResolver, fontFamilies, plan)),
                );
            }
        }
        return svgs;
    };
    const exportInputs: ExportInputs = {
        model: stage.model,
        ast: stage.ast,
        resolved: stage.resolved,
        schedule: stage.schedule,
        sourcePath: inputs.sourcePath,
        today: inputs.today,
    };

    if (format === 'svg') {
        return toUtf8(await portableSvg());
    }

    if (format === 'json') {
        const source = stage.document.textDocument.getText();
        return toUtf8(serializeDocumentToJson(stage.document, source, inputs.sourcePath));
    }

    if (format === 'html') {
        const svg = await portableSvg();
        const mod = await import('@nowline/export-html');
        const html = await mod.exportHtml(exportInputs, svg);
        return toUtf8(html);
    }

    if (format === 'mermaid') {
        const mod = await import('@nowline/export-mermaid');
        const md = mod.exportMermaid(exportInputs);
        return toUtf8(md);
    }

    if (format === 'msproj') {
        const mod = await import('@nowline/export-msproj');
        const xml = mod.exportMsProjXml(exportInputs, {
            startDate: inputs.msprojStart,
            onLossy: inputs.onNotice,
        });
        return toUtf8(xml);
    }

    if (format === 'xlsx') {
        const mod = await import('@nowline/export-xlsx');
        const bytes = await mod.exportXlsx(exportInputs, { generated: inputs.today });
        return bytes;
    }

    if (format === 'pptx') {
        const mod = await import('@nowline/export-pptx');
        const area = mod.slideGeometry({ pageSize: inputs.pageSize, margin: inputs.margin });
        if (!area && stages.length > 1) throw contentSizedWindowsError();
        const paged = area ? planPagedExport(stages, inputs, 'pptx', area) : null;
        const svgs = paged ? await windowSvgs(paged) : [await portableSvg()];
        return mod.exportPptx(exportInputs, svgs.length === 1 ? svgs[0] : svgs, {
            pagedScale: paged?.scale,
            pageSize: inputs.pageSize,
            margin: inputs.margin,
            generated: inputs.today,
            onWarning: inputs.onNotice,
        });
    }

    if (format === 'png') {
        // The portable render still runs first: its warnings reach
        // `onWarning` (or throw under strict) before any raster work.
        await portableSvg();
        if (!inputs.fonts) {
            throw new TypeError('@nowline/export: inputs.fonts is required for png format.');
        }
        const wasmBytes = await host.loadWasm();
        const pngMod = await import('@nowline/export-png');
        await pngMod.initPngWasm(wasmBytes);
        // Raster with the pinned bundled family so the SVG resvg rasterizes
        // names exactly the embedded font (matches the live preview).
        const svg = await rasterSvg(inputs.fonts);
        const bytes = await pngMod.exportPng(exportInputs, svg, {
            scale: inputs.pngScale ?? pngMod.DEFAULT_PNG_SCALE,
            fonts: inputs.fonts,
            // `exportPng` paints its own background under the SVG, so `none`
            // has to say so there too.
            ...(inputs.background === 'none' ? { background: 'transparent' } : {}),
        });
        return bytes;
    }

    if (format === 'pdf') {
        // The portable render of each window runs first, as for png: its warnings
        // reach `onWarning` (or throw under strict) before any raster work.
        for (const staged of stages) await renderStaged(staged, inputs, assetResolver);
        if (!inputs.fonts) {
            throw new TypeError('@nowline/export: inputs.fonts is required for pdf format.');
        }
        const mod = await import('@nowline/export-pdf');
        // Same pinned-family raster SVG as PNG so PDF text names the embedded
        // font explicitly and stays consistent with preview + PNG.
        const pageOptions = {
            pageSize: inputs.pageSize,
            orientation: inputs.orientation,
            margin: inputs.margin,
        };
        let paged: PagedExportPlan | null = null;
        // Several windows are always paged: each makes at least one page. A PDF that
        // may not split (`pages: 1`) keeps each window to one page.
        if (inputs.pages === 'auto' || stages.length > 1) {
            const area = mod.pdfPageGeometry(stage.model, pageOptions);
            if (area.page.isContentSized) {
                if (stages.length > 1) throw contentSizedWindowsError();
            } else {
                paged = planPagedExport(stages, inputs, 'pdf', area, inputs.pages === 'auto');
            }
        }
        const svgs = paged
            ? await windowSvgs(paged, pinnedFamilies(inputs.fonts))
            : [await rasterSvg(inputs.fonts)];
        const bytes = await mod.exportPdf(exportInputs, svgs.length === 1 ? svgs[0] : svgs, {
            ...pageOptions,
            fonts: inputs.fonts,
            pagedScale: paged?.scale,
        });
        return bytes;
    }

    throw new Error(`@nowline/export: unsupported format "${format as string}".`);
}

function contentSizedWindowsError(): TypeError {
    return new TypeError(
        '@nowline/export: a content-sized page holds one window; give several windows a page size.',
    );
}

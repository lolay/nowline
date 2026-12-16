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
    createNowlineServices,
    type IncludePolicy,
    type NowlineFile,
    type NowlineServices,
    type RawDiagnostic,
    type ResolveDiagnostic,
    serializeToJson,
} from '@nowline/core';
import {
    type ExportInputs,
    isMinTextSize,
    MIN_TEXT_SIZE_RANGE_PT,
    type PagedFormat,
    planPages,
    type ResolvedFontPair,
} from '@nowline/export-core';
import {
    type CutoffBeforeStartError,
    type NonWorkingDisplay,
    type PagePlan,
    type PositionedRoadmap,
    type PositionedTrackChild,
    paginate,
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
 * The formats that draw the chart, so the ones `RenderInputs.until` applies
 * to (specs/render-cutoff.md D5). The others carry the schedule or the
 * source, not a view, and refuse it.
 */
export const UNTIL_FORMATS: readonly ExportFormat[] = ['svg', 'png', 'pdf', 'pptx', 'html'];

/** The cutoff-before-start error as a sentence without a lead: each surface adds its own. */
export function describeCutoffBeforeStart(err: CutoffBeforeStartError): string {
    return `--until ${isoDay(err.until)} is before the roadmap's start, ${isoDay(err.start)}`;
}

function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/** `svg, png, pdf, pptx and html`: the drawn formats as prose. */
function untilFormatList(): string {
    return `${UNTIL_FORMATS.slice(0, -1).join(', ')} and ${UNTIL_FORMATS[UNTIL_FORMATS.length - 1]}`;
}

/** `--until` is for the drawn formats; `format` isn't one. */
export function untilFormatMessage(format: string): string {
    return `--until applies to ${untilFormatList()}, not ${format}.`;
}

function checkUntilFormat(format: ExportFormat, inputs: RenderInputs): void {
    if (inputs.until !== undefined && !UNTIL_FORMATS.includes(format)) {
        throw new TypeError(`@nowline/export: ${untilFormatMessage(format)}`);
    }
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
     * ({@link UNTIL_FORMATS}); the others throw. A date before the roadmap's
     * start throws `CutoffBeforeStartError`.
     */
    until?: Date;
    /** Drop `<a>` links from the rendered SVG. */
    noLinks?: boolean;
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
}

const STAGE_LAYOUT_KEYS = ['theme', 'today', 'width', 'locale', 'nonWorking', 'until'] as const;

function sameLayoutValue(a: StageLayout[keyof StageLayout], b: unknown): boolean {
    if (a instanceof Date || b instanceof Date) {
        return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
    }
    return a === b;
}

/** A stage laid out with other options would export a different chart than `inputs` asks for. */
function checkStageMatches(stage: StagedRoadmap, inputs: RenderInputs): void {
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
    return stageRoadmap({
        source,
        sourcePath: inputs.sourcePath,
        services: options.services ?? getExportServices(),
        readSource: host.readSource.bind(host),
        assetResolver: hostAssetResolver(host),
        document: options.document,
        layout: inputs,
        includePolicy: options.includePolicy,
    });
}

/**
 * Map a stage result to the kernel's contract: validation and include errors
 * throw, routed warnings reach `onResolveDiagnostics`, and logo warnings
 * reach `onWarning` (or throw under `strict`). Returns the staged roadmap.
 */
export function acceptStagedRoadmap(stage: StageResult, inputs: RenderInputs): StagedRoadmap {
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
    const notice = cutsEverythingNotice(stage);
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

/**
 * The notice for a cutoff on or after the roadmap's start but before every
 * item's start, which leaves only the axis and the lanes
 * (specs/render-cutoff.md D6); undefined otherwise. Layout doesn't report it,
 * so it is derived from the cut model: a cut, and no item drawn, for a roadmap
 * that has items. It is a notice, not a warning, so `strict` leaves it alone.
 */
export function cutsEverythingNotice(stage: StagedRoadmap): string | undefined {
    const cut = stage.model.cut?.right;
    if (!cut || stage.schedule.items.size === 0) return undefined;
    if (hasItemInLanes(stage.model.swimlanes)) return undefined;
    if (stage.model.includes.some((region) => hasItemInLanes(region.nestedSwimlanes))) {
        return undefined;
    }
    return `--until ${isoDay(cut.date)} is before every item's start; only the axis and lanes are drawn.`;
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

/**
 * Choose the pages of a paged export (D6): `planPages` picks the scale and
 * whether to split, `paginate` cuts the model. Its notices reach `onNotice`.
 * Null: one page, exactly as a single-page export.
 */
function planPagedExport(
    stage: StagedRoadmap,
    inputs: RenderInputs,
    format: PagedFormat,
    area: PrintableArea,
): { scale: number; plan: PagePlan } | null {
    const model = stage.model;
    const result = planPages({
        format,
        contentWidthPx: model.width,
        contentHeightPx: model.height,
        printableWidthPt: area.printableWidthPt,
        printableHeightPt: area.printableHeightPt,
        ptPerPx: format === 'pdf' ? 1 : 0.75,
        maxScale: format === 'pdf' ? 1 : undefined,
        split: true,
        floorPt: inputs.minTextSize,
        // The scale search counts with the footnote panel as one block, so the
        // footnotes never move the text size (m4.20 D7); the flow below only
        // places entries once the scale is chosen.
        countPages: (pageHeightPx) =>
            paginate(model, { pageHeightPx, locale: inputs.locale, footnotes: 'block' }).pages
                .length,
    });
    for (const notice of result.notices) inputs.onNotice?.(notice);
    if (!result.split) return null;
    const plan = paginate(model, { pageHeightPx: result.pageHeightPx, locale: inputs.locale });
    if (plan.pages.length < 2) return null;
    for (const notice of plan.notices) inputs.onNotice?.(`${format}: ${notice}`);
    return { scale: result.scale, plan };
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
 */
export async function exportDocument(
    source: string,
    format: ExportFormat,
    inputs: RenderInputs,
    host: HostEnv,
): Promise<Uint8Array> {
    if (typeof source !== 'string') {
        throw new TypeError('@nowline/export: source must be a string.');
    }
    checkHostAndInputs(host, inputs);
    checkUntilFormat(format, inputs);
    const stage = await stageDocument(source, inputs, host);
    return exportStaged(stage, format, inputs, host);
}

/**
 * Export a roadmap the caller already staged with `stageRoadmap`, so a
 * surface that stages once (for diagnostics or layout insights) does not
 * parse and lay out again. The stage must have been laid out with the same
 * theme, today, width, locale and non-working display as `inputs`; a
 * mismatch throws. The caller owns the stage's own errors and warnings
 * (`exportDocument` maps them to the kernel's contract first); this applies
 * `noLinks`, `strict` and `onWarning` to the render only.
 *
 * The SVG is rendered only for the formats that use it (svg, html, pptx, png, pdf).
 */
export async function exportStaged(
    stage: StagedRoadmap,
    format: ExportFormat,
    inputs: RenderInputs,
    host: HostEnv,
): Promise<Uint8Array> {
    checkHostAndInputs(host, inputs);
    checkUntilFormat(format, inputs);
    checkStageMatches(stage, inputs);

    const assetResolver = hostAssetResolver(host);
    const portableSvg = (): Promise<string> => renderStaged(stage, inputs, assetResolver);
    const rasterSvg = (fonts: ResolvedFontPair): Promise<string> =>
        renderStaged(stage, inputs, assetResolver, pinnedFamilies(fonts));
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
        const paged = area ? planPagedExport(stage, inputs, 'pptx', area) : null;
        const svgs = paged
            ? await renderStagedPages(stage, inputs, assetResolver, undefined, paged.plan)
            : [await portableSvg()];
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
        });
        return bytes;
    }

    if (format === 'pdf') {
        await portableSvg();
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
        let paged: { scale: number; plan: PagePlan } | null = null;
        if (inputs.pages === 'auto') {
            const area = mod.pdfPageGeometry(stage.model, pageOptions);
            if (!area.page.isContentSized) paged = planPagedExport(stage, inputs, 'pdf', area);
        }
        const svgs = paged
            ? await renderStagedPages(
                  stage,
                  inputs,
                  assetResolver,
                  pinnedFamilies(inputs.fonts),
                  paged.plan,
              )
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

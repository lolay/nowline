// Browser-safe render pipeline shared by every browser surface that
// needs to turn `.nowline` source into SVG. Consolidates two prior
// implementations:
//
//  - `packages/embed/src/pipeline.ts` (single-file, no Node, throws on
//    error, fires a console.warn the first time an include is skipped).
//  - `packages/vscode-extension/src/preview/render-pipeline.ts` (full
//    options matrix incl. Node-backed include resolver + asset resolver,
//    returns a discriminated union instead of throwing).
//
// The seam between them is dependency injection. Callers that have
// access to a filesystem (VS Code, future Node browsers) supply a
// `readFile` callback and an `assetResolver`; callers that don't (embed,
// Free SPA) omit both, get the noop include reader, and receive a
// `SkippedInclude` callback when an `include` directive is encountered.
//
// The package itself imports zero `node:*` modules so the embed esbuild
// bundle stays free of any Node literal even before tree-shaking.

import {
    buildTransientDocument,
    collectDocumentDiagnostics,
    createNowlineServices,
    isRoutedResolveDiagnostic,
    type NowlineFile,
    type NowlineServices,
    type RawDiagnostic,
} from '@nowline/core';
import {
    CutoffBeforeStartError,
    collectLayoutInsights,
    type NonWorkingDisplay,
    type NormalizedZone,
    normalizeZone,
    resolveToday,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
    type ThemeName,
    TimezoneError,
} from '@nowline/layout';
import { type AssetResolver, type FontFamilies, renderSvg, stageRoadmap } from '@nowline/renderer';
import { type LangiumDocument, URI } from 'langium';
import {
    type DiagnosticRow,
    fromLangiumDiagnostic,
    fromLayoutInsight,
    fromLexerError,
    fromParserError,
    fromRenderWarning,
    fromResolveDiagnostic,
} from './diagnostic-row.js';
import {
    isNoOpIncludeDiagnosticMessage,
    noOpIncludeReadFile,
    type SkippedInclude,
} from './no-op-include-resolver.js';

/**
 * Synthetic path stamped on diagnostics that have no real source file
 * (the embed renders strings, not files). Consumers can re-key it to
 * a more user-meaningful label by setting `filePath`.
 */
export const DEFAULT_SYNTHETIC_PATH = '/browser-source.nowline';

export type DiagnosticLevel = 'error' | 'warning' | 'info';

const SEVERITY_RANK: Record<DiagnosticRow['severity'], number> = {
    error: 3,
    warning: 2,
    info: 1,
};

const LEVEL_RANK: Record<DiagnosticLevel, number> = {
    error: 3,
    warning: 2,
    info: 1,
};

export function severityMeetsDiagnosticLevel(
    severity: DiagnosticRow['severity'],
    level: DiagnosticLevel,
): boolean {
    return SEVERITY_RANK[severity] >= LEVEL_RANK[level];
}

export interface ParseOptions {
    /**
     * Absolute path (or synthetic path) used to seed include resolution
     * and tag parse/validation diagnostics. Defaults to a synthetic
     * `/browser-source.nowline` so embedded blocks have a stable label.
     */
    filePath?: string;
    /**
     * Callback that resolves an `include "..."` directive to file
     * contents. When omitted, falls back to `noOpIncludeReadFile`
     * (every include is skipped and surfaced via `onSkippedInclude`).
     * VS Code passes a Node `fs.readFile` shim; the embed passes
     * nothing.
     */
    readFile?: (absPath: string) => Promise<string>;
    /**
     * Fires once per skipped include when the noop reader rejects it.
     * Use this to surface a single page-level warning without coupling
     * the pipeline to `console.warn`.
     */
    onSkippedInclude?: (info: SkippedInclude) => void;
    /**
     * Minimum diagnostic severity to surface from layout insights on a
     * successful render. Defaults to `error` (layout insights hidden).
     */
    diagnosticLevel?: DiagnosticLevel;
}

export interface ParseResult {
    ast: NowlineFile;
    diagnostics: DiagnosticRow[];
}

export interface RenderOptions extends ParseOptions {
    theme?: ThemeName;
    /**
     * "Today" override threaded into the layout engine.
     *
     * - `Date`   — explicit UTC-midnight date; drawn as-is.
     * - `string` — raw `--now` string (YYYY-MM-DD or ISO 8601 instant);
     *              resolved via `resolveToday`. An embedded Z or ±offset wins
     *              over `timezone`.
     * - `null`   — suppress the now-line entirely (mirrors `--now -`).
     * - `undefined` — default to the local civil date (or `timezone` if set).
     */
    today?: Date | string | null;
    /**
     * Timezone for the clock-based "today" default. Only consulted when
     * `today` is `undefined`. Accepts `"local"` (default), `"UTC"`, ISO 8601
     * offsets (`"Z"`, `"+05:30"`), or IANA names (`"America/Los_Angeles"`).
     * Ignored when `today` carries an explicit date or embedded ISO offset.
     * Throws `TimezoneError` for unrecognised values.
     */
    timezone?: string;
    /** BCP-47 locale forwarded to the layout engine for axis labels. */
    locale?: string;
    /** Best-effort maximum canvas width in px. Unset fits the content. */
    width?: number;
    /**
     * How a calendar's non-working days appear: `hide` collapses them,
     * `show` draws them as shaded bands. Wins over the file's
     * `default roadmap non-working:` key; leave it undefined to let the key
     * apply, then `hide`.
     */
    nonWorking?: NonWorkingDisplay;
    /**
     * Start the render at this date (UTC midnight; inclusive: the first day
     * drawn). The whole roadmap is scheduled and laid out, then what lies
     * wholly before it is left out and what crosses it is clipped
     * (specs/render-from.md). A date after the roadmap's end or after `until`
     * returns a `start-bound-after-end` or `start-bound-after-cutoff` error
     * row; on or before the roadmap's start it changes nothing. The embed's
     * `initialize()` does not offer it; the VS Code preview passes it.
     */
    from?: Date;
    /**
     * Stop the render at this date (UTC midnight; inclusive: the last day
     * drawn). The whole roadmap is scheduled and laid out, then what falls
     * past it is left out and what crosses it is clipped
     * (specs/render-cutoff.md). A date before the roadmap's start returns a
     * `cutoff-before-start` error row. The embed's `initialize()` does not
     * offer it; the VS Code preview passes it.
     */
    until?: Date;
    /**
     * Override the deterministic id prefix used for in-SVG `<style>`
     * scoping. Multi-block surfaces (auto-scan) supply a fresh prefix
     * per block so two roadmaps cannot bleed styles into each other.
     */
    idPrefix?: string;
    /** Inverse of the CLI's `--no-links`. When false, link icons are dropped. */
    showLinks?: boolean;
    /** Promote renderer warnings to errors in the diagnostic table. */
    strict?: boolean;
    /**
     * Asset resolver invoked by the renderer for image references
     * (`icon:` declarations, etc.). When omitted, image assets are
     * silently dropped — match the embed's "no filesystem" posture.
     */
    assetResolver?: AssetResolver;
    /**
     * Override per-role `font-family` strings. Defaults to the portable
     * `FONT_STACK`. The VS Code preview passes a pinned bundled family
     * (paired with an injected `@font-face`) so preview == raster export.
     */
    fontFamilies?: FontFamilies;
}

export type RenderResult =
    | { kind: 'svg'; svg: string; warnings: DiagnosticRow[] }
    | { kind: 'diagnostics'; diagnostics: DiagnosticRow[] };

interface CachedServices {
    shared: ReturnType<typeof createNowlineServices>['shared'];
    Nowline: NowlineServices;
}

let cachedServices: CachedServices | undefined;
let docCounter = 0;

function getServices(): CachedServices {
    if (!cachedServices) cachedServices = createNowlineServices();
    return cachedServices;
}

function freshUri(): URI {
    // Each render mints a fresh URI; reusing one would let Langium's
    // DocumentBuilder mutate the prior document under us.
    return URI.parse(`memory:///nowline-browser-${++docCounter}.nowline`);
}

/**
 * Parse + validate the source. Returns the AST plus any diagnostics
 * normalized to the shared {@link DiagnosticRow} shape. Does not run
 * include resolution, layout, or rendering — useful for editor
 * experiences that want diagnostics without paying the render cost.
 */
export async function parseSource(
    source: string,
    options: ParseOptions = {},
): Promise<ParseResult> {
    const filePath = options.filePath ?? DEFAULT_SYNTHETIC_PATH;
    const doc = await buildTransientDocument(getServices().shared, source, freshUri());
    return { ast: doc.parseResult.value, diagnostics: documentRows(doc, filePath) };
}

/**
 * Parse and validation diagnostics of a built document as rows.
 * collectDocumentDiagnostics owns the de-dup: Langium re-folds lexer +
 * parser errors into doc.diagnostics, so the shared collector skips those
 * copies and we map each origin to a row here.
 */
function documentRows(doc: LangiumDocument<NowlineFile>, filePath: string): DiagnosticRow[] {
    return rawRows(collectDocumentDiagnostics(doc), filePath);
}

function rawRows(raws: readonly RawDiagnostic[], filePath: string): DiagnosticRow[] {
    return raws.map((raw) => {
        if (raw.origin === 'lexer') return fromLexerError(raw.error, filePath);
        if (raw.origin === 'parser') return fromParserError(raw.error, filePath);
        return fromLangiumDiagnostic(raw.diagnostic, filePath);
    });
}

/**
 * The diagnostic code for a window layout refused: a cutoff before the
 * roadmap's start, a start bound after its end, or one after the cutoff.
 * `undefined` for any other error, which the caller rethrows.
 */
function windowErrorCode(err: unknown): string | undefined {
    if (err instanceof CutoffBeforeStartError) return 'cutoff-before-start';
    if (err instanceof StartBoundAfterEndError) return 'start-bound-after-end';
    if (err instanceof StartBoundAfterCutoffError) return 'start-bound-after-cutoff';
    return undefined;
}

/**
 * Run the full pipeline (parse + validate + resolveIncludes + layout
 * + render) and return either the SVG or a list of diagnostics. The
 * `RenderResult` discriminated union mirrors the CLI's success/failure
 * split so callers can render either path without try/catch plumbing.
 */
export async function renderSource(
    source: string,
    options: RenderOptions = {},
): Promise<RenderResult> {
    const filePath = options.filePath ?? DEFAULT_SYNTHETIC_PATH;
    const services = getServices();

    // A bad timezone is reported after validation and include errors, as it
    // always was: stage with no now-line, then return the timezone row only
    // if the roadmap staged.
    let zone: NormalizedZone | undefined;
    let zoneError: TimezoneError | undefined;
    if (options.timezone) {
        try {
            zone = normalizeZone(options.timezone);
        } catch (err) {
            if (!(err instanceof TimezoneError)) throw err;
            zoneError = err;
        }
    }
    // Pass today as-is: null suppresses the now-line, undefined defaults to
    // local today (or zone), a string is parsed, a Date is used directly.
    const today = zoneError ? undefined : resolveToday({ now: options.today, zone });

    let stage: Awaited<ReturnType<typeof stageRoadmap>>;
    try {
        stage = await stageRoadmap({
            source,
            sourcePath: filePath,
            services,
            readSource: options.readFile ?? noOpIncludeReadFile,
            assetResolver: options.assetResolver,
            // The no-op reader's skipped includes are not errors in single-file
            // mode: they are reported through `onSkippedInclude` instead.
            isToleratedIncludeError: (d) => isNoOpIncludeDiagnosticMessage(d.message),
            layout: {
                theme: options.theme,
                today,
                locale: options.locale,
                width: options.width,
                nonWorking: options.nonWorking,
                from: options.from,
                until: options.until,
            },
        });
    } catch (err) {
        const code = windowErrorCode(err);
        if (!code) throw err;
        return {
            kind: 'diagnostics',
            diagnostics: [
                {
                    severity: 'error',
                    code,
                    message: (err as Error).message,
                    file: filePath,
                    line: 1,
                    column: 1,
                },
            ],
        };
    }
    if (stage.kind === 'invalid') {
        return { kind: 'diagnostics', diagnostics: rawRows(stage.diagnostics, filePath) };
    }

    // An uncoded include error takes precedence: when one is reported, the
    // routed (wave-rule) diagnostics are dropped (specs/waves.md §6.1).
    const hasLegacyError = stage.kind === 'include-error' && stage.legacy !== undefined;
    const rows: DiagnosticRow[] = documentRows(stage.document, filePath);
    for (const diag of stage.resolved.diagnostics) {
        if (diag.severity === 'error' && isNoOpIncludeDiagnosticMessage(diag.message)) {
            options.onSkippedInclude?.({
                sourcePath: diag.sourcePath,
                message: diag.message,
            });
            continue;
        }
        if (hasLegacyError && isRoutedResolveDiagnostic(diag)) continue;
        rows.push(fromResolveDiagnostic(diag));
    }
    if (stage.kind === 'include-error' || rows.some((r) => r.severity === 'error')) {
        return { kind: 'diagnostics', diagnostics: rows };
    }

    if (zoneError) {
        // Surface timezone errors as a diagnostic row rather than throwing
        // so the caller gets a structured result instead of an uncaught error.
        return {
            kind: 'diagnostics',
            diagnostics: [
                {
                    severity: 'error' as const,
                    code: 'invalid-timezone',
                    message: zoneError.message,
                    file: filePath,
                    line: 1,
                    column: 1,
                },
            ],
        };
    }

    // Renderer warnings, starting with the logo load: a failed load lays out
    // as if no logo were declared and reports like any render warning.
    const warnMessages: string[] = [...stage.warnings];
    const { logo, model } = stage;

    const diagnosticLevel = options.diagnosticLevel ?? 'error';
    // Filtered once below as part of the combined `warnings` array.
    const layoutInsightRows = collectLayoutInsights(model, {
        today: today ?? undefined,
        locale: options.locale ?? 'en-US',
    }).map((insight) => fromLayoutInsight(insight, filePath));

    const showLinks = options.showLinks !== false;
    const strict = options.strict === true;

    const svg = await renderSvg(model, {
        idPrefix: options.idPrefix,
        assetResolver: options.assetResolver,
        logo,
        noLinks: !showLinks,
        strict,
        warn: (msg) => warnMessages.push(msg),
        fontFamilies: options.fontFamilies,
    });

    const warnings = [
        ...layoutInsightRows,
        ...warnMessages.map((m) => fromRenderWarning(m, filePath, strict ? 'error' : 'warning')),
    ].filter((row) => severityMeetsDiagnosticLevel(row.severity, diagnosticLevel));
    if (strict && warnings.length > 0) {
        return { kind: 'diagnostics', diagnostics: [...rows, ...warnings] };
    }

    return { kind: 'svg', svg, warnings };
}

/**
 * Test-only escape hatch. Resets cached Langium services and the
 * URI counter between cases so a `parseSource` failure in one test
 * doesn't poison the next one's document builder.
 */
/** The pipeline's cached Langium services, for leak tests. */
export function __browserPipelineServicesForTests(): CachedServices {
    return getServices();
}

export function __resetBrowserPipelineForTests(): void {
    cachedServices = undefined;
    docCounter = 0;
}

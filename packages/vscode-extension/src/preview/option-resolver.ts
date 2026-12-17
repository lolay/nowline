import * as path from 'node:path';
import type { DiagnosticRow } from '@nowline/browser';
import {
    ASSET_ROOT_SPEC,
    FROM_SPEC,
    type NowlineRc,
    type OptionError,
    type OptionLayer,
    type OptionSpec,
    rcLayer,
    resolveOptions,
    SURFACE_OPTION_SPECS,
    UNTIL_SPEC,
} from '@nowline/config';
import { parseIsoDate } from '@nowline/core/internal';
import {
    type NonWorkingDisplay,
    type NormalizedZone,
    normalizeThemeName,
    normalizeZone,
    resolveToday,
    type ThemeName,
} from '@nowline/layout';
import type { PreviewSettings, ToolbarOverrides, ViewOptionsPayload } from './preview-panel.js';
import type { RenderOutcome } from './render-pipeline.js';

/**
 * Render-affecting options after the precedence chain has been
 * collapsed. Mirrors `RenderInputs` minus the per-document fields
 * (`text` / `fsPath`) — callers stitch those in.
 */
export interface ResolvedRenderOptions {
    theme: ThemeName;
    /**
     * Resolved now-line anchor: an explicit UTC-midnight `Date` to draw the
     * now-line, or `null` to suppress it. Never `undefined` — the default
     * (`'auto'`) resolves to today's date so the preview shows a now-line out
     * of the box, matching the CLI and the rasterized export.
     */
    today: Date | null;
    locale: string | undefined;
    width: number | undefined;
    /**
     * The render-time non-working display, or `undefined` to let the file's
     * `default roadmap non-working:` key apply (then `hide`). Never carries
     * `'file'`.
     */
    nonWorking: NonWorkingDisplay | undefined;
    /**
     * The first day the preview and the drawn exports show (UTC midnight,
     * inclusive): the toolbar's From, else `nowline.preview.from` over the
     * config file's `from:`; `undefined` starts at the roadmap's own start
     * (specs/render-from.md).
     */
    from: Date | undefined;
    /**
     * The last day the preview and the drawn exports show (UTC midnight,
     * inclusive): the toolbar's Until, else `nowline.preview.until` over the
     * config file's `until:`; `undefined` shows the whole roadmap
     * (specs/render-cutoff.md).
     */
    until: Date | undefined;
    /**
     * Set when the reader cleared From (or Until) in the toolbar, so the window
     * on screen has no such bound. The in-process export honours it by passing
     * no bound; an external CLI would read the config file's own `from:` again,
     * so its arguments say `--from -` (specs/render-from.md D10: what you see is
     * what you export).
     */
    fromCleared?: true;
    untilCleared?: true;
    /**
     * Where `from` and `until` came from when they are set and the reader did
     * not pick them in the toolbar: the `nowline.preview.*` setting or the
     * config file. The preview names it in a window warning, so the reader
     * knows which value to fix.
     */
    fromSource?: 'setting' | 'config';
    untilSource?: 'setting' | 'config';
    showLinks: boolean;
    strict: boolean;
    assetRoot: string | undefined;
    /**
     * Options whose value was rejected and replaced by the default, as rows
     * for the preview's diagnostic table (specs/surface-options.md §7,
     * decision 4). `width`, `from` and `until`; a theme from the config file that the
     * schema rejects is still ignored without a row.
     */
    problems: DiagnosticRow[];
}

export interface ResolveContext {
    settings: PreviewSettings;
    rc: NowlineRc;
    /** `vscode.env.language`. Stand-in for the CLI's `LC_*`/`LANG` env vars. */
    vscodeLanguage: string | undefined;
    /** VS Code color theme (so `theme: 'auto'` can pick light/dark). */
    isDarkTheme: boolean;
    /** Per-panel toolbar overrides; not persisted. */
    toolbarOverrides?: ToolbarOverrides;
    /** The config file `rc` came from, so a bad value's row can open it. */
    rcPath?: string;
    /**
     * What a relative path in the config file resolves against: the
     * directory holding its `.config` directory (`FoundConfig.root`).
     */
    configRoot?: string;
}

// The options the preview reads through the shared schema, so a value reads
// the same here as in `nowline <file>`. A theme the schema rejects is ignored
// (the chain moves on to the editor theme); a bad width is reported (below).
const SCHEMA_SPECS = {
    theme: SURFACE_OPTION_SPECS.theme,
    width: SURFACE_OPTION_SPECS.width,
    // `null` is the parsed `-`: no bound even where the config file sets one.
    from: FROM_SPEC as OptionSpec<Date | null>,
    until: UNTIL_SPEC as OptionSpec<Date | null>,
    assetRoot: ASSET_ROOT_SPEC,
};
type SchemaKey = keyof typeof SCHEMA_SPECS;

/**
 * What the preview does instead of a rejected value. A rejected `until` shows
 * the whole roadmap only when no start bound is in effect: with one, the
 * preview still starts there and ends at the roadmap's end.
 */
function problemFallback(key: SchemaKey, startBoundInEffect: boolean): string {
    switch (key) {
        case 'width':
            return 'The preview fits its content instead.';
        case 'from':
            return "The preview starts at the roadmap's start instead.";
        case 'until':
            return startBoundInEffect
                ? "The preview ends at the roadmap's end instead."
                : 'The preview shows the whole roadmap instead.';
        default:
            return '';
    }
}

/**
 * The width, from and until settings as a layer. `0` is the width's "unset" (its
 * default) and an empty string the from's and until's, so each is left out and
 * the rc value can apply; any other value goes through the schema's rule, so `100`
 * is an error rather than a silent ignore.
 */
function settingLayer(settings: PreviewSettings): OptionLayer<SchemaKey> {
    return {
        source: (key) => ({ kind: 'setting', name: `nowline.preview.${key}` }),
        values: {
            width: settings.width === 0 ? undefined : settings.width,
            from: settings.from.trim() === '' ? undefined : settings.from.trim(),
            until: settings.until.trim() === '' ? undefined : settings.until.trim(),
        },
    };
}

/** A row for the diagnostic table; the preview still renders, so it is a warning. */
function problemRow(
    error: OptionError<SchemaKey>,
    rcPath: string | undefined,
    startBoundInEffect: boolean,
): DiagnosticRow {
    const name =
        error.source.kind === 'rc' ? `config ${error.key}` : `nowline.preview.${error.key}`;
    return {
        severity: 'warning',
        code: 'invalid-option',
        message:
            `Invalid ${name} "${String(error.raw)}": ${error.detail}. ${problemFallback(error.key, startBoundInEffect)}`.trimEnd(),
        // A bad config value opens the config file; a setting has no file to open.
        file: error.source.kind === 'rc' ? (rcPath ?? '') : '',
        line: 1,
        column: 1,
    };
}

/**
 * Put option problems in front of an outcome's own rows. A rendered diagram
 * carries them as warnings, which the shell shows without dimming it.
 */
export function withOptionProblems(
    outcome: RenderOutcome,
    problems: DiagnosticRow[],
): RenderOutcome {
    if (problems.length === 0) return outcome;
    if (outcome.kind === 'svg') return { ...outcome, warnings: problems };
    return { kind: 'diagnostics', rows: [...problems, ...outcome.rows] };
}

/**
 * Collapse the resolution chain (toolbar > settings > rc > env > defaults)
 * into a single bag the renderer can consume. Pure function so the panel
 * stays trivially testable. The export paths use the same result: an open
 * preview's last one, or a fresh call when none is open.
 */
export function resolvePreviewOptions(ctx: ResolveContext): ResolvedRenderOptions {
    const { values, errors } = resolveOptions(SCHEMA_SPECS, [
        settingLayer(ctx.settings),
        rcLayer(ctx.rc, SCHEMA_SPECS),
    ]);
    const from = toolbarBound(ctx.toolbarOverrides?.from, values.from);
    const until = toolbarBound(ctx.toolbarOverrides?.until, values.until);
    const fromSource = boundSource(ctx, 'from', values.from);
    const untilSource = boundSource(ctx, 'until', values.until);
    return {
        theme: resolveTheme(ctx, values.theme),
        today: resolveTodayForPreview(ctx),
        locale: resolveLocale(ctx),
        width: values.width,
        nonWorking: resolveNonWorkingDisplay(
            ctx.toolbarOverrides?.nonWorking,
            ctx.settings.nonWorking,
        ),
        // The toolbar's From and Until win over the settings and the config file;
        // `null` is the reader's Clear (no bound), not "no override".
        from,
        until,
        ...(ctx.toolbarOverrides?.from === null ? { fromCleared: true as const } : {}),
        ...(ctx.toolbarOverrides?.until === null ? { untilCleared: true as const } : {}),
        ...(from && ctx.toolbarOverrides?.from === undefined && fromSource ? { fromSource } : {}),
        ...(until && ctx.toolbarOverrides?.until === undefined && untilSource
            ? { untilSource }
            : {}),
        showLinks: resolveShowLinks(ctx),
        strict: ctx.settings.strict,
        assetRoot: resolveAssetRoot(ctx, values.assetRoot),
        problems: errors
            .filter(
                (error) => error.key === 'width' || error.key === 'from' || error.key === 'until',
            )
            .map((error) => problemRow(error, ctx.rcPath, from !== undefined)),
    };
}

/** Which layer a bound's value came from: the setting when it is set, else the config file. */
function boundSource(
    ctx: ResolveContext,
    key: 'from' | 'until',
    value: Date | null | undefined,
): 'setting' | 'config' | undefined {
    if (!value) return undefined;
    return ctx.settings[key].trim() === '' ? 'config' : 'setting';
}

/** The toolbar's bound over the baseline: absent defers, `null` clears. */
function toolbarBound(
    override: Date | null | undefined,
    baseline: Date | null | undefined,
): Date | undefined {
    if (override !== undefined) return override ?? undefined;
    return baseline ?? undefined;
}

/**
 * The window the toolbar's From and Until rows show before the reader chooses:
 * `nowline.preview.from` and `until` over the config file's `from:` and
 * `until:`, as `YYYY-MM-DD` or `null` for no bound. It ignores the toolbar's own
 * override, so Reset returns to it.
 */
export function resolveWindowBaseline(ctx: ResolveContext): {
    from: string | null;
    until: string | null;
} {
    const { values } = resolveOptions(SCHEMA_SPECS, [
        settingLayer(ctx.settings),
        rcLayer(ctx.rc, SCHEMA_SPECS),
    ]);
    const iso = (date: Date | null | undefined): string | null =>
        date ? date.toISOString().slice(0, 10) : null;
    return { from: iso(values.from), until: iso(values.until) };
}

function resolveTheme(ctx: ResolveContext, rcTheme: ThemeName | undefined): ThemeName {
    const override = ctx.toolbarOverrides?.theme;
    const setting = override ?? ctx.settings.theme;
    // An explicit Theme token (light / dark / grayscale; `greyscale` accepted
    // as an alias) wins outright. `auto` and any unrecognized token fall
    // through to the rc override, then the active VS Code Mode (chrome).
    if (setting && setting !== 'auto') {
        const explicit = normalizeThemeName(setting);
        if (explicit) return explicit;
    }
    if (rcTheme) return rcTheme;
    return ctx.isDarkTheme ? 'dark' : 'light';
}

/** Resolve the now-line anchor for a render. Thin wrapper over {@link resolveTodayAnchor}. */
function resolveTodayForPreview(ctx: ResolveContext): Date | null {
    return resolveTodayAnchor(ctx.toolbarOverrides?.now, ctx.settings.now, ctx.settings.timezone);
}

/**
 * Resolve the now-line anchor from the toolbar override + persistent setting.
 *
 * Precedence:
 *  - toolbar override wins (`'today'` / `'hide'` / pinned Date)
 *  - then setting (`'auto'` / `'none'` / YYYY-MM-DD or ISO 8601)
 *  - default (`'auto'` / empty / unparseable) = today's local civil date
 *    (or the zone from `settingTimezone` if set)
 *
 * Returns an explicit `Date` to draw the now-line, or `null` to suppress it
 * (mirrors the CLI's `--now -`). Never returns `undefined`: the browser
 * pipeline treats `undefined` as "no anchor" and the layout then omits the
 * now-line, so the default must be a concrete date for the line to appear —
 * matching the CLI default and the rasterized export.
 */
export function resolveTodayAnchor(
    nowOverride: ToolbarOverrides['now'],
    settingNow: string,
    settingTimezone?: string,
): Date | null {
    if (nowOverride !== undefined) {
        if (nowOverride === 'today') {
            // 'today' toolbar override: use local civil date (or setting zone).
            return resolveTodayWithZone(undefined, settingTimezone) ?? null;
        }
        if (nowOverride === 'hide') return null;
        return nowOverride; // pinned Date
    }
    if (settingNow === 'auto' || settingNow === '') {
        return resolveTodayWithZone(undefined, settingTimezone) ?? null;
    }
    if (settingNow === 'none') return null;
    // Pinned date string (YYYY-MM-DD or ISO 8601): pass to resolveToday.
    return (
        resolveTodayWithZone(settingNow, settingTimezone) ??
        resolveTodayWithZone(undefined, settingTimezone) ??
        null
    );
}

/**
 * Read the toolbar's `now` from a webview message: `'today'`, `'hide'`, or a
 * pinned `YYYY-MM-DD`. A date that names no real day (`2026-02-30`) is
 * dropped like any malformed value, so the setting applies, instead of
 * rolling over to March 2.
 */
export function parseToolbarNow(raw: ViewOptionsPayload['now']): ToolbarOverrides['now'] {
    if (raw === 'today' || raw === 'hide') return raw;
    return typeof raw === 'string' ? (parseIsoDate(raw) ?? undefined) : undefined;
}

/**
 * Read the toolbar's From or Until from a webview message: a pinned
 * `YYYY-MM-DD`, or `null` for the reader's Clear (no bound, even where a
 * setting or the config file sets one). A date that names no real day, or
 * anything else, is dropped, so the setting applies.
 */
export function parseToolbarBound(raw: unknown): Date | null | undefined {
    if (raw === null) return null;
    return typeof raw === 'string' ? (parseIsoDate(raw) ?? undefined) : undefined;
}

/**
 * Resolve the now-line date using the shared helper.
 * Returns `null` on suppress, or today as fallback when parsing fails.
 */
function resolveTodayWithZone(
    nowStr: string | undefined,
    timezoneStr: string | undefined,
): Date | null | undefined {
    let zone: NormalizedZone | undefined;
    if (timezoneStr) {
        try {
            zone = normalizeZone(timezoneStr);
        } catch {
            // Silently fall back to local if the zone setting is invalid.
            zone = undefined;
        }
    }
    return resolveToday({ now: nowStr, zone }) ?? null;
}

/**
 * Locale uses a two-chain model (see `specs/ide.md` § Configuration).
 * This function resolves the **operator chain**; the file's
 * `nowline v1 locale:` directive wins over this for the rendered SVG
 * (handled inside `@nowline/layout`).
 */
function resolveLocale(ctx: ResolveContext): string | undefined {
    if (nonEmpty(ctx.settings.locale)) return ctx.settings.locale;
    const fromRc = ctx.rc.locale;
    if (typeof fromRc === 'string' && fromRc !== '') return fromRc;
    if (nonEmpty(ctx.vscodeLanguage)) return ctx.vscodeLanguage;
    return undefined;
}

/**
 * Resolve the non-working display from the toolbar override and the persistent
 * setting. Precedence: toolbar, setting, then the file's own key (which is the
 * `undefined` result), then `hide`. The toolbar's `'file'` is an explicit
 * choice to follow the file, so it beats a `show` or `hide` setting, the way
 * the theme toolbar's `'auto'` beats a forced theme setting. There is no
 * config file key.
 */
function resolveNonWorkingDisplay(
    toolbar: ToolbarOverrides['nonWorking'],
    setting: PreviewSettings['nonWorking'],
): NonWorkingDisplay | undefined {
    const effective = toolbar ?? setting;
    return effective === 'hide' || effective === 'show' ? effective : undefined;
}

function resolveShowLinks(ctx: ResolveContext): boolean {
    const override = ctx.toolbarOverrides?.showLinks;
    if (override !== undefined) return override;
    return ctx.settings.showLinks;
}

/**
 * The asset root: the setting, else the config file's `asset-root`. A
 * relative config value resolves against the project root (the directory
 * holding the file's `.config` directory), as the CLI resolves it
 * (specs/paged-export.md D2), so it means the same directory for every
 * roadmap in the project.
 */
function resolveAssetRoot(
    ctx: ResolveContext,
    rcAssetRoot: string | undefined,
): string | undefined {
    if (nonEmpty(ctx.settings.assetRoot)) return ctx.settings.assetRoot;
    if (rcAssetRoot === undefined) return undefined;
    return ctx.configRoot ? path.resolve(ctx.configRoot, rcAssetRoot) : rcAssetRoot;
}

const EXPORT_WIDTH_SETTING = 'nowline.export.width';
const WIDTH_ONLY = { width: SURFACE_OPTION_SPECS.width };

/**
 * The `nowline.export.width` setting through the shared width rule
 * (specs/surface-options.md §7, decision 4), so the in-process and CLI export
 * paths accept the same values. `0` is the setting's "unset": the canvas fits
 * its content. Any other value the rule rejects throws, naming the setting.
 */
export function resolveExportWidth(setting: number): number | undefined {
    if (setting === 0) return undefined;
    const { values, errors } = resolveOptions(WIDTH_ONLY, [
        {
            source: () => ({ kind: 'setting', name: EXPORT_WIDTH_SETTING }),
            values: { width: setting },
        },
    ]);
    const [error] = errors;
    if (error) throw new Error(`Invalid ${EXPORT_WIDTH_SETTING} "${setting}": ${error.detail}.`);
    return values.width;
}

function nonEmpty(value: string | undefined): value is string {
    return typeof value === 'string' && value.length > 0;
}

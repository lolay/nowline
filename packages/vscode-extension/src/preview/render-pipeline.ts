// Thin shim around `@nowline/browser`'s pipeline. The browser package
// owns parse / resolveIncludes / layout / render; this file supplies
// the Node-only bits that make sense in a VS Code extension host:
//
//  - A `node:fs`-backed `readFile` callback so cross-file `include`
//    directives resolve from the user's workspace.
//  - An `AssetResolver` that loads image bytes from disk relative to a
//    configurable `assetRoot` (default: source-file directory), via the
//    shared `@nowline/export/node` guard that refuses anything outside it.
//
// The shim returns the same `RenderOutcome` discriminated union the
// preview shell expects so swapping the implementation underneath the
// host is invisible to `preview-panel.ts`.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
    renderSource as browserRenderSource,
    type DiagnosticRow,
    type RenderResult,
} from '@nowline/browser';
import { createAssetResolver } from '@nowline/export/node';
import { BUNDLED_MONO_FAMILY, BUNDLED_SANS_FAMILY } from '@nowline/export-core';
import type { NonWorkingDisplay, ThemeName } from '@nowline/layout';
import { classifyRenderResult } from '@nowline/preview-shell';
import type { FontFamilies } from '@nowline/renderer';

export type { DiagnosticRow };

export interface RenderInputs {
    /** Document text in its current (possibly unsaved) state. */
    text: string;
    /** Absolute fs path to the document. Used for include resolution and asset roots. */
    fsPath: string;
    /** Theme. Falls back to light when undefined. */
    theme?: ThemeName;
    /**
     * "Today" override. The CLI uses today by default; we mirror that for
     * the live preview so the now-line stays anchored without surprising
     * the user with stale dates. Pass an explicit date for deterministic
     * snapshots; pass `null` to suppress the now-line entirely (mirrors
     * the CLI's `--now -`).
     */
    today?: Date | null;
    /**
     * BCP-47 tag for the operator chain (axis labels / now-pill / quarter
     * prefix when there's no `nowline v1 locale:` directive). Caller is
     * responsible for resolving setting → config file → `vscode.env.language`
     * before passing it in.
     */
    locale?: string;
    /** Best-effort maximum canvas width in px. Unset fits the content. */
    width?: number;
    /**
     * The render-time non-working display. `undefined` lets the file's own
     * `default roadmap non-working:` key apply (then `hide`).
     */
    nonWorking?: NonWorkingDisplay;
    /**
     * Start the render at this date (UTC midnight, inclusive). On or before
     * the roadmap's start it changes nothing. A date after the roadmap's end or
     * after `until` that comes from a setting or the config file is reported as
     * a warning row and the bound is dropped; one the reader picked in the
     * toolbar (`toolbarFrom`) is an error row, over the last good render
     * (specs/render-from.md D8, D10, D14).
     */
    from?: Date;
    /**
     * Stop the render at this date (UTC midnight, inclusive). A date before
     * the roadmap's start is reported as a warning row and the bound is
     * dropped, unless the reader picked it in the toolbar (`toolbarUntil`).
     */
    until?: Date;
    /**
     * True when the reader chose From in the toolbar. A start bound after the
     * roadmap's end or after the cutoff is then an error row over the last good
     * render instead of a warning beside the rest of the roadmap. A From that
     * comes from a setting or the config file falls back with the warning,
     * whichever other bound the reader picked.
     */
    toolbarFrom?: boolean;
    /**
     * True when the reader chose Until in the toolbar. A cutoff before the
     * roadmap's start is then an error row over the last good render instead of
     * a warning beside the whole roadmap. An Until that comes from a setting
     * keeps the warning, whichever other bound the reader picked.
     */
    toolbarUntil?: boolean;
    /**
     * Where a bound that is not the reader's pick came from: the
     * `nowline.preview.*` setting or the config file. A window row names it, so
     * the reader knows which value to fix.
     */
    fromSource?: 'setting' | 'config';
    untilSource?: 'setting' | 'config';
    /** The config file the bounds were read from, opened by a row that names it. */
    configPath?: string;
    /** Inverse of the CLI's `--no-links`. When false, link icons are dropped. */
    showLinks?: boolean;
    /** Promote asset / sanitizer warnings to errors in the diagnostic table. */
    strict?: boolean;
    /**
     * Override the asset-resolver root. When omitted, defaults to the
     * directory containing the source file — matches the CLI's behavior.
     */
    assetRoot?: string;
}

export type RenderOutcome =
    /** `warnings` are rows to show beside the diagram without dimming it. */
    | { kind: 'svg'; svg: string; warnings?: DiagnosticRow[] }
    | { kind: 'diagnostics'; rows: DiagnosticRow[] };

/**
 * Pinned bundled families for the live preview. `serif` maps to the sans
 * family (no serif role; raster already falls back serif->sans). Matches the
 * `@font-face` injected by `shell-html.ts` and the raster export pin in
 * `@nowline/export`.
 */
const PREVIEW_FONT_FAMILIES: FontFamilies = {
    sans: BUNDLED_SANS_FAMILY,
    serif: BUNDLED_SANS_FAMILY,
    mono: BUNDLED_MONO_FAMILY,
};

/**
 * Run the full pipeline on the document's current text and return
 * either the SVG string or a list of diagnostics for the webview to
 * render as a table.
 *
 * Mirrors the in-process pipeline used by the `nowline` CLI, but:
 *  - Text comes from the live `vscode.TextDocument`, not from
 *    `fs.readFile`, so unsaved edits are reflected.
 *  - Includes resolve via a Node `readFile` callback so cross-file
 *    docs work out of the box.
 *  - Asset references resolve relative to `assetRoot` (or the source
 *    file's directory) with a path-escape check.
 *  - Errors return as structured `DiagnosticRow[]` instead of
 *    pre-formatted text so the webview can present a clickable table.
 *  - Renderer warnings flow into the same table when `strict` is on
 *    (matches the CLI's `--strict` flag).
 */
export async function renderDocument(inputs: RenderInputs): Promise<RenderOutcome> {
    const { text, fsPath } = inputs;
    const assetRoot = inputs.assetRoot ?? path.dirname(fsPath);

    const render = (from: Date | undefined, until: Date | undefined): Promise<RenderResult> =>
        browserRenderSource(text, {
            filePath: fsPath,
            theme: inputs.theme ?? 'light',
            today: inputs.today,
            locale: inputs.locale,
            width: inputs.width,
            nonWorking: inputs.nonWorking,
            from,
            until,
            showLinks: inputs.showLinks,
            strict: inputs.strict,
            readFile: async (absPath: string) => {
                const bytes = await fs.readFile(absPath);
                return new TextDecoder('utf-8').decode(bytes);
            },
            assetResolver: createAssetResolver(assetRoot),
            // Pin to the bundled DejaVu families so the preview names the same
            // face the default raster export embeds; shell-html injects the
            // matching `@font-face`. Keeps preview == export (WYSIWYG).
            fontFamilies: PREVIEW_FONT_FAMILIES,
        });

    // A bound that came from a setting or the config file and that layout
    // refuses is reported beside what the preview draws instead: the bound is
    // dropped and the render tried again. A bound the reader picked in the
    // toolbar keeps its error row over the last good render (D14).
    let from = inputs.from;
    let until = inputs.until;
    const fallbacks: Fallback[] = [];
    let result = await render(from, until);
    for (let attempt = 0; attempt < 3 && result.kind === 'diagnostics'; attempt++) {
        const { diagnostics } = result;
        const find = (code: string) => diagnostics.find((row) => row.code === code);
        const untilFromSetting = until !== undefined && !inputs.toolbarUntil;
        const fromFromSetting = from !== undefined && !inputs.toolbarFrom;
        let fallback: Fallback | undefined;
        // A cutoff before the roadmap's start can't be drawn (D6).
        const cutoff = find('cutoff-before-start');
        const afterEnd = find('start-bound-after-end');
        const afterCutoff = find('start-bound-after-cutoff');
        if (cutoff && untilFromSetting) {
            fallback = { row: cutoff, bounds: ['until'] };
        } else if (afterEnd && fromFromSetting) {
            fallback = { row: afterEnd, bounds: ['from'] };
        } else if (afterCutoff && fromFromSetting) {
            fallback = {
                row: afterCutoff,
                bounds: untilFromSetting ? ['from', 'until'] : ['from'],
            };
        }
        if (!fallback) break;
        if (fallback.bounds.includes('from')) from = undefined;
        if (fallback.bounds.includes('until')) until = undefined;
        fallbacks.push(fallback);
        result = await render(from, until);
    }
    if (result.kind === 'svg' && fallbacks.length > 0) {
        return {
            kind: 'svg',
            svg: result.svg,
            warnings: fallbacks.map((fallback) =>
                fallbackWarning(fallback, inputs, from !== undefined || until !== undefined),
            ),
        };
    }

    // A window error that stays is the reader's own pick, over the last good
    // render (specs/render-from.md D10). It names the setting or config file
    // a bound of it came from, and names nothing for the reader's pick.
    if (result.kind === 'diagnostics') {
        result = {
            kind: 'diagnostics',
            diagnostics: result.diagnostics.map((row) => {
                const names = boundNames(row.code, inputs);
                return names.length > 0
                    ? { ...row, message: `${capitalize(row.message)} (${names.join(' and ')}).` }
                    : row;
            }),
        };
    }

    // Non-strict renderer warnings are silently dropped here —
    // classifyRenderResult encodes the shared convention: a successful
    // render shows the diagram, not a diagnostics overlay.
    return classifyRenderResult(result);
}

interface Fallback {
    /** The layout error row the bound was dropped for. */
    row: DiagnosticRow;
    /** The bounds dropped. */
    bounds: ('from' | 'until')[];
}

const capitalize = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * Where a bound came from, as the row words it: the setting, or the config
 * file (its path is on the row, which opens it). Nothing for the reader's
 * toolbar pick or an unset bound.
 */
function boundName(key: 'from' | 'until', inputs: RenderInputs): string | undefined {
    const toolbar = key === 'from' ? inputs.toolbarFrom : inputs.toolbarUntil;
    const source = key === 'from' ? inputs.fromSource : inputs.untilSource;
    if (toolbar) return undefined;
    if (source === 'config') {
        return inputs.configPath ? `config ${key} in ${inputs.configPath}` : `config ${key}`;
    }
    return source === 'setting' ? `nowline.preview.${key}` : undefined;
}

/** The names of the bounds a window error is about that are not the reader's pick. */
function boundNames(code: string, inputs: RenderInputs): string[] {
    const keys: ('from' | 'until')[] =
        code === 'start-bound-after-end'
            ? ['from']
            : code === 'start-bound-after-cutoff'
              ? ['from', 'until']
              : code === 'cutoff-before-start'
                ? ['until']
                : [];
    return keys.flatMap((key) => boundName(key, inputs) ?? []);
}

/**
 * The warning beside a render that dropped a bound: what is wrong, which
 * setting or config value to fix, and what the preview draws instead. That is
 * the whole roadmap only when no bound is left in effect.
 */
function fallbackWarning(
    { row, bounds }: Fallback,
    inputs: RenderInputs,
    boundLeft: boolean,
): DiagnosticRow {
    const names = boundNames(row.code, inputs);
    const instead = !boundLeft
        ? 'shows the whole roadmap'
        : bounds.includes('until')
          ? "ends at the roadmap's end"
          : "starts at the roadmap's start";
    const where = names.length > 0 ? ` (${names.join(' and ')})` : '';
    return {
        ...row,
        severity: 'warning',
        code: 'invalid-option',
        message: `${capitalize(row.message)}${where}. The preview ${instead} instead.`,
        ...(names.some((name) => name.startsWith('config')) && inputs.configPath
            ? { file: inputs.configPath }
            : {}),
    };
}

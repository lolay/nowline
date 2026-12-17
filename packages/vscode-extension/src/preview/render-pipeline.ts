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
     * Start the render at this date (UTC midnight, inclusive). A date after
     * the roadmap's end or after `until` is an error row, over the last good
     * render (specs/render-from.md D8, D10); on or before the roadmap's start
     * it changes nothing.
     */
    from?: Date;
    /**
     * Stop the render at this date (UTC midnight, inclusive). A date before
     * the roadmap's start is reported as a warning row and the whole roadmap
     * is drawn instead.
     */
    until?: Date;
    /**
     * True when the reader chose From or Until in the toolbar. The start
     * bound's errors then name no setting: the date is the reader's pick on
     * screen, so the row is marked and the reader fixes it
     * (specs/render-from.md D10).
     */
    toolbarWindow?: boolean;
    /**
     * True when the reader chose Until in the toolbar. A cutoff before the
     * roadmap's start is then an error row over the last good render instead of
     * a warning beside the whole roadmap. An Until that comes from a setting
     * keeps the warning, whichever other bound the reader picked.
     */
    toolbarUntil?: boolean;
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

    let result = await render(inputs.from, inputs.until);

    // A cutoff before the roadmap's start can't be drawn. Say so beside the
    // whole roadmap, which is what the preview shows instead (D6).
    const cutoffRow =
        inputs.until && !inputs.toolbarUntil && result.kind === 'diagnostics'
            ? result.diagnostics.find((row) => row.code === 'cutoff-before-start')
            : undefined;
    if (cutoffRow) {
        result = await render(inputs.from, undefined);
        if (result.kind === 'svg') {
            const message = `${cutoffRow.message.charAt(0).toUpperCase()}${cutoffRow.message.slice(1)} (nowline.preview.until, or the config file's until). The preview shows the whole roadmap instead.`;
            return {
                kind: 'svg',
                svg: result.svg,
                warnings: [{ ...cutoffRow, severity: 'warning', code: 'invalid-option', message }],
            };
        }
    }

    // A start bound after the roadmap's end or after the cutoff is the
    // preview's error, over the last good render (specs/render-from.md D10),
    // worded for the settings.
    if (result.kind === 'diagnostics' && !inputs.toolbarWindow) {
        const names: Record<string, string> = {
            'start-bound-after-end': "nowline.preview.from, or the config file's from",
            'start-bound-after-cutoff':
                "nowline.preview.from and nowline.preview.until, or the config file's from and until",
        };
        result = {
            kind: 'diagnostics',
            diagnostics: result.diagnostics.map((row) =>
                names[row.code]
                    ? {
                          ...row,
                          message: `${row.message.charAt(0).toUpperCase()}${row.message.slice(1)} (${names[row.code]}).`,
                      }
                    : row,
            ),
        };
    }

    // Non-strict renderer warnings are silently dropped here —
    // classifyRenderResult encodes the shared convention: a successful
    // render shows the diagram, not a diagnostics overlay.
    return classifyRenderResult(result);
}

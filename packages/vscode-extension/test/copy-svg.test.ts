// Copy SVG writes what Save SVG writes: the kernel's portable SVG (the
// FONT_STACK), not the preview's, which pins the bundled DejaVu family and
// needs the webview's injected @font-face to resolve. A pasted copy of the
// preview's SVG fell back to the user agent's font and no longer fit the
// laid-out widths.

import * as path from 'node:path';
import { BUNDLED_SANS_FAMILY } from '@nowline/export-core';
import { FONT_STACK } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { type ExportSettings, resolveExportOptions } from '../src/export/export-options.js';
import { renderExportBytes, renderSvgForClipboard } from '../src/export/kernel-render.js';
import { resolvePreviewOptions } from '../src/preview/option-resolver.js';
import type { PreviewSettings } from '../src/preview/preview-panel.js';
import { renderDocument } from '../src/preview/render-pipeline.js';

const SETTINGS: PreviewSettings = {
    refreshOn: 'keystroke',
    debounceMs: 250,
    theme: 'auto',
    defaultFit: 'fitPage',
    showMinimap: true,
    locale: '',
    now: 'auto',
    timezone: '',
    nonWorking: 'file',
    strict: false,
    showLinks: true,
    width: 0,
    from: '',
    until: '',
    assetRoot: '',
};

// Nothing set: every export option is the kernel's default.
const EXPORT_SETTINGS: ExportSettings = { cliPath: 'nowline', width: 0 };
const EXPORT_OPTIONS = resolveExportOptions({ settings: EXPORT_SETTINGS, rc: {} });

const TEXT = `nowline v1

roadmap plan "Plan" start:2026-02-02 scale:1w

swimlane build "Build"
  item design "Design" duration:1w
  item ship "Ship" duration:2w
`;

const sourcePath = path.join(process.cwd(), 'plan.nowline');
const options = resolvePreviewOptions({
    settings: SETTINGS,
    rc: {},
    vscodeLanguage: 'en',
    isDarkTheme: false,
});
const source = { text: TEXT, sourcePath, options };

describe('Copy SVG', () => {
    it('copies the kernel SVG with the portable font stack, not the preview pin', async () => {
        const preview = await renderDocument({
            text: TEXT,
            fsPath: sourcePath,
            theme: options.theme,
            today: options.today ?? undefined,
            locale: options.locale ?? 'en-US',
            width: 0,
            nonWorking: options.nonWorking,
            showLinks: options.showLinks,
        });
        if (preview.kind !== 'svg') throw new Error('preview did not render');
        // What the shell held, and what it used to copy.
        expect(preview.svg).toContain(BUNDLED_SANS_FAMILY);

        const copied = await renderSvgForClipboard(source, EXPORT_SETTINGS, EXPORT_OPTIONS);
        // The attribute value is XML-escaped, so the stack's quotes appear as &quot;.
        expect(copied).toContain(`font-family="${FONT_STACK.sans.replaceAll('"', '&quot;')}"`);
        expect(copied).not.toContain(BUNDLED_SANS_FAMILY);
        expect(copied).not.toBe(preview.svg);
    });

    it('equals the bytes Save SVG writes', async () => {
        const copied = await renderSvgForClipboard(source, EXPORT_SETTINGS, EXPORT_OPTIONS);
        const saved = await renderExportBytes(source, 'svg', EXPORT_SETTINGS, EXPORT_OPTIONS);
        expect(new TextEncoder().encode(copied)).toEqual(saved);
    });
});

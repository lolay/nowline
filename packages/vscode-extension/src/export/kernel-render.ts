// What Save and Copy write for a preview's diagram: a kernel re-render, never
// the preview's own SVG. The preview pins the bundled font family (paired with
// an injected @font-face), which a pasted or standalone SVG cannot resolve; the
// kernel emits the portable FONT_STACK, so the output is what `nowline -f svg`
// writes. Both paths go through here so they cannot drift apart.

import type { ExportSettings, ResolvedExportOptions } from './export-options.js';
import type { ExportSource } from './export-source.js';
import { exportInProcess } from './in-process.js';

/** The bytes Save writes for `format`. */
export async function renderExportBytes(
    source: ExportSource,
    format: 'svg' | 'png',
    settings: ExportSettings,
    exportOptions: ResolvedExportOptions,
): Promise<Uint8Array> {
    const { rendered } = await exportInProcess(source, format, settings, exportOptions);
    return typeof rendered === 'string' ? new TextEncoder().encode(rendered) : rendered;
}

/** The text Copy SVG puts on the clipboard: Save SVG's bytes, decoded. */
export async function renderSvgForClipboard(
    source: ExportSource,
    settings: ExportSettings,
    exportOptions: ResolvedExportOptions,
): Promise<string> {
    return new TextDecoder().decode(
        await renderExportBytes(source, 'svg', settings, exportOptions),
    );
}

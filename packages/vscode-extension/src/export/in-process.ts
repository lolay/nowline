// In-process exporter for all nowline export formats.
//
// Delegates the full parse → resolve → layout → render → format pipeline to
// the shared @nowline/export kernel, providing a Node fs-backed HostEnv.
// Using one kernel keeps the extension output byte-for-byte identical to the
// CLI for the same source and the same render inputs.
//
// PNG/PDF require the resvg.wasm binary; initExportRuntime() registers the
// extension's dist/ directory so loadWasm() can find it.
//
// Spec: specs/ide.md § Export to other formats.
// Plan: export_determinism s6.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';

export type { ExportFormat } from '@nowline/export';

import {
    checkBackgroundFormat,
    checkPageBreakPage,
    checkPageBreakPages,
    checkSplitPage,
    describeBackgroundViolation,
    describeWindowViolation,
    isWindowFormat,
    type OptionSource,
    PageBreakError,
    SplitError,
    type WindowSources,
} from '@nowline/config';
import {
    exportDocument,
    type HostEnv,
    type ExportFormat as KernelFormat,
    type RenderInputs,
} from '@nowline/export';
import { readAssetUnder } from '@nowline/export/node';
import { resolveFonts } from '@nowline/export-core/fonts/node';
import { resolveExportWidth } from '../preview/option-resolver.js';
import {
    backgroundFor,
    type ExportSettings,
    pageBreakFor,
    pageOptionsFor,
    type ResolvedExportOptions,
    splitFor,
} from './export-options.js';
import type { ExportSource } from './export-source.js';

// ---- WASM path registration -------------------------------------------------

let extensionDistPath: string | undefined;

/**
 * Register the extension's `dist/` directory so the in-process exporter can
 * find `resvg.wasm` at runtime. Call once from `extension.ts` `activate()`
 * with `path.join(context.extensionPath, 'dist')`.
 */
export function initExportRuntime(distPath: string): void {
    extensionDistPath = distPath;
}

/** Test seam: reset WASM and distPath state between isolated tests. */
export function _resetWasmInit(): void {
    extensionDistPath = undefined;
}

// ---- HostEnv ----------------------------------------------------------------

function createExtensionHostEnv(sourcePath: string, assetRootOverride?: string): HostEnv {
    const assetRoot = path.resolve(assetRootOverride ?? path.dirname(sourcePath));
    return {
        async readSource(filePath: string): Promise<string> {
            return fs.readFile(filePath, 'utf-8');
        },
        async readAsset(ref: string): Promise<Uint8Array> {
            return readAssetUnder(assetRoot, ref);
        },
        async loadWasm(): Promise<ArrayBuffer> {
            if (!extensionDistPath) {
                throw new Error(
                    'Nowline: initExportRuntime() was not called before PNG export. ' +
                        'This is an extension bug — please file an issue.',
                );
            }
            const wasmPath = path.join(extensionDistPath, 'resvg.wasm');
            const buf = await fs.readFile(wasmPath);
            return buf.buffer as ArrayBuffer;
        },
    };
}

// ---- Window sources ---------------------------------------------------------

/** A preview bound's source as a name: its `nowline.preview.*` setting, or the config file's key. */
function boundSource(
    key: 'from' | 'until',
    source: 'setting' | 'config' | undefined,
): OptionSource | undefined {
    if (source === 'setting') return { kind: 'setting', name: `nowline.preview.${key}` };
    return source === 'config' ? { kind: 'rc', key } : undefined;
}

/**
 * Where each window value came from, so an error names the setting or config
 * key to fix. A bound the reader picked in the toolbar has no source and reads
 * as the flag.
 */
function windowSources(
    source: ExportSource,
    exportOptions: ResolvedExportOptions,
    format: KernelFormat,
): WindowSources {
    const { fromSource, untilSource } = source.options;
    const named = exportOptions.sources;
    const from = boundSource('from', fromSource);
    const until = boundSource('until', untilSource);
    const pageSize = format === 'pptx' ? named?.pptxPageSize : named?.pdfPageSize;
    return {
        ...(from ? { from } : {}),
        ...(until ? { until } : {}),
        ...(named?.split ? { split: named.split } : {}),
        ...(named?.pageBreak ? { pageBreak: named.pageBreak } : {}),
        ...(pageSize ? { pageSize } : {}),
        // PDF's page count, which a page break needs to be `auto`; unset reads as its setting.
        pages: named?.pdfPages ?? { kind: 'setting', name: 'nowline.export.pdf.pages' },
    };
}

// ---- Public interface -------------------------------------------------------

export interface InProcessExportResult {
    rendered: Uint8Array | string;
    isBinary: boolean;
}

const BINARY_FORMATS = new Set<KernelFormat>(['png', 'pdf', 'xlsx', 'pptx']);
const TEXT_DECODER = new TextDecoder('utf-8');

/**
 * Produce export output in-process for the given format by delegating to the
 * @nowline/export kernel.
 *
 * @param source    The text to export and the options the preview's chain
 *                  resolved for it. The text is used as given, never re-read
 *                  from disk, so the export is what the preview drew.
 * @param format    Target export format.
 * @param settings  The nowline.export.* settings the user set.
 * @param exportOptions The export-only options resolved over those settings and
 *                  the config file (`resolveExportOptions`).
 */
export async function exportInProcess(
    source: ExportSource,
    format: KernelFormat,
    settings: ExportSettings,
    exportOptions: ResolvedExportOptions,
): Promise<InProcessExportResult> {
    const { sourcePath, options } = source;
    // The export's own format's page block: pdf settings and `pdf:` for PDF,
    // pptx settings and `pptx:` for PowerPoint, nothing for the rest.
    const page = pageOptionsFor(exportOptions, format);
    // Only PDF and PowerPoint hold pages, so only they are cut into pieces.
    const split = splitFor(exportOptions, format);
    const sources = windowSources(source, exportOptions, format);
    const violation = checkSplitPage(split, page.pageSize?.kind === 'content');
    if (violation) throw new Error(describeWindowViolation(violation, sources));
    // Likewise the swimlanes that start a page; a PDF breaks only with `pages: auto`.
    const pageBreak = pageBreakFor(exportOptions, format);
    const breakViolation =
        checkPageBreakPage(pageBreak, page.pageSize?.kind === 'content') ??
        (format === 'pdf'
            ? checkPageBreakPages(pageBreak, page.pages, sources.pageBreak?.kind === 'setting')
            : undefined);
    if (breakViolation) throw new Error(describeWindowViolation(breakViolation, sources));
    // An explicit `none` from the setting with a format that cannot leave the
    // background out is an error; the config file's key is not read for one.
    const backgroundSource = exportOptions.sources?.background;
    const backgroundViolation = checkBackgroundFormat(exportOptions.background, format);
    if (backgroundViolation && backgroundSource?.kind === 'setting') {
        throw new Error(describeBackgroundViolation(backgroundViolation, backgroundSource));
    }
    const background = backgroundFor(exportOptions, format);
    const inputs: RenderInputs = {
        sourcePath,
        // `null` suppresses the now-line (the kernel's "omitted").
        today: options.today ?? undefined,
        locale: options.locale ?? 'en-US',
        theme: options.theme,
        noLinks: !options.showLinks,
        nonWorking: options.nonWorking,
        // Only the drawn formats take a start bound or a cutoff; the others
        // carry the schedule and would refuse them, so a window set for the
        // preview is left off them.
        from: isWindowFormat(format) ? options.from : undefined,
        until: isWindowFormat(format) ? options.until : undefined,
        split,
        pageBreak,
        // Only the formats that can show another background through the drawing.
        ...(background ? { background } : {}),
        // Canvas width is a deliberate export setting (not preview-coupled):
        // a best-effort *maximum* cap under the shared width rule. `0`/unset
        // fits the content, keeping byte-for-byte parity with the CLI default.
        width: resolveExportWidth(settings.width),
        // Font-requiring formats resolve lazily below.
        // Unset leaves the kernel's default (1), the CLI's with no `--scale`.
        pngScale:
            settings.pngScale !== undefined && settings.pngScale > 0
                ? settings.pngScale
                : undefined,
        pageSize: page.pageSize,
        orientation: page.orientation,
        margin: page.margin,
        pages: page.pages,
        minTextSize: page.minTextSize,
        msprojStart: settings.msprojStart || undefined,
    };

    // PNG and PDF require a pre-resolved font pair passed via inputs.fonts.
    if (format === 'png' || format === 'pdf') {
        const result = await resolveFonts({
            fontSans: exportOptions.fontSans,
            fontMono: exportOptions.fontMono,
            rcFontSans: exportOptions.rcFontSans,
            rcFontMono: exportOptions.rcFontMono,
            headless: exportOptions.headless,
            useSystemFonts: exportOptions.useSystemFonts,
        });
        inputs.fonts = { sans: result.sans, mono: result.mono };
    }

    const host = createExtensionHostEnv(sourcePath, options.assetRoot);
    let bytes: Uint8Array;
    try {
        bytes = await exportDocument(source.text, format, inputs, host);
    } catch (err) {
        // A split the roadmap cannot make, worded for where each value is set.
        if (err instanceof SplitError) {
            throw new Error(describeWindowViolation(err.violation, sources));
        }
        // A swimlane id the roadmap does not have, worded for the setting it came from.
        if (err instanceof PageBreakError) {
            throw new Error(describeWindowViolation(err.violation, sources));
        }
        throw err;
    }

    const isBinary = BINARY_FORMATS.has(format);
    return {
        rendered: isBinary ? bytes : TEXT_DECODER.decode(bytes),
        isBinary,
    };
}

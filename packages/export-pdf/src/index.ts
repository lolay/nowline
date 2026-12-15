// PDF exporter — vector PDF via PDFKit + @kittl/svg-to-pdfkit.
//
// Spec: specs/handoffs/m2c.md § 4 "PDF — vector PDF via PDFKit".
//
// The handoff calls for a per-emitter walk of `PositionedRoadmap` rendered
// directly to PDFKit primitives. For m2c we instead reuse the existing SVG
// renderer and embed its output into PDFKit via `@kittl/svg-to-pdfkit`. The
// trade-off is documented in `packages/export-pdf/README.md`:
//
//   - Pros: every visual detail the SVG renderer ever supports works in PDF
//     for free; no double-implementation of the renderer; ~150 LOC vs
//     ~1500 LOC.
//   - Cons: we route through SVGtoPDF's parsing layer, so any rendering bug
//     in svg-to-pdfkit shows up in our output. We pin the version and treat
//     any divergence from the SVG renderer as a bug.
//
// Determinism contract:
//   - PDFKit `info.CreationDate` / `ModDate`: pinned to `inputs.today` (UTC),
//     never `new Date()`.
//   - PDFKit auto-generated `/ID`: PDFKit derives the ID from `info` only
//     (since 0.13), so a fixed CreationDate yields a stable ID.
//   - `pdfVersion: '1.7'` pins the PDF spec.
//   - Producer / Creator strings are explicit, version-stable.
//   - `info.Subject` defaults to the source *basename*, never the absolute
//     `inputs.sourcePath`. The `/ID` hashes the Info dict and every xref
//     offset shifts with its length, so an absolute path would make the bytes
//     depend on where the source lives (and leak the author's filesystem
//     layout into a file they share).
//   - Fonts: registered explicitly via PDFKit `registerFont(name, bytes,
//     family?)` so glyph subsets are byte-identical across hosts.
//   - PDFKit's default Helvetica is never loaded (`font: null` below). PDFKit
//     0.20 and later resolve their standard-font metrics through `createRequire` at
//     runtime, which `bun build --compile` cannot embed in the standalone
//     binary; every glyph comes from the registered pair anyway.

import { PassThrough } from 'node:stream';
import SVGtoPDF from '@kittl/svg-to-pdfkit';
import type {
    ExportInputs,
    MarginSides,
    PageMargin,
    PageSize,
    PdfOrientation,
    PdfPageSize,
    ResolvedFontPair,
} from '@nowline/export-core';
import {
    fitContent,
    MarginParseError,
    parseMargin,
    parsePageSize,
    type ResolvedPage,
    resolvePage,
    toPdfPageSize,
    uniformMargin,
    validateMargin,
} from '@nowline/export-core';
import { resolveFonts } from '@nowline/export-core/fonts/node';
import PDFDocument from 'pdfkit';

export interface PdfOptions {
    /**
     * A PDF page size, parsed or as `--page-size` takes it. A PowerPoint name
     * or ratio is an error. Default letter.
     */
    pageSize?: PageSize | string;
    orientation?: PdfOrientation;
    /**
     * Page margin: four sides in points, or a string in the `--margin` grammar
     * (1 to 4 lengths, `1in,0.5in`). A named PowerPoint margin is an error.
     * Default 36 pt (½ inch) on every side.
     */
    margin?: PageMargin | string;
    fonts?: ResolvedFontPair;
    /** Author baked into the PDF Info dict. */
    author?: string;
    /** Title baked into the PDF Info dict. Defaults to roadmap title. */
    title?: string;
    /** Subject. Defaults to the source filename (basename, no directory). */
    subject?: string;
    /** Producer string. Defaults to `nowline (m2c)`. */
    producer?: string;
    /**
     * Disable PDFKit deflate compression. Tests use this to inspect the Info
     * dict / MediaBox / etc. without round-tripping through zlib. Production
     * paths should leave compression enabled.
     */
    compress?: boolean;
}

interface ResolvedPdfOptions {
    pageSize: PdfPageSize;
    orientation: PdfOrientation;
    margin: MarginSides;
    fonts: ResolvedFontPair;
}

export async function exportPdf(
    inputs: ExportInputs,
    svg: string,
    options: PdfOptions = {},
): Promise<Uint8Array> {
    const resolved = await resolveOptions(options);

    const page = resolvePage({
        pageSize: resolved.pageSize,
        orientation: resolved.orientation,
        contentWidthPt: inputs.model.width,
        contentHeightPt: inputs.model.height,
        margin: resolved.margin,
    });
    validateMargin(resolved.margin, page);

    const fit = fitContent({
        page,
        contentWidthPt: inputs.model.width,
        contentHeightPt: inputs.model.height,
        margin: resolved.margin,
    });

    const today = inputs.today ?? new Date(Date.UTC(2026, 0, 5)); // deterministic Monday default
    const creationDate = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 0, 0, 0, 0),
    );

    const doc = new PDFDocument({
        autoFirstPage: false,
        // Skip the default Helvetica load; see the determinism contract above.
        // @types/pdfkit types `font` as string only, hence the cast.
        font: null as unknown as string,
        compress: options.compress ?? true,
        pdfVersion: '1.7',
        info: {
            Title: options.title ?? (inputs.model.header.title || 'Nowline Roadmap'),
            Author: options.author ?? inputs.model.header.author ?? '',
            Subject: options.subject ?? sourceBasename(inputs.sourcePath),
            Producer: options.producer ?? 'nowline (m2c)',
            Creator: options.producer ?? 'nowline (m2c)',
            CreationDate: creationDate,
            ModDate: creationDate,
        } as PDFKit.DocumentInfo & { CreationDate?: Date; ModDate?: Date },
    });

    // Register the resolved font pair once, by family name. PDFKit accepts
    // ArrayBuffer / Buffer / Uint8Array directly. Fontkit handles VF detection
    // internally; the bytes are embedded as-is.
    const sansBuffer = bufferOf(resolved.fonts.sans.bytes);
    const monoBuffer = bufferOf(resolved.fonts.mono.bytes);
    doc.registerFont('Sans', sansBuffer, resolved.fonts.sans.face);
    doc.registerFont('Mono', monoBuffer, resolved.fonts.mono.face);
    doc.font('Sans');

    doc.addPage({
        size: [page.widthPt, page.heightPt],
        margin: 0,
    });

    SVGtoPDF(doc, svg, fit.offsetX, fit.offsetY, {
        width: inputs.model.width * fit.factor,
        height: inputs.model.height * fit.factor,
        preserveAspectRatio: 'xMidYMid meet',
        useCSS: false,
        assumePt: false,
        fontCallback: (family: string) => {
            // Map any sans-ish family to "Sans", mono-ish to "Mono".
            if (/mono|courier|consolas|menlo|monaco/i.test(family)) return 'Mono';
            return 'Sans';
        },
    });

    return await streamToBytes(doc);
}

function streamToBytes(doc: PDFKit.PDFDocument): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const stream = new PassThrough();
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => {
            const total = Buffer.concat(chunks);
            resolve(new Uint8Array(total.buffer, total.byteOffset, total.byteLength));
        });
        stream.on('error', reject);
        doc.pipe(stream);
        doc.end();
    });
}

async function resolveOptions(options: PdfOptions): Promise<ResolvedPdfOptions> {
    const pageSize: PdfPageSize =
        typeof options.pageSize === 'string'
            ? parsePageSize(options.pageSize)
            : options.pageSize
              ? toPdfPageSize(options.pageSize)
              : { kind: 'preset', name: 'letter' };
    const orientation = options.orientation ?? 'auto';
    const margin = pdfMargin(options.margin);
    const fonts = options.fonts ?? (await resolveFontsFor());
    return { pageSize, orientation, margin, fonts };
}

/** The margin as four sides; a named PowerPoint margin has no meaning on a page. */
function pdfMargin(margin: PdfOptions['margin']): MarginSides {
    if (margin === undefined) return uniformMargin(36);
    const parsed = typeof margin === 'object' ? margin : parseMargin(margin, 'pdf');
    if (typeof parsed === 'string') {
        throw new MarginParseError(
            `${parsed} is a PowerPoint margin; pdf takes 1 to 4 lengths (0.5in, or 1in,0.5in)`,
        );
    }
    return parsed;
}

async function resolveFontsFor(): Promise<ResolvedFontPair> {
    const result = await resolveFonts();
    return { sans: result.sans, mono: result.mono };
}

/**
 * Final segment of `sourcePath`. Splits on both `/` and `\` rather than using
 * `node:path`, so a Windows path reduces to the same basename on any host.
 */
function sourceBasename(sourcePath: string): string {
    const sep = Math.max(sourcePath.lastIndexOf('/'), sourcePath.lastIndexOf('\\'));
    return sourcePath.slice(sep + 1);
}

function bufferOf(bytes: Uint8Array): Buffer {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export type { ResolvedPage };

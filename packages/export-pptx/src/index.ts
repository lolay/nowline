// PowerPoint exporter: the renderer's portable SVG as a one-slide .pptx of
// native, editable shapes.
//
// Spec: specs/pptx-export.md § Design. `translate.ts` turns the SVG into
// DrawingML shapes; this file sizes the slide, wraps the shapes in the fixed
// parts of `ooxml.ts` and writes the zip with `zip.ts`.
//
// Determinism contract: the bytes are a pure function of (svg, inputs.model's
// title and author, options). The dates in `docProps/core.xml` and the zip
// entries come from `options.generated`, then `inputs.today`, then the fixed
// 2026-01-05 — never the clock — and the zip's mtime is built so it does not
// depend on the time zone (see zip.ts).

import type { ExportInputs, PdfOrientation, PdfPageSize } from '@nowline/export-core';
import {
    PageSizeParseError,
    parsePageSize,
    resolvePage,
    validateMargin,
} from '@nowline/export-core';
import {
    appXml,
    contentTypesXml,
    coreXml,
    presentationRelsXml,
    presentationXml,
    presPropsXml,
    rootRelsXml,
    slideLayoutRelsXml,
    slideLayoutXml,
    slideMasterRelsXml,
    slideMasterXml,
    slideRelsXml,
    slideXml,
    tableStylesXml,
    themeXml,
    viewPropsXml,
} from './ooxml.js';
import { zipParts } from './zip.js';

export interface PptxOptions {
    /** Slide size. Omitted: 960 × 540 pt (13.333 × 7.5 in). */
    pageSize?: PdfPageSize | string;
    /** Omitted: `landscape` (slides are landscape unless the caller says otherwise). */
    orientation?: PdfOrientation;
    /** Omitted: 36 pt. */
    marginPt?: number;
    /** `core.xml` and zip dates; then `inputs.today`, then 2026-01-05. */
    generated?: Date;
    /** Omitted: the roadmap's title, then `Nowline Roadmap`. */
    title?: string;
    /** Omitted: the roadmap's author; left out when there is none. */
    author?: string;
    /** Lossy-translation notices. Omitted: stderr, else `console.warn`. */
    onWarning?: (message: string) => void;
}

const PX_TO_PT = 0.75;
const EMU_PER_PT = 12700;
const DEFAULT_PAGE: PdfPageSize = {
    kind: 'custom',
    width: { value: 960, unit: 'pt' },
    height: { value: 540, unit: 'pt' },
};
const DEFAULT_MARGIN_PT = 36;
/** PowerPoint's slide limits: 1 to 56 inches in each dimension. */
const MIN_SLIDE_PT = 72;
const MAX_SLIDE_PT = 4032;
const DEFAULT_DATE = new Date(Date.UTC(2026, 0, 5));

/** Where notices go when the caller passes no `onWarning` (msproj's sink). */
function defaultSink(message: string): void {
    if (typeof process !== 'undefined' && typeof process.stderr?.write === 'function') {
        process.stderr.write(`${message}\n`);
    } else {
        console.warn(message);
    }
}

/** The content size in px: `width`/`height` of the root `svg`, else its `viewBox`. */
function readSvgSize(svg: string): { width: number; height: number } {
    const tag = /<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
    const attr = (name: string): string | undefined =>
        new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag)?.slice(1).find(Boolean);
    const num = (v: string | undefined): number | undefined => {
        const n = v === undefined ? Number.NaN : Number.parseFloat(v);
        return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    let width = num(attr('width'));
    let height = num(attr('height'));
    if (width === undefined || height === undefined) {
        const box = attr('viewBox')
            ?.trim()
            .split(/[\s,]+/)
            .map(Number);
        if (box && box.length === 4) {
            width ??= num(String(box[2]));
            height ??= num(String(box[3]));
        }
    }
    if (width === undefined || height === undefined) {
        throw new Error('@nowline/export-pptx: the SVG has no width/height or viewBox.');
    }
    return { width, height };
}

export interface SlideLayout {
    slideWidthEmu: number;
    slideHeightEmu: number;
    /** EMU per SVG px: 9525 × the content scale. */
    emuPerPx: number;
    /** EMU of the SVG's (0, 0). */
    offsetX: number;
    offsetY: number;
}

/**
 * Slide size, content scale and offset (Design: Units and slide size). A fixed
 * page scales the content up or down to fit inside the margins and centers it;
 * `content` keeps the content at its size (shrunk only to PowerPoint's 56 in
 * maximum) and adds the margins around it.
 */
export function layoutSlide(
    contentPx: { width: number; height: number },
    options: Pick<PptxOptions, 'pageSize' | 'orientation' | 'marginPt'> = {},
): SlideLayout {
    const pageSize =
        typeof options.pageSize === 'string'
            ? parsePageSize(options.pageSize)
            : (options.pageSize ?? DEFAULT_PAGE);
    const marginPt = options.marginPt ?? DEFAULT_MARGIN_PT;
    const contentW = contentPx.width * PX_TO_PT;
    const contentH = contentPx.height * PX_TO_PT;
    const page = resolvePage({
        pageSize,
        orientation: options.orientation ?? 'landscape',
        contentWidthPt: contentW,
        contentHeightPt: contentH,
        marginPt,
    });
    validateMargin(marginPt, page);

    let slideW: number;
    let slideH: number;
    let k: number;
    if (page.isContentSized) {
        k = Math.min(
            1,
            (MAX_SLIDE_PT - 2 * marginPt) / contentW,
            (MAX_SLIDE_PT - 2 * marginPt) / contentH,
        );
        slideW = Math.max(MIN_SLIDE_PT, contentW * k + 2 * marginPt);
        slideH = Math.max(MIN_SLIDE_PT, contentH * k + 2 * marginPt);
    } else {
        slideW = page.widthPt;
        slideH = page.heightPt;
        if (
            slideW < MIN_SLIDE_PT ||
            slideH < MIN_SLIDE_PT ||
            slideW > MAX_SLIDE_PT ||
            slideH > MAX_SLIDE_PT
        ) {
            throw new PageSizeParseError(
                `slide ${slideW}x${slideH}pt is outside PowerPoint's limits: each side must be 1 to 56 in`,
            );
        }
        k = Math.min((slideW - 2 * marginPt) / contentW, (slideH - 2 * marginPt) / contentH);
    }
    const offsetXpt = (slideW - contentW * k) / 2;
    const offsetYpt = (slideH - contentH * k) / 2;
    return {
        slideWidthEmu: Math.round(slideW * EMU_PER_PT),
        slideHeightEmu: Math.round(slideH * EMU_PER_PT),
        emuPerPx: 9525 * k,
        offsetX: Math.round(offsetXpt * EMU_PER_PT),
        offsetY: Math.round(offsetYpt * EMU_PER_PT),
    };
}

function isoDate(d: Date): string {
    const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
    return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export async function exportPptx(
    inputs: ExportInputs,
    svg: string,
    options: PptxOptions = {},
): Promise<Uint8Array> {
    const layout = layoutSlide(readSvgSize(svg), options);
    const generated = options.generated ?? inputs.today ?? DEFAULT_DATE;
    const header = inputs.model.header;
    const author = options.author ?? header.author;

    const shapesXml = '';
    const background: string | undefined = undefined;
    void (options.onWarning ?? defaultSink);

    // Insertion order is the zip's entry order (ooxml.ts PART_ORDER).
    const parts: Record<string, string> = {
        '[Content_Types].xml': contentTypesXml(),
        '_rels/.rels': rootRelsXml(),
        'docProps/core.xml': coreXml({
            title: options.title ?? (header.title || 'Nowline Roadmap'),
            author: author || undefined,
            date: isoDate(generated),
        }),
        'docProps/app.xml': appXml(),
        'ppt/presentation.xml': presentationXml(layout.slideWidthEmu, layout.slideHeightEmu),
        'ppt/_rels/presentation.xml.rels': presentationRelsXml(),
        'ppt/slideMasters/slideMaster1.xml': slideMasterXml(),
        'ppt/slideMasters/_rels/slideMaster1.xml.rels': slideMasterRelsXml(),
        'ppt/slideLayouts/slideLayout1.xml': slideLayoutXml(),
        'ppt/slideLayouts/_rels/slideLayout1.xml.rels': slideLayoutRelsXml(),
        'ppt/slides/slide1.xml': slideXml(shapesXml, background),
        'ppt/slides/_rels/slide1.xml.rels': slideRelsXml(),
        'ppt/theme/theme1.xml': themeXml(),
        'ppt/presProps.xml': presPropsXml(),
        'ppt/viewProps.xml': viewPropsXml(),
        'ppt/tableStyles.xml': tableStylesXml(),
    };
    return zipParts(parts, generated);
}

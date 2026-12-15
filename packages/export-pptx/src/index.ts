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
    REL_TYPE,
    type Relationship,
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
import { parseSvg, svgContentSize } from './svg-parse.js';
import { translateSvg } from './translate.js';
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

export { type TranslateOptions, type TranslateResult, translateSvg } from './translate.js';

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
    const layout = layoutSlide(svgContentSize(parseSvg(svg)), options);
    const generated = options.generated ?? inputs.today ?? DEFAULT_DATE;
    const header = inputs.model.header;
    const author = options.author ?? header.author;

    // Slide relationships from rId2 up, one per distinct hyperlink URL, in
    // first-occurrence document order (the translator walks in that order).
    const slideRels: Relationship[] = [];
    const linkIds = new Map<string, string>();

    // Media parts follow the 16 fixed parts, one per image, numbered in
    // first-occurrence order; `mediaExts` drives the content-type Defaults.
    const media: Array<{ path: string; bytes: Uint8Array }> = [];
    const mediaExts = new Set<string>();

    const { shapesXml, background } = translateSvg(svg, {
        emuPerPx: layout.emuPerPx,
        offsetX: layout.offsetX,
        offsetY: layout.offsetY,
        linkRel: (url) => {
            let id = linkIds.get(url);
            if (id === undefined) {
                id = `rId${slideRels.length + 2}`;
                linkIds.set(url, id);
                slideRels.push({ id, type: REL_TYPE.hyperlink, target: url, mode: 'External' });
            }
            return id;
        },
        imageRel: (bytes, ext) => {
            const n = media.length + 1;
            const id = `rId${slideRels.length + 2}`;
            media.push({ path: `ppt/media/image${n}.${ext}`, bytes });
            mediaExts.add(ext);
            slideRels.push({ id, type: REL_TYPE.image, target: `../media/image${n}.${ext}` });
            return id;
        },
        onWarning: options.onWarning ?? defaultSink,
    });

    // Insertion order is the zip's entry order (ooxml.ts PART_ORDER).
    const parts: Record<string, string | Uint8Array> = {
        '[Content_Types].xml': contentTypesXml(mediaExts),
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
        'ppt/slides/_rels/slide1.xml.rels': slideRelsXml(slideRels),
        'ppt/theme/theme1.xml': themeXml(),
        'ppt/presProps.xml': presPropsXml(),
        'ppt/viewProps.xml': viewPropsXml(),
        'ppt/tableStyles.xml': tableStylesXml(),
    };
    for (const m of media) parts[m.path] = m.bytes;
    return zipParts(parts, generated);
}

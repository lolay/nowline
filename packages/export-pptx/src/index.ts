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

import type {
    ExportInputs,
    MarginSides,
    PageMargin,
    PageSize,
    PptxPageSize,
} from '@nowline/export-core';
import {
    MAX_SLIDE_PT,
    MIN_SLIDE_PT,
    namedMarginFractions,
    parseMargin,
    parsePptxPageSize,
    pptxSlideSize,
    resolveMargin,
    slideLayoutsFor,
    slideLimitError,
    toPptxPageSize,
    validateMargin,
    withinSlideLimits,
} from '@nowline/export-core';
import { createMediaStore, createSlideRels, deckParts } from './ooxml.js';
import { parseSvg, svgContentSize } from './svg-parse.js';
import { translateSvg } from './translate.js';
import { zipParts } from './zip.js';

export interface PptxOptions {
    /**
     * Slide size, parsed or as `--page-size` takes it for pptx: `widescreen`
     * (16:9), `standard` (4:3), `google`, a ratio at 7.5 in tall, `WxH` with a
     * unit, or `content`. A slide has no orientation: its shape is the size as
     * written. A PDF preset is an error. Omitted: `widescreen`, 960 × 540 pt.
     */
    pageSize?: PageSize | string;
    /**
     * Slide margin: four sides in points, a named margin (`blank`,
     * `title-and-content`, `title-only`), or a string in the `--margin`
     * grammar. Omitted: `blank`, 36 pt on every side.
     */
    margin?: PageMargin | string;
    /** `core.xml` and zip dates; then `inputs.today`, then 2026-01-05. */
    generated?: Date;
    /** Omitted: the roadmap's title, then `Nowline Roadmap`. */
    title?: string;
    /** Omitted: the roadmap's author; left out when there is none. */
    author?: string;
    /** Lossy-translation notices. Omitted: stderr, else `console.warn`. */
    onWarning?: (message: string) => void;
    /**
     * A paged export (specs/paged-export.md D6): the scale every slide draws
     * at, from `planPages`. With it, each SVG is one slide, top-aligned in the
     * area inside the margins and centered across it. Ignored for one SVG.
     */
    pagedScale?: number;
}

/** A fixed slide a paged export packs into: its size and the area inside the margins. */
export interface SlideGeometry {
    slideWidthPt: number;
    slideHeightPt: number;
    margin: MarginSides;
    printableWidthPt: number;
    printableHeightPt: number;
}

/**
 * The fixed slide `exportPptx` draws on, for `planPages`; null for a
 * `content` slide, which grows to its content and never splits. Throws on a
 * size or margin `exportPptx` would reject.
 */
export function slideGeometry(
    options: Pick<PptxOptions, 'pageSize' | 'margin'> = {},
): SlideGeometry | null {
    const pageSize = slidePageSize(options.pageSize);
    if (pageSize.kind === 'content') return null;
    const margin = slideMargin(options.margin);
    const { widthPt, heightPt } = pptxSlideSize(pageSize);
    if (!withinSlideLimits(widthPt, heightPt)) throw slideLimitError(widthPt, heightPt);
    const sides = resolveMargin(margin, { widthPt, heightPt }, slideLayoutsFor(pageSize));
    validateMargin(sides, { widthPt, heightPt });
    return {
        slideWidthPt: widthPt,
        slideHeightPt: heightPt,
        margin: sides,
        printableWidthPt: widthPt - (sides.left + sides.right),
        printableHeightPt: heightPt - (sides.top + sides.bottom),
    };
}

function slidePageSize(pageSize: PptxOptions['pageSize']): PptxPageSize {
    return typeof pageSize === 'string'
        ? parsePptxPageSize(pageSize)
        : pageSize
          ? toPptxPageSize(pageSize)
          : DEFAULT_PAGE;
}

function slideMargin(margin: PptxOptions['margin']): PageMargin {
    return typeof margin === 'string' ? parseMargin(margin, 'pptx') : (margin ?? 'blank');
}

const PX_TO_PT = 0.75;
const EMU_PER_PT = 12700;
const DEFAULT_PAGE: PptxPageSize = { kind: 'preset', name: 'widescreen' };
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
 * slide scales the content up or down to fit inside the margins and centers it
 * there; `content` keeps the content at its size (shrunk only to PowerPoint's
 * 56 in maximum) and adds the margins around it. A named margin resolves
 * against the slide: on a `content` slide its fractions size the slide so the
 * content fills the layout's body area exactly.
 */
export function layoutSlide(
    contentPx: { width: number; height: number },
    options: Pick<PptxOptions, 'pageSize' | 'margin'> = {},
): SlideLayout {
    const pageSize = slidePageSize(options.pageSize);
    const margin = slideMargin(options.margin);
    const contentW = contentPx.width * PX_TO_PT;
    const contentH = contentPx.height * PX_TO_PT;

    let slideW: number;
    let slideH: number;
    let k: number;
    let sides: MarginSides;
    if (pageSize.kind === 'content') {
        ({ slideW, slideH, k, sides } = contentSlide(contentW, contentH, margin));
    } else {
        ({ widthPt: slideW, heightPt: slideH } = pptxSlideSize(pageSize));
        if (!withinSlideLimits(slideW, slideH)) throw slideLimitError(slideW, slideH);
        sides = resolveMargin(
            margin,
            { widthPt: slideW, heightPt: slideH },
            slideLayoutsFor(pageSize),
        );
        validateMargin(sides, { widthPt: slideW, heightPt: slideH });
        // `left + right` is exactly `2 × margin` for equal sides, so a one-value
        // margin scales the content exactly as it always did.
        k = Math.min(
            (slideW - (sides.left + sides.right)) / contentW,
            (slideH - (sides.top + sides.bottom)) / contentH,
        );
    }
    // Centered in the area inside the margins: `left + (W − l − r − w) / 2`,
    // written so equal sides add an exact 0 to the old `(W − w) / 2`.
    const offsetXpt = (slideW - contentW * k + (sides.left - sides.right)) / 2;
    const offsetYpt = (slideH - contentH * k + (sides.top - sides.bottom)) / 2;
    return {
        slideWidthEmu: Math.round(slideW * EMU_PER_PT),
        slideHeightEmu: Math.round(slideH * EMU_PER_PT),
        emuPerPx: 9525 * k,
        offsetX: Math.round(offsetXpt * EMU_PER_PT),
        offsetY: Math.round(offsetYpt * EMU_PER_PT),
    };
}

/**
 * A `content` slide: the content at its size, shrunk only to keep the slide
 * within 56 in, plus the margins, and at least 1 in each way. Point margins
 * add to the content; a named margin's fractions size the slide so the
 * content fills that fraction of it (PowerPoint's layouts: a content slide is
 * never `google`).
 */
function contentSlide(
    contentW: number,
    contentH: number,
    margin: PageMargin,
): { slideW: number; slideH: number; k: number; sides: MarginSides } {
    if (typeof margin === 'string' && margin !== 'blank') {
        const f = namedMarginFractions(margin, 'office');
        const freeW = 1 - (f.left + f.right);
        const freeH = 1 - (f.top + f.bottom);
        const k = Math.min(1, (MAX_SLIDE_PT * freeW) / contentW, (MAX_SLIDE_PT * freeH) / contentH);
        const slideW = Math.max(MIN_SLIDE_PT, (contentW * k) / freeW);
        const slideH = Math.max(MIN_SLIDE_PT, (contentH * k) / freeH);
        return {
            slideW,
            slideH,
            k,
            sides: resolveMargin(margin, { widthPt: slideW, heightPt: slideH }),
        };
    }
    const sides = resolveMargin(margin, { widthPt: 0, heightPt: 0 });
    // Margins that alone fill PowerPoint's largest slide leave no room for content.
    validateMargin(sides, { widthPt: MAX_SLIDE_PT, heightPt: MAX_SLIDE_PT });
    const k = Math.min(
        1,
        (MAX_SLIDE_PT - (sides.left + sides.right)) / contentW,
        (MAX_SLIDE_PT - (sides.top + sides.bottom)) / contentH,
    );
    return {
        slideW: Math.max(MIN_SLIDE_PT, contentW * k + (sides.left + sides.right)),
        slideH: Math.max(MIN_SLIDE_PT, contentH * k + (sides.top + sides.bottom)),
        k,
        sides,
    };
}

/**
 * One layout per slide of a paged export: one scale (`pagedScale`) for every
 * slide, so a date sits at the same x on each, and top-aligned, so the axis
 * sits at the same y.
 */
function pagedLayouts(pages: readonly string[], options: PptxOptions): SlideLayout[] {
    const geometry = slideGeometry(options);
    if (!geometry) {
        throw new TypeError('@nowline/export-pptx: a content-sized slide holds the whole roadmap');
    }
    return pages.map((svg) => {
        const size = svgContentSize(parseSvg(svg));
        const k =
            options.pagedScale ??
            Math.min(
                geometry.printableWidthPt / (size.width * PX_TO_PT),
                geometry.printableHeightPt / (size.height * PX_TO_PT),
            );
        const left =
            geometry.margin.left + (geometry.printableWidthPt - size.width * PX_TO_PT * k) / 2;
        return {
            slideWidthEmu: Math.round(geometry.slideWidthPt * EMU_PER_PT),
            slideHeightEmu: Math.round(geometry.slideHeightPt * EMU_PER_PT),
            emuPerPx: 9525 * k,
            offsetX: Math.round(left * EMU_PER_PT),
            offsetY: Math.round(geometry.margin.top * EMU_PER_PT),
        };
    });
}

function isoDate(d: Date): string {
    const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
    return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export async function exportPptx(
    inputs: ExportInputs,
    svgs: string | readonly string[],
    options: PptxOptions = {},
): Promise<Uint8Array> {
    const pages = typeof svgs === 'string' ? [svgs] : svgs;
    if (pages.length === 0) throw new TypeError('@nowline/export-pptx: no slides to export');
    const layouts =
        pages.length === 1
            ? [layoutSlide(svgContentSize(parseSvg(pages[0])), options)]
            : pagedLayouts(pages, options);
    const layout = layouts[0];
    const generated = options.generated ?? inputs.today ?? DEFAULT_DATE;
    const header = inputs.model.header;
    const author = options.author ?? header.author;

    // Media parts follow the fixed parts, numbered in first-occurrence order
    // and shared by every slide that shows the same bytes.
    const media = createMediaStore();
    // Slide relationships from rId2 up, one per distinct hyperlink URL or
    // image, in first-occurrence document order (the translator walks in
    // that order).
    const slides = pages.map((svg, i) => {
        const rels = createSlideRels(media);
        const { shapesXml, background } = translateSvg(svg, {
            emuPerPx: layouts[i].emuPerPx,
            offsetX: layouts[i].offsetX,
            offsetY: layouts[i].offsetY,
            linkRel: rels.link,
            imageRel: rels.image,
            onWarning: options.onWarning ?? defaultSink,
        });
        return { shapesXml, background, rels: rels.items };
    });

    // Insertion order is the zip's entry order (ooxml.ts partOrder).
    const parts = deckParts({
        core: {
            title: options.title ?? (header.title || 'Nowline Roadmap'),
            author: author || undefined,
            date: isoDate(generated),
        },
        slideWidthEmu: layout.slideWidthEmu,
        slideHeightEmu: layout.slideHeightEmu,
        slides,
        media,
    });
    return zipParts(parts, generated);
}

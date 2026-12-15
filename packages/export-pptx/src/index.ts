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
    const pageSize =
        typeof options.pageSize === 'string'
            ? parsePptxPageSize(options.pageSize)
            : options.pageSize
              ? toPptxPageSize(options.pageSize)
              : DEFAULT_PAGE;
    const margin: PageMargin =
        typeof options.margin === 'string'
            ? parseMargin(options.margin, 'pptx')
            : (options.margin ?? 'blank');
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

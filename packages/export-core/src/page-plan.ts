// The scale and page count of a paged export (specs/paged-export.md D6).
// Format-neutral: the caller says how many points a model px prints as and
// how many pages a page height packs into (layout's `paginate`), so this
// module needs no layout types.

/** The smallest regular text in a roadmap: item meta and marker labels, in model px. */
export const LABEL_PX = 10;

/** Readability floors for a {@link LABEL_PX} label, in points (D6, Q1). */
export const PAGE_FLOOR_PT = { pdf: 6, pptx: 8 } as const;

export type PagedFormat = keyof typeof PAGE_FLOOR_PT;

/**
 * A width-limited roadmap (one too wide to reach the floor at any page count)
 * splits only when that grows its text by at least this factor over one page:
 * a split that leaves the text about the same size only costs pages.
 */
export const MIN_SPLIT_GAIN = 1.2;

export interface PlanPagesInput {
    format: PagedFormat;
    /** The roadmap's size in model px. */
    contentWidthPx: number;
    contentHeightPx: number;
    /** The page's printable area (inside the margins), in points. */
    printableWidthPt: number;
    printableHeightPt: number;
    /** Points per model px: 1 for PDF, 0.75 for pptx. */
    ptPerPx: number;
    /** The largest scale allowed: 1 for PDF (it never enlarges), unbounded for pptx. */
    maxScale?: number;
    /** False when the export may not split (PDF `--pages 1`, a `content` page size). */
    split: boolean;
    /** How many pages the roadmap packs into at a page height in model px. */
    countPages: (pageHeightPx: number) => number;
}

export interface PagePlanResult {
    /** The scale every page draws at. */
    scale: number;
    /** The page height in model px at that scale; pass it to `paginate`. */
    pageHeightPx: number;
    /** False: one page, drawn exactly as a single-page export always was. */
    split: boolean;
    /** Notices for `onNotice`: the width-limited case. */
    notices: string[];
}

/**
 * Choose the scale and whether to split (D6 steps 1 to 4):
 * 1. k1 is the single-page fit.
 * 2. One page when the label at k1 meets the floor, when the export may not
 *    split, or when the width binds (more pages wouldn't enlarge the text).
 * 3. Otherwise N is the page count at the floor scale (or the width fit, if
 *    smaller), and the scale is the largest that still packs into N pages.
 * 4. When the width fit is below the floor, every page draws at the width fit
 *    and a notice says so; when that wouldn't grow the text by
 *    {@link MIN_SPLIT_GAIN} over one page, it stays one page (with the notice).
 */
export function planPages(input: PlanPagesInput): PagePlanResult {
    const maxScale = input.maxScale ?? Number.POSITIVE_INFINITY;
    const widthFit = Math.min(
        maxScale,
        input.printableWidthPt / (input.contentWidthPx * input.ptPerPx),
    );
    const heightFit = input.printableHeightPt / (input.contentHeightPx * input.ptPerPx);
    const k1 = Math.min(widthFit, heightFit);
    const floorPt = PAGE_FLOOR_PT[input.format];
    const floorScale = floorPt / (LABEL_PX * input.ptPerPx);
    const heightAt = (k: number): number => input.printableHeightPt / (k * input.ptPerPx);
    const single: PagePlanResult = {
        scale: k1,
        pageHeightPx: heightAt(k1),
        split: false,
        notices: [],
    };
    if (!input.split) return single;
    const labelAt = (k: number): number => LABEL_PX * k * input.ptPerPx;
    if (labelAt(k1) >= floorPt - 1e-9 || k1 >= widthFit) {
        return { ...single, notices: widthNotice(input, widthFit, floorPt, floorScale) };
    }

    const kF = Math.min(floorScale, widthFit);
    if (kF < floorScale && kF < k1 * MIN_SPLIT_GAIN) {
        return { ...single, notices: widthNotice(input, widthFit, floorPt, floorScale) };
    }
    const n = input.countPages(heightAt(kF));
    // The largest scale <= the width fit that keeps n pages; packing is monotone in the scale.
    let lo = kF;
    let hi = widthFit;
    if (input.countPages(heightAt(hi)) > n) {
        for (let step = 0; step < 40 && hi - lo > 1e-6; step++) {
            const mid = (lo + hi) / 2;
            if (input.countPages(heightAt(mid)) <= n) lo = mid;
            else hi = mid;
        }
    } else {
        lo = hi;
    }
    return {
        scale: lo,
        pageHeightPx: heightAt(lo),
        split: n > 1,
        notices: widthNotice(input, widthFit, floorPt, floorScale),
    };
}

function widthNotice(
    input: PlanPagesInput,
    widthFit: number,
    floorPt: number,
    floorScale: number,
): string[] {
    if (widthFit >= floorScale - 1e-9) return [];
    const pt = LABEL_PX * widthFit * input.ptPerPx;
    const px = Math.round(input.contentWidthPx).toLocaleString('en-US');
    const fixes =
        input.format === 'pdf'
            ? 'try a wider --page-size, --orientation landscape, or --width'
            : 'try a wider --page-size, or --width';
    return [
        `${input.format}: labels draw at ${pt.toFixed(1)} pt, below the ${floorPt} pt floor, because the roadmap is ${px} px wide; ${fixes}`,
    ];
}

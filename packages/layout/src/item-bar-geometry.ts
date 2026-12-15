// Item-bar internal geometry — the "rails" inside an item rectangle:
// caption text (title + meta), label chips along the bottom, status
// dot at the upper-right, footnote indicators just left of the dot,
// and the link icon tile at the bottom-right.
//
// These metrics are shared between layout (label-chip placement,
// future content-aware width estimation) and renderer (text baselines
// + glyph positions). Keeping them in one module means a single edit
// re-skins every item bar consistently — the alternative is hunting
// matching `+ 12`s across two packages.
//
// Coordinate convention: every offset is **relative to the item's
// `box`** (`box.x` for X, `box.y` for Y), with `box.height` /
// `box.width` used as the "right edge" / "bottom edge" anchor where
// noted.

import { type FootnoteRun, footnoteRun } from './footnote-run.js';

// ---- Caption (title + meta text) ---------------------------------

/** Horizontal inset (px) for the caption's left edge inside the bar. */
export const ITEM_CAPTION_INSET_X_PX = 12;

/**
 * When the bar's title would overflow to the right, layout sets
 * `textSpills` and the caption renders to the RIGHT of the bar; this
 * is the gap (px) between the bar's right edge and the spilled
 * caption.
 */
export const ITEM_CAPTION_SPILL_GAP_PX = 6;

/**
 * The gutter (px) kept between a spilled cluster and the next bar on the row:
 * the row packer adds it to the cluster's right edge, and a caption placed in
 * the gap of an item with breaks keeps the same clearance before the next
 * stretch.
 */
export const ITEM_SPILL_GUTTER_PX = 6;

/** Baseline Y of the title text relative to the bar's top. */
export const ITEM_CAPTION_TITLE_BASELINE_OFFSET_PX = 20;

/** Baseline Y of the meta text (second line) relative to the bar's top. */
export const ITEM_CAPTION_META_BASELINE_OFFSET_PX = 38;

/** Font size (px) of the title text. */
export const ITEM_CAPTION_TITLE_FONT_SIZE_PX = 13;

/** Font size (px) of the meta text. */
export const ITEM_CAPTION_META_FONT_SIZE_PX = 11;

/**
 * Size (px) of an item's `icon:` at the head of its title's first line
 * (specs/rendering.md "Entity icons"). The title's line 1 narrows by it and
 * `ENTITY_ICON_GAP_PX`.
 */
export const ITEM_TITLE_ICON_SIZE_PX = 12;

/**
 * Size (px) of a size's, person's or team's `icon:` ahead of its token in
 * an item's meta line.
 */
export const ITEM_META_ICON_SIZE_PX = 11;

/**
 * Size (px) of a status's `icon:` in the status dot's place, centred on
 * the dot's centre: the dot's diameter, so the icon takes exactly the room
 * the dot's inset and the spill column reserve for it.
 */
export const ITEM_STATUS_ICON_SIZE_PX = 10;

/**
 * Baseline-to-baseline pitch (px) between consecutive TITLE lines when
 * a long title word-wraps inside the bar. The meta line sits one more
 * pitch below the last title line for every extra title line, see
 * `itemCaptionMetaBaselineOffset`.
 */
export const ITEM_CAPTION_TITLE_LINE_HEIGHT_PX = 16;

/**
 * Most title lines layout will wrap a title onto inside the bar. A
 * title that needs more than this spills to the right of the bar as a
 * single line instead.
 */
export const ITEM_CAPTION_TITLE_MAX_LINES = 2;

/**
 * Baseline Y (px from the bar's top) of the meta line when the title
 * occupies `lineCount` lines. One line gives the classic
 * `ITEM_CAPTION_META_BASELINE_OFFSET_PX`; each extra title line pushes
 * the meta baseline down by `ITEM_CAPTION_TITLE_LINE_HEIGHT_PX`.
 */
export function itemCaptionMetaBaselineOffset(lineCount: number): number {
    return (
        ITEM_CAPTION_META_BASELINE_OFFSET_PX +
        (Math.max(1, lineCount) - 1) * ITEM_CAPTION_TITLE_LINE_HEIGHT_PX
    );
}

/**
 * Baseline Y (px from the bar's top) of the LAST caption line: the
 * meta line when the item has one, otherwise the final title line.
 * Anything stacked below the caption (label chips) must clear this.
 */
export function itemCaptionLastBaselineOffset(lineCount: number, hasMeta: boolean): number {
    if (hasMeta) return itemCaptionMetaBaselineOffset(lineCount);
    return (
        ITEM_CAPTION_TITLE_BASELINE_OFFSET_PX +
        (Math.max(1, lineCount) - 1) * ITEM_CAPTION_TITLE_LINE_HEIGHT_PX
    );
}

/**
 * Extra bar height (px) a wrapped title needs on top of the default
 * `bandwidth`. The default bar is sized so the caption's last baseline
 * is at most `ITEM_CAPTION_META_BASELINE_OFFSET_PX`; anything below
 * that grows the bar by the overshoot:
 *
 *   - 1 title line (with or without meta): 0.
 *   - 2 title lines, no meta: line 2 lands at baseline 36, so 0.
 *   - 2 title lines + meta: meta baseline 54, so 16.
 *
 * The same number is the row-pitch increase for the bar's row.
 */
export function computeTitleBarExtra(lineCount: number, hasMeta: boolean): number {
    return Math.max(
        0,
        itemCaptionLastBaselineOffset(lineCount, hasMeta) - ITEM_CAPTION_META_BASELINE_OFFSET_PX,
    );
}

// ---- Status dot (upper-right glyph) ------------------------------

/** Distance (px) from the bar's right edge to the dot's center. */
export const ITEM_STATUS_DOT_INSET_RIGHT_PX = 12;

/** Distance (px) from the bar's top edge to the dot's center. */
export const ITEM_STATUS_DOT_INSET_TOP_PX = 12;

/** Radius (px) of the status dot. */
export const ITEM_STATUS_DOT_RADIUS_PX = 5;

// ---- Footnote indicators (numbers next to status dot) ------------

/**
 * X offset (px from bar's right edge) where the footnote run's right end
 * sits (`text-anchor: end`). Tuned to leave room for the status dot.
 */
export const ITEM_FOOTNOTE_INDICATOR_INSET_RIGHT_PX = 22;

/**
 * Where the footnote run's right end sits, in px from the bar's right edge:
 * `ITEM_FOOTNOTE_INDICATOR_INSET_RIGHT_PX`, left of the status dot, or, with
 * `hide:status`, the dot's own right edge (7), so the run takes the dot's
 * place. Layout and the renderer both place the run with it.
 */
export function itemFootnoteInsetRightPx(hasStatusDot = true): number {
    return hasStatusDot
        ? ITEM_FOOTNOTE_INDICATOR_INSET_RIGHT_PX
        : ITEM_STATUS_DOT_INSET_RIGHT_PX - ITEM_STATUS_DOT_RADIUS_PX;
}

/** Baseline Y (px from bar's top) for footnote indicator digits. */
export const ITEM_FOOTNOTE_INDICATOR_BASELINE_OFFSET_PX = 14;

/**
 * Font size (px) of the footnote run. The renderer paints it at this size
 * and layout measures it with it (to find the cluster's left edge), so
 * both read the same constant.
 */
export const ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX = 10;

// ---- Link icon tile (bottom-right) -------------------------------

/** Side length (px) of the square link-icon tile. */
export const ITEM_LINK_ICON_TILE_SIZE_PX = 14;

/** Distance (px) from the bar's right/bottom edges to the tile's edge. */
export const ITEM_LINK_ICON_INSET_PX = 6;

/**
 * Horizontal gap (px) between the link-icon tile's right edge and the
 * start of the caption text when both render inside the bar.
 */
export const ITEM_LINK_ICON_TO_CAPTION_GAP_PX = 4;

/**
 * The item carries an inline `after:DATE` glyph, on a bar of the given
 * painted width. Passed to `itemCaptionInsetX` so the glyph, not just
 * the link tile, reserves room at the caption's left edge.
 */
export interface ItemCaptionAfterGlyph {
    /** Painted bar width (px): `box.width`. Decides whether the glyph spills. */
    barWidth: number;
}

/**
 * Left inset (px) of the in-bar caption from the bar's left edge. It is
 * `ITEM_CAPTION_INSET_X_PX` normally, pushed right past the link-icon
 * tile (and its gap) when the bar carries a link icon, and pushed right
 * past the `after:` inline-date glyph (and a gap) when the bar carries
 * one INSIDE it:
 *
 *   - no link icon, no glyph: 12
 *   - link icon, no glyph: 24
 *   - glyph, no link icon: 22 (the glyph spans 6..18, plus a 4 px gap)
 *   - glyph and link icon: 40 (the glyph spans 24..36, plus a 4 px gap)
 *
 * A glyph on a bar narrower than `MIN_BAR_WIDTH_FOR_INLINE_DATE_PX`
 * spills out of the bar to the left and reserves nothing.
 *
 * `hasLinkIcon` is the same flag `computeItemInlineDatePins` places the
 * glyph with, and the glyph's right edge comes from the same helper
 * (`itemAfterGlyphInsideLeftX`), so the inset and the glyph can't
 * disagree. The inset applies to every caption line, not only line 1,
 * so the caption's left edge stays straight.
 */
export function itemCaptionInsetX(
    hasLinkIcon: boolean,
    afterGlyph?: ItemCaptionAfterGlyph,
): number {
    let inset = ITEM_CAPTION_INSET_X_PX;
    if (hasLinkIcon) {
        const linkColumn =
            ITEM_LINK_ICON_INSET_PX +
            ITEM_LINK_ICON_TILE_SIZE_PX +
            ITEM_LINK_ICON_TO_CAPTION_GAP_PX -
            ITEM_CAPTION_INSET_X_PX;
        inset = ITEM_CAPTION_INSET_X_PX + Math.max(0, linkColumn);
    }
    if (afterGlyph && !inlineDateGlyphSpills(afterGlyph.barWidth)) {
        // Offsets from a left edge of 0, so the numbers are exact integers.
        const glyphRight =
            itemAfterGlyphInsideLeftX(0, hasLinkIcon) + INLINE_DATE_GLYPH_TILE_SIZE_PX;
        inset = Math.max(inset, glyphRight + ITEM_DECORATION_SPILL_GAP_PX);
    }
    return inset;
}

// ---- Narrow-bar decoration spill --------------------------------

/**
 * Horizontal gap (px) between consecutive decorations (status dot,
 * link icon, footnote, title) when they spill into the column to
 * the right of a bar that's too narrow to host them inside.
 */
export const ITEM_DECORATION_SPILL_GAP_PX = 4;

/**
 * Minimum bar width (px) at which the status dot sits INSIDE the bar:
 * the dot's centre is `ITEM_STATUS_DOT_INSET_RIGHT_PX` from the right
 * edge, so a bar of twice that width has the same air on both sides
 * of it (the centre sits mid-bar). A narrower bar would crowd the
 * dot against its left edge, so the dot spills into the caption
 * column to the right of the bar instead.
 */
export const MIN_BAR_WIDTH_FOR_DOT_PX = 2 * ITEM_STATUS_DOT_INSET_RIGHT_PX;

/**
 * Minimum bar width (px) needed to host the link-icon tile AND the
 * status dot inside the bar with at least
 * `ITEM_DECORATION_SPILL_GAP_PX` of breathing room between them.
 * Below this, the link icon would visually collide with (or push
 * into) the dot's column, so the icon spills out and renders ahead
 * of the (also-spilled) title.
 */
export const MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX =
    ITEM_LINK_ICON_INSET_PX +
    ITEM_LINK_ICON_TILE_SIZE_PX +
    ITEM_DECORATION_SPILL_GAP_PX +
    ITEM_STATUS_DOT_INSET_RIGHT_PX +
    ITEM_STATUS_DOT_RADIUS_PX;

/**
 * True when a bar of painted width `barWidth` is too narrow for the link
 * tile inside: below `MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX` beside the dot, or
 * with `hide:status` below the tile and its inset on both sides (26), so
 * the tile spills (and the caption with it). The one threshold layout reads.
 */
export function itemLinkIconSpills(barWidth: number, hasStatusDot = true): boolean {
    const min = hasStatusDot
        ? MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX
        : 2 * ITEM_LINK_ICON_INSET_PX + ITEM_LINK_ICON_TILE_SIZE_PX;
    return barWidth < min;
}

/**
 * Bar width (px) below which the footnote run always spills while the
 * status dot draws: its right end sits `ITEM_FOOTNOTE_INDICATOR_INSET_RIGHT_PX`
 * in, so a narrower bar has no room left of it. With `hide:status` the
 * threshold is `itemFootnoteInsetRightPx(false) + 1` (8). A wider bar hosts the run only when it fits
 * (`itemFootnoteRun`).
 */
export const MIN_BAR_WIDTH_FOR_FOOTNOTE_PX = ITEM_FOOTNOTE_INDICATOR_INSET_RIGHT_PX + 1;

/** What decides where an item's footnote run goes. */
export interface ItemFootnoteRunInputs {
    /** Footnote numbers, ascending. */
    numbers: readonly number[];
    /** Painted bar width (px). */
    barWidth: number;
    hasLinkIcon: boolean;
    /** The item has an inline `after:DATE` glyph. */
    hasAfterGlyph: boolean;
    /** The item has an inline `before:DATE` glyph. */
    hasBeforeGlyph: boolean;
    /** False when `hide:status` leaves the dot out; omitted means it draws. */
    hasStatusDot?: boolean;
}

/** An item's footnote run, and whether it moved into the spill column. */
export interface ItemFootnoteRun extends FootnoteRun {
    spills: boolean;
}

/**
 * Room (px) for the footnote run in the bar's top row: from the left-hand
 * decorations that stay inside the bar (the link tile, the `after:`
 * glyph, else the bar's own left edge) to the run's right end, less the
 * `before:` glyph that sits left of the run. The run never draws left of
 * the bar.
 */
function itemFootnoteRunRoomPx(opts: ItemFootnoteRunInputs): number {
    const { barWidth } = opts;
    const linkInside = opts.hasLinkIcon && !itemLinkIconSpills(barWidth, opts.hasStatusDot);
    const glyphsInside = !inlineDateGlyphSpills(barWidth);
    let leftX = 0;
    if (linkInside) {
        leftX =
            ITEM_LINK_ICON_INSET_PX + ITEM_LINK_ICON_TILE_SIZE_PX + ITEM_DECORATION_SPILL_GAP_PX;
    }
    if (opts.hasAfterGlyph && glyphsInside) {
        leftX = Math.max(
            leftX,
            itemAfterGlyphInsideLeftX(0, linkInside) +
                INLINE_DATE_GLYPH_TILE_SIZE_PX +
                INLINE_DATE_GLYPH_GAP_PX,
        );
    }
    const beforeReserve =
        opts.hasBeforeGlyph && glyphsInside
            ? INLINE_DATE_GLYPH_TILE_SIZE_PX + INLINE_DATE_GLYPH_GAP_PX
            : 0;
    return barWidth - itemFootnoteInsetRightPx(opts.hasStatusDot) - leftX - beforeReserve;
}

/**
 * Where an item's footnotes go (specs/rendering.md § Item Bars, "Footnote
 * run"): the run (`footnoteRunText`) in the bar's top row when it fits,
 * else the spill column beside the caption. Undefined without footnotes.
 * Layout and the caption fit read this one decision, and the renderer
 * paints its `text`.
 */
export function itemFootnoteRun(opts: ItemFootnoteRunInputs): ItemFootnoteRun | undefined {
    const run = footnoteRun(opts.numbers, ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX);
    if (!run) return undefined;
    const fitsInside =
        opts.barWidth >= itemFootnoteInsetRightPx(opts.hasStatusDot) + 1 &&
        run.width <= itemFootnoteRunRoomPx(opts);
    return { ...run, spills: !fitsInside };
}

/** Width (px) of the run when it sits inside the bar; 0 when spilled or absent. */
export function itemFootnoteRunInsideWidth(footnoteRun: ItemFootnoteRun | undefined): number {
    return footnoteRun && !footnoteRun.spills ? footnoteRun.width : 0;
}

/** What sits in a bar's spill column, in reading order. */
export interface SpillClusterInput {
    /** The bar's visual right edge. */
    barRightX: number;
    /** The link icon spilled out of the bar. */
    iconSpills: boolean;
    /** The spilled caption's width (its widest title line or the meta line), or null when it stays in the bar. */
    captionWidth: number | null;
    /** Width (px) of the spilled footnote run; 0 when it stays in the bar or is absent. */
    footnoteWidth: number;
    /** The status dot spilled out of the bar. */
    dotSpills: boolean;
}

/** Where each part of a spill column sits; null for a part that is not in it. */
export interface SpillCluster {
    iconSpillX: number | null;
    captionX: number | null;
    footnoteSpillStartX: number | null;
    dotSpillCx: number | null;
    /** Right edge of the last part, or the column's start when it is empty. */
    rightX: number;
}

/**
 * Lay out a bar's spill column `[icon?] [caption?] [¹²?] [dot?]` from
 * `ITEM_CAPTION_SPILL_GAP_PX` past the bar, one `ITEM_DECORATION_SPILL_GAP_PX`
 * between the parts that are present and none after the last. The item
 * measure reads it to cap a caption at the chart's end, and `sequenceItem`
 * places the parts with it.
 */
export function layoutSpillCluster(input: SpillClusterInput): SpillCluster {
    let cursor = input.barRightX + ITEM_CAPTION_SPILL_GAP_PX;
    // A gap goes in only once something is already in the column, so the
    // cluster leaves no dangling gap past its last part.
    let needGap = false;
    let iconSpillX: number | null = null;
    if (input.iconSpills) {
        iconSpillX = cursor;
        cursor = iconSpillX + ITEM_LINK_ICON_TILE_SIZE_PX;
        needGap = true;
    }
    let captionX: number | null = null;
    if (input.captionWidth !== null) {
        if (needGap) cursor += ITEM_DECORATION_SPILL_GAP_PX;
        captionX = cursor;
        cursor += input.captionWidth;
        needGap = true;
    }
    let footnoteSpillStartX: number | null = null;
    if (input.footnoteWidth > 0) {
        if (needGap) cursor += ITEM_DECORATION_SPILL_GAP_PX;
        footnoteSpillStartX = cursor;
        cursor += input.footnoteWidth;
        needGap = true;
    }
    let dotSpillCx: number | null = null;
    if (input.dotSpills) {
        if (needGap) cursor += ITEM_DECORATION_SPILL_GAP_PX;
        dotSpillCx = cursor + ITEM_STATUS_DOT_RADIUS_PX;
        cursor = dotSpillCx + ITEM_STATUS_DOT_RADIUS_PX;
    }
    return { iconSpillX, captionX, footnoteSpillStartX, dotSpillCx, rightX: cursor };
}

// ---- Inline-date glyph (after:DATE / before:DATE corner badge) ---
//
// Renders the renderer's built-in `calendar` SVG at top-LEFT (`after`)
// or top-RIGHT (`before`) of the entity bar. Sized as a sibling of
// the status dot and footnote indicators (smaller than the link tile)
// so the top-decoration row stays visually unified. See
// specs/rendering.md "Inline-date glyph".

/** Side length (px) of the inline-date calendar glyph tile. */
export const INLINE_DATE_GLYPH_TILE_SIZE_PX = 12;

/** Distance (px) from the bar's left edge to the glyph's left edge
 *  when the glyph sits at the leftmost top-decoration slot (no link
 *  icon present). */
export const INLINE_DATE_GLYPH_INSET_LEFT_PX = 6;

/** Distance (px) from the bar's right edge to the glyph's right edge
 *  when the glyph sits at the rightmost top-decoration slot (no
 *  status dot or footnote present). */
export const INLINE_DATE_GLYPH_INSET_RIGHT_PX = 6;

/** Distance (px) from the bar's top edge to the glyph's top edge. */
export const INLINE_DATE_GLYPH_INSET_TOP_PX = 5;

/** Horizontal gap (px) between the inline-date glyph and an adjacent
 *  decoration (link icon on the left, status dot / footnote indicator
 *  on the right). Matches the existing decoration spill gap so the
 *  top-decoration row reads as one rhythm. */
export const INLINE_DATE_GLYPH_GAP_PX = ITEM_DECORATION_SPILL_GAP_PX;

/**
 * Minimum bar width (px) needed to host the inline-date glyph inside
 * the bar. Below this, the glyph spills:
 *   - `before:` glyph spills RIGHT into the column the status dot
 *     uses (same family of decorations, same step pitch).
 *   - `after:` glyph spills LEFT of the bar's leading edge so the
 *     side semantics (after vs before) stay readable in the spill.
 *
 * The threshold reserves room for the glyph itself plus a small
 * clearance from the link-icon column (when present) so the two
 * glyphs don't overlap inside narrow bars.
 */
export const MIN_BAR_WIDTH_FOR_INLINE_DATE_PX =
    INLINE_DATE_GLYPH_INSET_LEFT_PX +
    INLINE_DATE_GLYPH_TILE_SIZE_PX +
    INLINE_DATE_GLYPH_GAP_PX +
    INLINE_DATE_GLYPH_TILE_SIZE_PX +
    INLINE_DATE_GLYPH_INSET_RIGHT_PX;

/**
 * True when a bar of painted width `barWidth` is too narrow to host the
 * inline-date glyph inside, so it spills (`before:` right, `after:` left).
 * The one threshold behind the glyph's `spilled` flag and the caption
 * inset's decision to reserve room for it.
 */
export function inlineDateGlyphSpills(barWidth: number): boolean {
    return barWidth < MIN_BAR_WIDTH_FOR_INLINE_DATE_PX;
}

/**
 * Left x of the `after:` inline-date glyph when it sits INSIDE the bar,
 * for a bar whose left edge is at `leftEdge`:
 *
 *   - no link icon: the glyph sits at the leftmost top-decoration slot,
 *     `INLINE_DATE_GLYPH_INSET_LEFT_PX` (6) from the edge
 *   - link icon: one `INLINE_DATE_GLYPH_GAP_PX` right of the tile's right
 *     edge (6 + 14 + 4 = 24 from the edge)
 *
 * The one formula behind both the glyph placement
 * (`computeItemInlineDatePins`) and the caption's left inset
 * (`itemCaptionInsetX`), so the two can never disagree. Pass
 * `leftEdge = 0` to get the offset from the bar's left edge.
 */
export function itemAfterGlyphInsideLeftX(leftEdge: number, hasLinkIcon: boolean): number {
    return hasLinkIcon
        ? leftEdge +
              ITEM_LINK_ICON_INSET_PX +
              ITEM_LINK_ICON_TILE_SIZE_PX +
              INLINE_DATE_GLYPH_GAP_PX
        : leftEdge + INLINE_DATE_GLYPH_INSET_LEFT_PX;
}

/**
 * Left x of the `before:` inline-date glyph when it sits INSIDE the bar,
 * for a bar whose right edge is at `rightEdge`. The glyph walks LEFT
 * from the rightmost top-decoration slot:
 *
 *   - the footnote run ends at (rightEdge - ITEM_FOOTNOTE_INDICATOR_INSET_RIGHT_PX)
 *     and starts its measured width further left
 *   - the status dot's left edge sits at (rightEdge - DOT_INSET_RIGHT - DOT_RADIUS)
 *   - the glyph sits one `INLINE_DATE_GLYPH_GAP_PX` further left than
 *     whichever of those is leftmost (the run wins when it is in the bar,
 *     since it is always left of the dot)
 *   - with `hide:status` the run ends where the dot did
 *     (`itemFootnoteInsetRightPx`), and with no run in the bar the glyph
 *     takes the rightmost slot, `INLINE_DATE_GLYPH_INSET_RIGHT_PX` from the edge
 *
 * The one formula behind both the glyph placement
 * (`computeItemInlineDatePins`) and the title first-line clearance
 * (`itemTitleFirstLineRightReservePx`), so the two can never disagree.
 * Pass `rightEdge = 0` to get the offset from the bar's right edge
 * (negative, inside the bar). `footnoteRunWidth` is the run's width when
 * it sits in the bar (`itemFootnoteRunInsideWidth`), 0 otherwise.
 */
export function itemBeforeGlyphInsideLeftX(
    rightEdge: number,
    footnoteRunWidth: number,
    hasStatusDot = true,
): number {
    if (footnoteRunWidth > 0) {
        const runLeft = rightEdge - itemFootnoteInsetRightPx(hasStatusDot) - footnoteRunWidth;
        return runLeft - INLINE_DATE_GLYPH_GAP_PX - INLINE_DATE_GLYPH_TILE_SIZE_PX;
    }
    if (!hasStatusDot) {
        // `hide:status`: nothing sits right of the glyph, so it takes the
        // rightmost top-decoration slot.
        return rightEdge - INLINE_DATE_GLYPH_INSET_RIGHT_PX - INLINE_DATE_GLYPH_TILE_SIZE_PX;
    }
    const dotLeftEdge = rightEdge - ITEM_STATUS_DOT_INSET_RIGHT_PX - ITEM_STATUS_DOT_RADIUS_PX;
    return dotLeftEdge - INLINE_DATE_GLYPH_GAP_PX - INLINE_DATE_GLYPH_TILE_SIZE_PX;
}

// ---- Title first-line clearance (top-right decoration cluster) ---
//
// The status dot, footnote digits and `before:` glyph all sit in the
// bar's upper-right at the title's first-line height (title baseline
// 20, cluster y roughly 5-17). Line 2 (baseline 36) and the meta line
// (baseline 38) are below the cluster, so only the FIRST title line has
// to stay clear of it; every other caption line may use the full inner
// width.

export interface ItemTitleFirstLineReserveInputs {
    /** Painted bar width (px): `box.width`. */
    barWidth: number;
    /** The item's footnote run (`itemFootnoteRun`); undefined without footnotes. */
    footnoteRun: ItemFootnoteRun | undefined;
    /** True when the item has an inline `before:DATE` glyph. */
    hasBeforeGlyph: boolean;
    /** False when `hide:status` leaves the dot out; omitted means it draws. */
    hasStatusDot?: boolean;
}

/**
 * Right-side space (px) the FIRST title line must leave free, measured
 * from the bar's right edge: the larger of the plain right inset
 * (`ITEM_CAPTION_INSET_X_PX`) and the distance to the top-right
 * cluster's left edge plus `ITEM_DECORATION_SPILL_GAP_PX` of air.
 *
 * The cluster is the leftmost of three parts, each counted only when it
 * renders INSIDE the bar (a narrow bar spills it into the column to the
 * right instead, where it can't touch the title):
 *
 *   - status dot: left edge at (right - 17); absent below
 *     `MIN_BAR_WIDTH_FOR_DOT_PX` (24) and with `hide:status`. Dot only
 *     gives 21.
 *   - footnote run: its left edge at (right - 22 - its measured width),
 *     (right - 7 - width) with `hide:status`;
 *     absent when it spills (`itemFootnoteRun`).
 *   - `before:` glyph: its left x, from `itemBeforeGlyphInsideLeftX`;
 *     absent when it spills (`MIN_BAR_WIDTH_FOR_INLINE_DATE_PX`).
 *
 * Offsets are computed from a right edge of 0 (inside the bar is
 * negative) so the common cases are exact integers.
 */
export function itemTitleFirstLineRightReservePx(opts: ItemTitleFirstLineReserveInputs): number {
    const { barWidth, footnoteRun, hasBeforeGlyph } = opts;
    const hasStatusDot = opts.hasStatusDot ?? true;
    let clusterLeft = Number.POSITIVE_INFINITY;
    if (hasStatusDot && barWidth >= MIN_BAR_WIDTH_FOR_DOT_PX) {
        clusterLeft = Math.min(
            clusterLeft,
            -(ITEM_STATUS_DOT_INSET_RIGHT_PX + ITEM_STATUS_DOT_RADIUS_PX),
        );
    }
    const insideWidth = itemFootnoteRunInsideWidth(footnoteRun);
    if (insideWidth > 0) {
        clusterLeft = Math.min(clusterLeft, -itemFootnoteInsetRightPx(hasStatusDot) - insideWidth);
    }
    if (hasBeforeGlyph && barWidth >= MIN_BAR_WIDTH_FOR_INLINE_DATE_PX) {
        clusterLeft = Math.min(
            clusterLeft,
            itemBeforeGlyphInsideLeftX(0, insideWidth, hasStatusDot),
        );
    }
    return Math.max(ITEM_CAPTION_INSET_X_PX, -clusterLeft + ITEM_DECORATION_SPILL_GAP_PX);
}

// ---- Label chips (along the bar's bottom) ------------------------

/** Height (px) of a label chip rectangle. */
export const LABEL_CHIP_HEIGHT_PX = 13;

/** Size (px) of a label's `icon:` inside its chip, ahead of the text. */
export const LABEL_CHIP_ICON_PX = 9;

/** Gap (px) between a chip's icon and its text. */
export const LABEL_CHIP_ICON_GAP_PX = 3;

/**
 * Vertical gap (px) between the top of the bottom progress strip and
 * the BOTTOM of a label chip. Keeps chips from touching the strip and
 * gives a clear visual rail.
 */
export const LABEL_CHIP_GAP_ABOVE_PROGRESS_STRIP_PX = 3;

/** Horizontal gap (px) between consecutive chips in a row. */
export const LABEL_CHIP_GAP_BETWEEN_PX = 4;

/**
 * Vertical gap (px) between two stacked chip rows when chips spill
 * outside the bar and form a multi-row column to the right.
 */
export const LABEL_CHIP_ROW_GAP_PX = 4;

/**
 * Vertical row pitch (px) for a stacked chip column — chip height +
 * inter-row gap.
 */
export const LABEL_CHIP_ROW_STEP_PX = LABEL_CHIP_HEIGHT_PX + LABEL_CHIP_ROW_GAP_PX;

/**
 * Slack budget (fraction) applied ONCE per item when chips spill
 * outside the bar. If a chip would overflow its row by less than
 * `SPILL_ROW_SLACK_FRACTION × chip.width`, the row is allowed to
 * stretch by the overflow amount and keep the chip on it instead of
 * wrapping. This rescues "lonely chip" cases where one chip just
 * barely overshoots; once the slack is consumed, no further row
 * expansions happen for that item.
 */
export const SPILL_ROW_SLACK_FRACTION = 0.25;

export interface ChipRowSample<T> {
    id: T;
    width: number;
}

export interface SpillChipPack<T> {
    /** Rows ordered top-to-bottom — `rows[0]` sits at the chip
     *  column's top y, `rows[1]` one `LABEL_CHIP_ROW_STEP_PX` below,
     *  and so on. */
    rows: ChipRowSample<T>[][];
    /** True when the slack rule was used to keep an extra chip on
     *  row 0 (or whichever row was being filled when the overflow
     *  happened). At most one expansion per item. */
    expanded: boolean;
}

/**
 * Pack `chips` into rows for the SPILL column to the right of an
 * item bar. Each row is capped at `barVisualWidth` (with gaps
 * between chips). When a chip would overflow:
 *
 * - If the row is empty, place the chip anyway (a chip wider than
 *   the cap occupies its own row).
 * - Else if the slack rule applies (`overflow ≤ 0.25 × chip.width`)
 *   AND the slack hasn't already been used for this item, expand
 *   the current row by `overflow` and keep the chip on it.
 * - Else wrap the chip to a fresh row.
 */
export function packSpillChips<T>(
    chips: ChipRowSample<T>[],
    barVisualWidth: number,
): SpillChipPack<T> {
    if (chips.length === 0) return { rows: [[]], expanded: false };
    const rows: ChipRowSample<T>[][] = [[]];
    let used = 0;
    let rowCap = barVisualWidth;
    let expanded = false;
    for (const chip of chips) {
        const row = rows[rows.length - 1];
        const needed = (row.length === 0 ? 0 : LABEL_CHIP_GAP_BETWEEN_PX) + chip.width;
        const wouldBe = used + needed;
        if (wouldBe <= rowCap) {
            row.push(chip);
            used = wouldBe;
            continue;
        }
        if (row.length === 0) {
            row.push(chip);
            used = chip.width;
            continue;
        }
        const overflow = wouldBe - rowCap;
        const slack = chip.width * SPILL_ROW_SLACK_FRACTION;
        if (!expanded && overflow <= slack) {
            row.push(chip);
            used = wouldBe;
            rowCap = wouldBe;
            expanded = true;
            continue;
        }
        rows.push([chip]);
        used = chip.width;
        rowCap = barVisualWidth;
    }
    return { rows, expanded };
}

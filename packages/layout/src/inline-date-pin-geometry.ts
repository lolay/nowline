// Inline-date pin glyph placement.
//
// `after:DATE` paints a calendar glyph in the entity's top-LEFT decoration
// slot; `before:DATE` paints it in the top-RIGHT slot. The two helpers
// below produce `Point` coordinates for the glyph's top-left corner, plus
// a `spilled` flag indicating whether the bar was too narrow to host the
// glyph inside (item case only — containers never spill).
//
// Slot interleaving rules (per specs/rendering.md "Inline-date glyph"):
//
//   Item top-LEFT: glyph sits at the bar's leftmost slot when no link icon
//   is present, otherwise one decoration step right of the link icon's
//   right edge.
//
//   Item top-RIGHT: glyph sits at the bar's rightmost slot when no status
//   dot or footnotes are present, one step LEFT of the status dot when no
//   footnotes, and one step LEFT of the LEFTMOST footnote indicator when
//   footnotes are present (so the inline-date glyph inserts at the LEFT
//   end of the existing badge cluster rather than reordering it).
//
//   Container (group, parallel): the glyphs sit in the header band, in the
//   title row above the bracket (see `computeContainerInlineDatePins`).
//   The `before` glyph sits one gap left of the header's footnote
//   superscripts, and neither slides onto the container's own title.

import type { EntityProperty } from '@nowline/core';
import { parseIsoDate, propValues } from '@nowline/core/internal';
import {
    CONTAINER_BRACKET_LINE_OFFSET_PX,
    containerHeaderFootnoteWidth,
    containerHeaderRightSlots,
} from './container-header-geometry.js';
import {
    INLINE_DATE_GLYPH_INSET_TOP_PX,
    INLINE_DATE_GLYPH_TILE_SIZE_PX,
    ITEM_CAPTION_SPILL_GAP_PX,
    inlineDateGlyphSpills,
    itemAfterGlyphInsideLeftX,
    itemBeforeGlyphInsideLeftX,
} from './item-bar-geometry.js';
import type { AuthoredStyle, BoundingBox, InlineDatePin, Point } from './types.js';

export interface ItemInlineDatePinInputs {
    box: BoundingBox;
    /** ISO date string from `after:DATE`, or undefined when no inline `after`. */
    afterDate: string | undefined;
    /** ISO date string from `before:DATE`, or undefined when no inline `before`. */
    beforeDate: string | undefined;
    hasLinkIcon: boolean;
    /** Width of the footnote run when it sits in the bar's top-RIGHT
     *  cluster (`itemFootnoteRunInsideWidth`); 0 when spilled or absent. */
    footnoteRunWidth: number;
    /** False when `hide:status` leaves the dot out; omitted means it draws. */
    hasStatusDot?: boolean;
}

/**
 * Compute inline-date pin glyph placements for an item bar. Returns an
 * empty array when neither `afterDate` nor `beforeDate` is set.
 *
 * Item bars participate in the narrow-bar spill family — when the bar is
 * narrower than `MIN_BAR_WIDTH_FOR_INLINE_DATE_PX`, the `before:` glyph
 * spills RIGHT of the bar (joining the status-dot / footnote spill
 * column) and the `after:` glyph spills LEFT of the bar's leading edge
 * so the side semantics stay readable.
 */
export function computeItemInlineDatePins(opts: ItemInlineDatePinInputs): InlineDatePin[] {
    const { box, afterDate, beforeDate, hasLinkIcon, footnoteRunWidth, hasStatusDot } = opts;
    if (!afterDate && !beforeDate) return [];

    const pins: InlineDatePin[] = [];
    const tileSize = INLINE_DATE_GLYPH_TILE_SIZE_PX;
    const topY = box.y + INLINE_DATE_GLYPH_INSET_TOP_PX;
    const spilled = inlineDateGlyphSpills(box.width);

    if (afterDate) {
        // Walk RIGHT past the link tile when there is one; the formula is
        // shared with the caption's left inset, see
        // `itemAfterGlyphInsideLeftX`.
        const insideLeftX = itemAfterGlyphInsideLeftX(box.x, hasLinkIcon);
        const glyphLeft: Point = spilled
            ? {
                  x: box.x - ITEM_CAPTION_SPILL_GAP_PX - tileSize,
                  y: topY,
              }
            : { x: insideLeftX, y: topY };
        pins.push({
            side: 'after',
            isoDate: afterDate,
            glyphTopLeft: glyphLeft,
            glyphSize: tileSize,
            spilled,
        });
    }

    if (beforeDate) {
        // Walk LEFT from the rightmost top-decoration slot; the formula is
        // shared with the title first-line clearance, see
        // `itemBeforeGlyphInsideLeftX`.
        const rightEdge = box.x + box.width;
        const insideLeftX = itemBeforeGlyphInsideLeftX(
            rightEdge,
            footnoteRunWidth,
            hasStatusDot ?? true,
        );
        const glyphLeft: Point = spilled
            ? {
                  x: rightEdge + ITEM_CAPTION_SPILL_GAP_PX,
                  y: topY,
              }
            : { x: insideLeftX, y: topY };
        pins.push({
            side: 'before',
            isoDate: beforeDate,
            glyphTopLeft: glyphLeft,
            glyphSize: tileSize,
            spilled,
        });
    }

    return pins;
}

export interface ContainerInlineDatePinInputs {
    /** The container's box: `box.y` is its header's top, `box.x` and
     *  `box.width` its dates. */
    box: BoundingBox;
    afterDate: string | undefined;
    beforeDate: string | undefined;
    /** The title painted in the header, if any. */
    title: string | undefined;
    /** The owner painted after the title, if any. */
    owner?: string;
    /** The owner's own style, which sizes its glyph slot and name. */
    ownerStyle?: AuthoredStyle;
    /** The title's resolved `font`, which places the owner. */
    titleFont?: string;
    /** The container has an `icon:` ahead of its title. */
    hasIcon?: boolean;
    /** Footnote numbers at the right end of the title row; the `before`
     *  glyph sits one gap left of their run. */
    footnoteNumbers: readonly number[];
}

/**
 * Compute inline-date pin glyph placements for a container (group or
 * parallel). Containers never spill. Both glyphs sit in the header's title
 * row, above the bracket line (specs/true-width-layout.md §3.3):
 *
 *   - `after` takes the row's leftmost slot, on the container's start; the
 *     title follows one gap past it (`containerHeaderTitleX`).
 *   - `before` joins the right end of the row, one gap left of any footnote
 *     superscripts, never sliding onto the title or the `after` glyph
 *     (`containerHeaderRightSlots`).
 */
export function computeContainerInlineDatePins(
    opts: ContainerInlineDatePinInputs,
): InlineDatePin[] {
    const {
        box,
        afterDate,
        beforeDate,
        title,
        owner,
        ownerStyle,
        titleFont,
        hasIcon,
        footnoteNumbers,
    } = opts;
    if (!afterDate && !beforeDate) return [];

    const pins: InlineDatePin[] = [];
    const tileSize = INLINE_DATE_GLYPH_TILE_SIZE_PX;
    const topY = box.y + (CONTAINER_BRACKET_LINE_OFFSET_PX - tileSize) / 2;

    if (afterDate) {
        pins.push({
            side: 'after',
            isoDate: afterDate,
            glyphTopLeft: { x: box.x, y: topY },
            glyphSize: tileSize,
            spilled: false,
        });
    }

    if (beforeDate) {
        const { beforeGlyphX } = containerHeaderRightSlots({
            box,
            title,
            owner,
            ownerStyle,
            titleFont,
            hasIcon,
            hasAfterGlyph: Boolean(afterDate),
            hasBeforeGlyph: true,
            footnoteWidth: containerHeaderFootnoteWidth(footnoteNumbers),
        });
        pins.push({
            side: 'before',
            isoDate: beforeDate,
            glyphTopLeft: { x: beforeGlyphX ?? box.x, y: topY },
            glyphSize: tileSize,
            spilled: false,
        });
    }

    return pins;
}

/**
 * The `after:` or `before:` terms of `props`, less an inline date before the
 * roadmap start: NL.E0413 is a warning and the date is dropped, so it gets
 * no glyph and no deadline.
 */
export function inlineDateTerms(
    props: readonly EntityProperty[],
    key: 'after' | 'before',
    ctx: { scale: { domain: readonly [Date, Date] } },
): string[] {
    const start = ctx.scale.domain[0];
    return propValues(props, key).filter((v) => {
        const d = parseIsoDate(v);
        return !d || d >= start;
    });
}

/**
 * Returns the first ISO date literal in `values` that names a real
 * calendar day, or undefined when none is present. The validator enforces
 * "at most one inline date per direction" so this lookup is unambiguous.
 * An impossible day (`2026-02-30`, NL.E0405) is no date: the scheduler
 * ignores it, so it gets no glyph either.
 */
export function pickInlineDate(values: readonly string[]): string | undefined {
    for (const v of values) {
        if (parseIsoDate(v)) return v;
    }
    return undefined;
}

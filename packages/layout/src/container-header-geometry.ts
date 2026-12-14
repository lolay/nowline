// Container geometry — a group or parallel is drawn above and around its
// content, never beside it (specs/true-width-layout.md §3.3):
//
//   header  the title over a bracket that spans exactly the container's
//           dates; the title starts at the container's start and may run
//           past the bracket's end, and inline-date glyphs sit beside it.
//   body    a shaded rectangle spanning exactly the container's dates, from
//           the header down to below the last child, padded above and below
//           the content, never left or right.
//
// A container's `box` is the whole of it: `box.y` is the header's top,
// `box.y + headerHeight` the body's top, and `box.x` / `box.width` its dates.
// Layout (the reservation, the glyph placement, the row footprint) and the
// renderer (the bracket, the title, the body) both read these helpers, so the
// painted header and the space layout keeps for it can't drift apart.

import { ENTITY_ICON_GAP_PX } from './entity-icon.js';
import { footnoteRun } from './footnote-run.js';
import { estimateSemiboldTextWidth } from './frame-tab-geometry.js';
import {
    INLINE_DATE_GLYPH_GAP_PX,
    INLINE_DATE_GLYPH_INSET_RIGHT_PX,
    INLINE_DATE_GLYPH_TILE_SIZE_PX,
} from './item-bar-geometry.js';
import { estimateOwnerNameWidth, ownerGlyphSlot } from './owner-display.js';
import { passesCap } from './start-rules.js';
import { estimateTextWidth } from './text-measure.js';
import { TEXT_SIZE_PX } from './themes/shared.js';
import type {
    AuthoredStyle,
    BoundingBox,
    ContainerHeaderFootnotes,
    ContainerOverrun,
    PositionedTrackChild,
} from './types.js';

/** Height (px) of a container's header band: title row, then the bracket. */
export const CONTAINER_HEADER_BAND_PX = 18;

/** The bracket's horizontal line, measured down from the top of a full
 *  header band. Its end ticks run from here down to the body's top. */
export const CONTAINER_BRACKET_LINE_OFFSET_PX = 13;

/** Length (px) of the bracket's end ticks, from its line down to the body's
 *  top: the same in a full band and a bracket-only one. */
export const CONTAINER_BRACKET_TICK_PX =
    CONTAINER_HEADER_BAND_PX - CONTAINER_BRACKET_LINE_OFFSET_PX;

/** Height (px) of a header band that holds only the bracket (an untitled
 *  container with nothing else in its title row): 1 px clear above the
 *  line's stroke, then the ticks. */
export const CONTAINER_BRACKET_ONLY_BAND_PX = CONTAINER_BRACKET_TICK_PX + 1;

/** Font size (px) of a header title. */
export const CONTAINER_HEADER_TITLE_FONT_SIZE_PX = TEXT_SIZE_PX.xs;

/** Baseline of a header title, measured down from the header's top. */
export const CONTAINER_HEADER_TITLE_BASELINE_PX = 10;

/** Gap (px) between a header's title and the owner glyph after it. */
export const CONTAINER_HEADER_OWNER_GAP_PX = 6;

/** Size (px) of the person / people glyph that leads a header's owner:
 *  one em of the title text, as the frame tab's owner glyph is one em of
 *  its owner text. */
export const CONTAINER_HEADER_OWNER_GLYPH_PX = CONTAINER_HEADER_TITLE_FONT_SIZE_PX;

/** Size (px) of the container's own `icon:`, ahead of its title: one em of
 *  the title text, as the owner glyph is. */
export const CONTAINER_HEADER_ICON_PX = CONTAINER_HEADER_TITLE_FONT_SIZE_PX;

/** Gap (px) between a header's owner glyph and the owner name. */
export const CONTAINER_HEADER_OWNER_GLYPH_GAP_PX = 3;

/** Font size (px) of a header's footnote superscripts: the wave strip's,
 *  a step below the title. */
export const CONTAINER_HEADER_FOOTNOTE_FONT_SIZE_PX = 8;

/** Baseline of a header's footnote superscripts, measured down from the
 *  header's top: 2 px above the title's, so they read as superscripts. */
export const CONTAINER_HEADER_FOOTNOTE_BASELINE_PX = 8;

/** Font size (px) of a container's `past <cap>` overrun caption: the item
 *  tail's caption size. */
export const CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX = 9;

/** How much wider the bold overrun caption runs than `estimateTextWidth`'s
 *  regular-weight estimate, so its fit check never lets it reach the title. */
const OVERRUN_CAPTION_BOLD_WIDTH_FACTOR = 1.15;

/** Padding (px) between a container's body edge and its content, above and
 *  below only. */
export const CONTAINER_BODY_PAD_PX = 6;

/** Clear space (px) the row keeps past a header that runs beyond its
 *  container's end, the same buffer an item's spilled caption keeps. */
export const CONTAINER_HEADER_CLEARANCE_PX = 6;

/** Fill opacity of a container body directly in a lane: its `bg`, as a
 *  light tint over the lane band. */
export const CONTAINER_BODY_FILL_OPACITY = 0.12;

/** Fill opacity of a container body nested one level, inside another
 *  container's body: a lighter tint, so the two stack to a step darker
 *  rather than to a new colour (specs/true-width-layout.md §8 O4). */
export const CONTAINER_NESTED_BODY_FILL_OPACITY = 0.06;

/** Nesting depth (1 for a container directly in a lane) past which a body
 *  is outlined instead of filled, so tints never compound three deep
 *  (specs/true-width-layout.md §8 O4). */
export const CONTAINER_MAX_FILLED_DEPTH = 2;

/** Vertical chrome a container reserves around its content. */
export interface ContainerChrome {
    /** Header band height: 0 when the header would be empty. */
    header: number;
    /** Body padding above the content, and again below it. */
    pad: number;
}

/**
 * The chrome a container reserves. A wave-only group draws nothing and
 * reserves nothing (specs/waves.md §9.7). Any other container pads its body.
 * It keeps the full header band when its title row has something in it: a
 * title, an owner (callers pass it in `hasTitle`), an `icon:`, an inline-date
 * glyph or a footnote superscript. With only a visible
 * bracket, the band holds just the bracket (`CONTAINER_BRACKET_ONLY_BAND_PX`),
 * so an untitled container keeps no empty title row above its content.
 */
export function containerChrome(opts: {
    drawn: boolean;
    hasTitle: boolean;
    hasIcon?: boolean;
    hasPins: boolean;
    hasFootnotes: boolean;
    hasBracket: boolean;
}): ContainerChrome {
    if (!opts.drawn) return { header: 0, pad: 0 };
    const hasTitleRow = opts.hasTitle || Boolean(opts.hasIcon) || opts.hasPins || opts.hasFootnotes;
    const header = hasTitleRow
        ? CONTAINER_HEADER_BAND_PX
        : opts.hasBracket
          ? CONTAINER_BRACKET_ONLY_BAND_PX
          : 0;
    return { header, pad: CONTAINER_BODY_PAD_PX };
}

/** How far (px) each end of a header bracket sits inside its container's
 *  dates, so two containers that abut on one row show two brackets with a
 *  break between them rather than one line with a tick in the middle. An item
 *  bar gives up a 1 px seam the same way (specs/true-width-layout.md §3.1);
 *  a bracket is a thin stroke, so it takes more to read as a break. */
export const CONTAINER_BRACKET_SEAM_PX = 3;

/**
 * Left and right x of a header bracket over a container box: one seam inside
 * each end. A box too narrow for both seams and a 1 px line shrinks the seams
 * instead, keeping the bracket centred on the box.
 */
export function containerBracketEndsX(box: { x: number; width: number }): {
    x0: number;
    x1: number;
} {
    const seam = Math.max(0, Math.min(CONTAINER_BRACKET_SEAM_PX, (box.width - 1) / 2));
    return { x0: box.x + seam, x1: box.x + box.width - seam };
}

/**
 * Y of the bracket's horizontal line: `CONTAINER_BRACKET_TICK_PX` above the
 * body's top (`boxY + headerHeight`), so a full band and a bracket-only one
 * draw the same bracket.
 */
export function containerBracketLineY(boxY: number, headerHeight: number): number {
    return boxY + headerHeight - CONTAINER_BRACKET_TICK_PX;
}

/**
 * Left x of the header's label, the container's `icon:` or else its title:
 * the container's start, or one gap past an `after:` glyph, which takes the
 * header's leftmost slot.
 */
export function containerHeaderIconX(boxX: number, hasAfterGlyph: boolean): number {
    return hasAfterGlyph ? boxX + INLINE_DATE_GLYPH_TILE_SIZE_PX + INLINE_DATE_GLYPH_GAP_PX : boxX;
}

/**
 * Left x of the header title: the label's slot (`containerHeaderIconX`), or
 * one icon and gap past it when the container has an `icon:`.
 */
export function containerHeaderTitleX(
    boxX: number,
    hasAfterGlyph: boolean,
    hasIcon: boolean = false,
): number {
    const iconX = containerHeaderIconX(boxX, hasAfterGlyph);
    return hasIcon ? iconX + CONTAINER_HEADER_ICON_PX + ENTITY_ICON_GAP_PX : iconX;
}

/**
 * Left x of a header's owner glyph: one gap past the title, or the title's
 * own slot when the header has no title.
 */
export function containerHeaderOwnerX(
    boxX: number,
    hasAfterGlyph: boolean,
    title: string | undefined,
    /** The title's resolved `font` (`ResolvedStyle.font`); `sans` when omitted. */
    titleFont?: string,
    /** The container has an `icon:` ahead of its title. */
    hasIcon: boolean = false,
): number {
    const titleX = containerHeaderTitleX(boxX, hasAfterGlyph, hasIcon);
    return title
        ? titleX +
              estimateSemiboldTextWidth(title, CONTAINER_HEADER_TITLE_FONT_SIZE_PX, titleFont) +
              CONTAINER_HEADER_OWNER_GAP_PX
        : titleX;
}

/**
 * Width (px) of the glyph slot before a header's owner name: the glyph and
 * its gap, or nothing when the owner's style sets `icon:none`.
 */
export function containerHeaderOwnerGlyphSlot(ownerStyle?: AuthoredStyle): number {
    return ownerGlyphSlot(
        CONTAINER_HEADER_OWNER_GLYPH_PX,
        CONTAINER_HEADER_OWNER_GLYPH_GAP_PX,
        ownerStyle,
    );
}

/** Left x of a header's owner name: past the glyph slot (`containerHeaderOwnerX` is the glyph's). */
export function containerHeaderOwnerTextX(ownerX: number, ownerStyle?: AuthoredStyle): number {
    return ownerX + containerHeaderOwnerGlyphSlot(ownerStyle);
}

/**
 * Right x of a header's label, its title and owner together (estimated
 * widths); undefined when it has neither. `ownerStyle` is the owner's own
 * style: its font, weight and `icon:none` change what the owner takes.
 */
export function containerHeaderLabelRightX(
    boxX: number,
    hasAfterGlyph: boolean,
    title: string | undefined,
    owner: string | undefined,
    titleFont?: string,
    ownerStyle?: AuthoredStyle,
    hasIcon: boolean = false,
): number | undefined {
    // An owner of `''` is its icon alone (`text:none` with an `icon:`).
    if (owner !== undefined) {
        // An owner `font:` replaces the container's for the name.
        const font = ownerStyle?.font ?? titleFont;
        return (
            containerHeaderOwnerX(boxX, hasAfterGlyph, title, titleFont, hasIcon) +
            containerHeaderOwnerGlyphSlot(ownerStyle) +
            // The pessimistic estimate, or a monospace em per character
            // under `mono`/`serif`, whichever is wider; a styled name is
            // measured as wide as its weight and font draw it.
            estimateOwnerNameWidth(
                owner,
                CONTAINER_HEADER_TITLE_FONT_SIZE_PX,
                ownerStyle,
                Math.max(
                    containerHeaderTitleWidth(owner),
                    estimateSemiboldTextWidth(owner, CONTAINER_HEADER_TITLE_FONT_SIZE_PX, font),
                ),
            )
        );
    }
    if (title) {
        return (
            containerHeaderTitleX(boxX, hasAfterGlyph, hasIcon) + containerHeaderTitleWidth(title)
        );
    }
    return hasIcon
        ? containerHeaderIconX(boxX, hasAfterGlyph) + CONTAINER_HEADER_ICON_PX
        : undefined;
}

/** Where the right end of a header's title row puts its decorations. */
export interface ContainerHeaderRightSlots {
    /** Left x of the `before:` glyph; undefined without one. */
    beforeGlyphX: number | undefined;
    /** Right x of the footnote run (painted with `text-anchor: end`);
     *  undefined without footnotes. */
    footnoteRightX: number | undefined;
}

/**
 * Width (px) of a header's footnote run (`"1,2"`, `footnoteRunText`; the
 * header makes room for it); 0 without footnotes.
 */
export function containerHeaderFootnoteWidth(numbers: readonly number[]): number {
    return footnoteRun(numbers, CONTAINER_HEADER_FOOTNOTE_FONT_SIZE_PX)?.width ?? 0;
}

/**
 * The right end of a header's title row: `[before glyph] [¹,²]`, the same
 * order as an item bar's top-right cluster. The cluster sits
 * `INLINE_DATE_GLYPH_INSET_RIGHT_PX` short of the container's end (a
 * sibling may start on that end, level with the header), but never slides
 * left onto the title (estimated width) or the `after` glyph: when those
 * run past its slot, it starts one gap past whichever ends last, beyond the
 * bracket's end, and the row reserves it (`containerHeaderRightX`). Layout
 * places the glyph and the superscripts with this one helper, so the two
 * can't collide.
 */
export function containerHeaderRightSlots(opts: {
    /** The container's box: `box.x` and `box.width` are its dates. */
    box: { x: number; width: number };
    title: string | undefined;
    /** The owner display name after the title, if any. */
    owner?: string;
    /** The owner's own style, which sizes its glyph slot and name. */
    ownerStyle?: AuthoredStyle;
    /** The title's resolved `font`, which places the owner; `sans` when omitted. */
    titleFont?: string;
    /** The container has an `icon:` ahead of its title. */
    hasIcon?: boolean;
    hasAfterGlyph: boolean;
    hasBeforeGlyph: boolean;
    /** Width of the footnote run (`containerHeaderFootnoteWidth`); 0 without. */
    footnoteWidth: number;
}): ContainerHeaderRightSlots {
    const {
        box,
        title,
        owner,
        ownerStyle,
        titleFont,
        hasAfterGlyph,
        hasBeforeGlyph,
        footnoteWidth,
    } = opts;
    const hasIcon = Boolean(opts.hasIcon);
    if (!hasBeforeGlyph && footnoteWidth === 0) {
        return { beforeGlyphX: undefined, footnoteRightX: undefined };
    }
    const tile = INLINE_DATE_GLYPH_TILE_SIZE_PX;
    const gap = INLINE_DATE_GLYPH_GAP_PX;
    // Right edge of whatever already occupies the row's left end.
    let leftClearX =
        containerHeaderLabelRightX(
            box.x,
            hasAfterGlyph,
            title,
            owner,
            titleFont,
            ownerStyle,
            hasIcon,
        ) ?? box.x;
    if (hasAfterGlyph) leftClearX = Math.max(leftClearX, box.x + tile);
    const minLeftX = leftClearX > box.x ? leftClearX + gap : box.x;

    const glyphWidth = hasBeforeGlyph ? tile + (footnoteWidth > 0 ? gap : 0) : 0;
    const flushRightX = box.x + box.width - INLINE_DATE_GLYPH_INSET_RIGHT_PX;
    const rightX = Math.max(flushRightX, minLeftX + glyphWidth + footnoteWidth);
    return {
        beforeGlyphX: hasBeforeGlyph ? rightX - footnoteWidth - glyphWidth : undefined,
        footnoteRightX: footnoteWidth > 0 ? rightX : undefined,
    };
}

/**
 * A container's footnote superscripts, placed by `containerHeaderRightSlots`;
 * undefined without footnotes.
 */
export function containerHeaderFootnotes(opts: {
    box: BoundingBox;
    title: string | undefined;
    owner?: string;
    ownerStyle?: AuthoredStyle;
    titleFont?: string;
    hasIcon?: boolean;
    hasAfterGlyph: boolean;
    hasBeforeGlyph: boolean;
    numbers: number[];
}): ContainerHeaderFootnotes | undefined {
    const { box, numbers } = opts;
    const run = footnoteRun(numbers, CONTAINER_HEADER_FOOTNOTE_FONT_SIZE_PX);
    if (!run) return undefined;
    const { footnoteRightX } = containerHeaderRightSlots({ ...opts, footnoteWidth: run.width });
    if (footnoteRightX === undefined) return undefined;
    return {
        numbers,
        text: run.text,
        rightX: footnoteRightX,
        baselineY: box.y + CONTAINER_HEADER_FOOTNOTE_BASELINE_PX,
    };
}

/**
 * Estimated width (px) of a header title. Same pessimistic ~0.58 em/char
 * heuristic the caption-spill math uses, so the row reserves a little more
 * than the text needs rather than less.
 */
export function containerHeaderTitleWidth(title: string): number {
    return title.length * CONTAINER_HEADER_TITLE_FONT_SIZE_PX * 0.58;
}

/**
 * Rightmost x a container's own header paints: its title and owner (at
 * their estimated widths), its inline-date glyphs and its footnote
 * superscripts. `-Infinity`
 * for an item, or a container with none of them.
 */
export function containerHeaderRightX(block: PositionedTrackChild): number {
    if (block.kind === 'item') return Number.NEGATIVE_INFINITY;
    let right = block.headerFootnotes?.rightX ?? Number.NEGATIVE_INFINITY;
    const pins = block.inlineDatePins ?? [];
    for (const pin of pins) right = Math.max(right, pin.glyphTopLeft.x + pin.glyphSize);
    if (block.headerHeight > 0) {
        const hasAfter = pins.some((pin) => pin.side === 'after');
        const labelRight = containerHeaderLabelRightX(
            block.box.x,
            hasAfter,
            block.title,
            block.owner,
            block.style.font,
            block.ownerStyle,
            block.icon !== undefined,
        );
        if (labelRight !== undefined) right = Math.max(right, labelRight);
    }
    return right;
}

/**
 * A container's `before:` overrun, or undefined when its end (`endX`, in
 * time) does not pass the cap. The caption sits in the header's title row,
 * right-aligned one gap short of the right cluster (`[before glyph] [¹,²]`,
 * `containerHeaderRightSlots`) or of the container's end, and is omitted
 * when it would reach the title (or the `after:` glyph) or there is no
 * header to hold it. A bracket-only header has no title row, so it holds
 * no caption either: the red bracket and the body's tail fill show the
 * overrun.
 */
export function containerOverrun(opts: {
    box: BoundingBox;
    headerHeight: number;
    endX: number;
    /** False for a container with no children: it holds no work to overrun. */
    hasChildren: boolean;
    cap: { x: number; ref: string } | undefined;
    title: string | undefined;
    owner?: string;
    ownerStyle?: AuthoredStyle;
    titleFont?: string;
    hasIcon?: boolean;
    hasAfterGlyph: boolean;
    hasBeforeGlyph: boolean;
    footnoteNumbers: readonly number[];
}): ContainerOverrun | undefined {
    const {
        box,
        headerHeight,
        endX,
        cap,
        title,
        owner,
        ownerStyle,
        titleFont,
        hasAfterGlyph,
        hasBeforeGlyph,
    } = opts;
    const hasIcon = Boolean(opts.hasIcon);
    if (cap === undefined || !opts.hasChildren || !passesCap(endX, cap.x)) return undefined;
    const overrun: ContainerOverrun = { x: Math.max(cap.x, box.x), anchorId: cap.ref };
    if (headerHeight < CONTAINER_HEADER_BAND_PX) return overrun;

    const text = `past ${cap.ref}`;
    const gap = INLINE_DATE_GLYPH_GAP_PX;
    const footnoteWidth = containerHeaderFootnoteWidth(opts.footnoteNumbers);
    const slots = containerHeaderRightSlots({
        box,
        title,
        owner,
        ownerStyle,
        titleFont,
        hasIcon,
        hasAfterGlyph,
        hasBeforeGlyph,
        footnoteWidth,
    });
    const clusterLeftX =
        slots.beforeGlyphX ??
        (slots.footnoteRightX !== undefined ? slots.footnoteRightX - footnoteWidth : undefined);
    const rightX =
        clusterLeftX !== undefined
            ? clusterLeftX - gap
            : box.x + box.width - INLINE_DATE_GLYPH_INSET_RIGHT_PX;
    const labelRight = containerHeaderLabelRightX(
        box.x,
        hasAfterGlyph,
        title,
        owner,
        titleFont,
        ownerStyle,
        hasIcon,
    );
    let leftClearX = labelRight !== undefined ? labelRight + gap : box.x;
    if (hasAfterGlyph)
        leftClearX = Math.max(leftClearX, box.x + INLINE_DATE_GLYPH_TILE_SIZE_PX + gap);
    const textWidth =
        estimateTextWidth(text, CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX) *
        OVERRUN_CAPTION_BOLD_WIDTH_FACTOR;
    if (rightX - textWidth < leftClearX) {
        return overrun;
    }
    return {
        ...overrun,
        caption: { text, rightX, baselineY: box.y + CONTAINER_HEADER_TITLE_BASELINE_PX },
    };
}

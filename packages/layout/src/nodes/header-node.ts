// HeaderNode — the roadmap header (title, author, company logo) in both
// positions, `beside` (a card left of the chart) and `above` (a band over
// it). `measure` sizes it before anything else is laid out, because the
// header decides where the chart starts: its left edge in beside mode,
// its top in above mode, and how low the header rows must end so the
// beside card fits (specs/layout-phases.md §3.7).
//
// HeaderNode does not implement `Renderable`: that signature is built
// around a time scale and a row band, which a header has no use for.

import { ATTRIBUTION_BASELINE_PX } from '../attribution-slot.js';
import { entityIconLeadPx, wrapLedByIcon } from '../entity-icon.js';
import { estimateSemiboldTextWidth, FRAME_TAB_OFFSET_FROM_BOX_PX } from '../frame-tab-geometry.js';
import {
    HEADER_AUTHOR_FONT_SIZE_PX,
    HEADER_AUTHOR_LINE_HEIGHT_PX,
    HEADER_CARD_PADDING_BOTTOM,
    HEADER_CARD_PADDING_TOP,
    HEADER_CARD_PADDING_X,
    HEADER_LOGO_GAP_PX,
    HEADER_LOGO_PAD_Y_PX,
    HEADER_TITLE_FONT_SIZE_PX,
    HEADER_TITLE_ICON_PX,
    HEADER_TITLE_LINE_HEIGHT_PX,
    HEADER_TITLE_TO_AUTHOR_GAP_PX,
    headerOwnerIndent,
} from '../header-card-geometry.js';
import type { LogoDimensions, ScaledLogo } from '../header-logo.js';
import { ITEM_LINK_ICON_TILE_SIZE_PX } from '../item-bar-geometry.js';
import { TITLE_LINK_TILE_GAP_PX, wrapBeforeTile } from '../link-target.js';
import { estimateOwnerNameWidth, type OwnerDisplay } from '../owner-display.js';
import { estimateTextWidth, wrapText } from '../text-measure.js';
import {
    ATTRIBUTION_GLYPH_HEIGHT,
    ATTRIBUTION_GLYPH_WIDTH,
    GUTTER_PX,
    HEADER_ABOVE_HEIGHT_PX,
    HEADER_BESIDE_MAX_WIDTH_PX,
    HEADER_BESIDE_MIN_WIDTH_PX,
} from '../themes/shared.js';
import type {
    AuthoredStyle,
    BoundingBox,
    EntityIcon,
    HeaderPosition,
    LinkTarget,
    PositionedHeader,
    ResolvedStyle,
} from '../types.js';

// Left margin between the canvas's left edge and the visible card. The
// matching right-side breathing room is owned by `GUTTER_PX` (the canonical
// content gutter, applied between `chartLeftX` and `originX`), so the gap
// from the card's right edge to the timeline strip is the same as the gap
// between two adjacent items.
const HEADER_CARD_OUTER_PAD = 6;

/** Clearance (px) the beside card keeps from the canvas top. */
const HEADER_CARD_TOP_INSET = 4;

/** Gap (px) between the header (or the canvas top) and the chart. */
const CHART_TOP_GAP_PX = 8;

export interface MeasuredHeader {
    /**
     * Whether the header draws a card. False for a roadmap whose authored
     * title is the empty string with no author, owner, link, logo or icon
     * to put in one (specs/rendering.md § Roadmap Header): the card, the
     * 120 px minimum column and the 72 px band all go.
     */
    hasCard: boolean;
    position: HeaderPosition;
    titleLines: string[];
    authorLines: string[];
    ownerLines: string[];
    /** Left x of the link tile from the text column's x; undefined without a link. */
    linkOffsetX?: number;
    /**
     * The card carries the attribution mark (`attribution-position` took the
     * `header` slot): its bottom-right corner holds the mark, on a row of its
     * own when the title, author or owner left no room.
     */
    markRow: boolean;
    cardWidth: number;
    /** Card height, grown when the logo is taller than the text. */
    cardHeight: number;
    /** Card height the title / author text alone needs. */
    textCardHeight: number;
    /** Width the logo takes left of the text, gap included; 0 without a logo. */
    logoSlot: number;
    logo?: ScaledLogo;
    /**
     * Beside: the card's box width, which is also `chartLeftX`; with no card,
     * the lane-label column's width (`laneColumnWidth`). Above: 0.
     */
    chartLeftX: number;
    /** Above: the band height, bumped for an `xl` logo. Beside never reads it. */
    aboveHeight: number;
    /** Where the chart may start: below the canvas top, or below the above band. */
    chartTopY: number;
    /** Beside: the lowest the header rows may end so the card fits (card + 4 px inset). Above: 0. */
    minRowsBottomY: number;
}

/** The positioned header without its attribution box, which finalize adds last. */
export type PositionedHeaderParts = Omit<PositionedHeader, 'attributionBox'>;

/** Where the chart ended up, as far as the header needs to know. */
export interface HeaderFrame {
    /** Bottom of the header rows; the beside card's bottom hugs it. */
    rowsBottomY: number;
    /** Bottom of the chart; the beside header column runs down to it. */
    chartBottomY: number;
    /** The final canvas right edge; the above band spans to it. */
    canvasRightX: number;
}

export interface HeaderNodeInput {
    /** The roadmap's title (or name); an empty string when it has neither. */
    title: string;
    author?: string;
    /** The roadmap line's `owner:`, resolved; drawn under the author. */
    owner?: OwnerDisplay;
    /** The roadmap line's `link:`; the item's tile follows the title. */
    link?: LinkTarget;
    /** The resolved `default roadmap` style; `headerPosition` picks the mode. */
    style: ResolvedStyle;
    /** The roadmap's `icon:`, ahead of the title's first line. */
    icon?: EntityIcon;
    /** The drawn logo size, when the file declares a logo and the caller loaded one. */
    logo?: ScaledLogo;
    /**
     * The roadmap line wrote its title as `""`. With nothing else to show
     * (no author, owner, link, logo or icon) the header draws no card. A
     * missing title is not this: it falls back to the id, in `title`.
     */
    emptyTitle?: boolean;
}

/**
 * Width (px) of the lane-label column on a card-less beside header: the
 * widest lane tab's right edge, and the tab's own inset again past it.
 */
export function laneColumnWidth(widestTabRightX: number): number {
    return widestTabRightX + FRAME_TAB_OFFSET_FROM_BOX_PX;
}

export class HeaderNode {
    constructor(private readonly input: HeaderNodeInput) {}

    /**
     * Size the header. `laneColumnX` is the lane-label column's width when
     * the header draws no card (`laneColumnWidth` of the widest lane tab);
     * a card sizes its own column and ignores it.
     */
    measure(laneColumnX = 0, markRow = false): MeasuredHeader {
        const { title, author, owner, link, style, logo, icon, emptyTitle } = this.input;
        const isBeside = style.headerPosition === 'beside';
        if (emptyTitle && !author && !owner && !link && !logo && !icon) {
            // No card: nothing to size. The chart starts at the canvas top
            // (below) or after the lane tabs (beside), with no minimum column.
            return {
                hasCard: false,
                markRow: false,
                position: style.headerPosition,
                titleLines: [],
                authorLines: [],
                ownerLines: [],
                cardWidth: 0,
                cardHeight: 0,
                textCardHeight: 0,
                logoSlot: 0,
                chartLeftX: isBeside ? laneColumnX : 0,
                aboveHeight: 0,
                chartTopY: CHART_TOP_GAP_PX,
                minRowsBottomY: 0,
            };
        }
        // Pre-size the beside-mode header card. Width = max line width +
        // padding, clamped to MIN..MAX with word-wrap once the title
        // exceeds MAX. Above mode keeps the fixed-strip geometry (full
        // canvas width, fixed height) but still reads the wrapped lines.
        const size = (extraRows: number, minCardWidth: number): SizedHeader =>
            sizeBesideHeader(
                title,
                author,
                owner?.text,
                owner?.style,
                Boolean(link),
                style.font,
                logo,
                entityIconLeadPx(icon, HEADER_TITLE_ICON_PX),
                extraRows,
                minCardWidth,
            );
        // Above-mode strip: fixed height, bumped when the logo plus its
        // clearance is taller (`logo-size:xl`), and when an owner line or
        // a link (whose tile wraps the title shorter) makes the text
        // taller, so neither paints on the chart.
        const logoHeight = logo
            ? Math.max(HEADER_ABOVE_HEIGHT_PX, logo.height + 2 * HEADER_LOGO_PAD_Y_PX)
            : HEADER_ABOVE_HEIGHT_PX;
        const aboveOf = (sized: SizedHeader, grown: boolean): number =>
            grown || sized.ownerLines.length > 0 || link
                ? Math.max(logoHeight, sized.cardHeight)
                : logoHeight;
        let sized = size(0, 0);
        let grown = false;
        if (markRow) {
            // The mark takes the card's bottom-right corner. Text on its row
            // (and, beside, reaching its columns) grows the card by one row,
            // which moves the chart (beside) or the band (above); a logo
            // that meets the row widens the card to clear the mark.
            const room = markRowFits(
                sized,
                logo !== undefined,
                isBeside ? undefined : aboveOf(sized, false),
            );
            if (!room) {
                grown = true;
                sized = size(1, 0);
            }
            if (isBeside && logo) {
                const minCardWidth = logoClearingCardWidth(sized, logo);
                if (minCardWidth > sized.cardWidth) sized = size(grown ? 1 : 0, minCardWidth);
            }
        }
        const aboveHeight = aboveOf(sized, grown);
        return {
            hasCard: true,
            markRow,
            position: style.headerPosition,
            titleLines: sized.titleLines,
            authorLines: sized.authorLines,
            ownerLines: sized.ownerLines,
            ...(sized.linkOffsetX !== undefined ? { linkOffsetX: sized.linkOffsetX } : {}),
            cardWidth: sized.cardWidth,
            cardHeight: sized.cardHeight,
            textCardHeight: sized.textCardHeight,
            logoSlot: sized.logoSlot,
            ...(logo ? { logo } : {}),
            chartLeftX: isBeside ? sized.boxWidth : 0,
            aboveHeight,
            chartTopY: isBeside ? CHART_TOP_GAP_PX : aboveHeight + CHART_TOP_GAP_PX,
            // In beside mode the card's BOTTOM aligns with the bottom of the
            // header rows so it visually anchors to the chart's top. The
            // rows must end low enough for the card plus a 4 px top inset;
            // the measure phase pushes the timeline down when they would not.
            minRowsBottomY: isBeside ? sized.cardHeight + HEADER_CARD_TOP_INSET : 0,
        };
    }

    /**
     * The header box, the card, the logo box and the text inset, once the
     * chart's extent is known. Beside: a column `chartLeftX` wide down to
     * the chart bottom, with the card's bottom on `rowsBottomY`. Above: a
     * band `aboveHeight` tall across the canvas, the card filling it.
     */
    place(measured: MeasuredHeader, frame: HeaderFrame): PositionedHeaderParts {
        const { title, author, owner, link, style, icon } = this.input;
        const isBeside = measured.position === 'beside';
        const box: BoundingBox = isBeside
            ? { x: 0, y: 0, width: measured.chartLeftX, height: frame.chartBottomY }
            : { x: 0, y: 0, width: frame.canvasRightX, height: measured.aboveHeight };
        // The visible card inside the box. Beside, its BOTTOM hugs the
        // bottom of the header rows so the title block anchors to the
        // chart's top edge whichever header rows are present; the measure
        // phase already pushed the rows down far enough for the card to
        // keep HEADER_CARD_TOP_INSET from the canvas top.
        const cardBox: BoundingBox = !measured.hasCard
            ? { x: 0, y: 0, width: 0, height: 0 }
            : isBeside
              ? {
                    x: HEADER_CARD_OUTER_PAD,
                    y: frame.rowsBottomY - measured.cardHeight,
                    width: measured.cardWidth,
                    height: measured.cardHeight,
                }
              : { x: 0, y: 0, width: frame.canvasRightX, height: measured.aboveHeight };
        // Logo at the card's left padding, vertically centered; the text
        // shifts right past it and centers in the (possibly taller) card.
        let logo: PositionedHeader['logo'];
        let textInset: PositionedHeader['textInset'];
        if (measured.logo) {
            logo = {
                box: {
                    x: box.x + cardBox.x + HEADER_CARD_PADDING_X,
                    y: box.y + cardBox.y + (cardBox.height - measured.logo.height) / 2,
                    width: measured.logo.width,
                    height: measured.logo.height,
                },
                assetRef: measured.logo.assetRef,
                intrinsic: measured.logo.intrinsic,
            };
            textInset = {
                x: measured.logoSlot,
                y: Math.max(0, (cardBox.height - measured.textCardHeight) / 2),
            };
        }
        return {
            box,
            position: style.headerPosition,
            title,
            author,
            titleLines: measured.titleLines,
            authorLines: measured.authorLines,
            ownerLines: measured.ownerLines,
            ...(owner && measured.ownerLines.length > 0
                ? {
                      ownerKind: owner.kind,
                      ...(owner.style ? { ownerStyle: owner.style } : {}),
                      ...(owner.icon ? { ownerIcon: owner.icon } : {}),
                  }
                : {}),
            ...(link && measured.linkOffsetX !== undefined
                ? { link: { ...link, offsetX: measured.linkOffsetX } }
                : {}),
            cardBox,
            logo,
            ...(textInset ? { textInset } : {}),
            ...(icon ? { icon } : {}),
            style,
        };
    }
}

/** Sized output from the beside-mode header word-wrap pass. */
interface SizedHeader {
    titleLines: string[];
    authorLines: string[];
    ownerLines: string[];
    linkOffsetX?: number;
    cardWidth: number;
    cardHeight: number;
    textCardHeight: number;
    logoSlot: number;
    boxWidth: number;
    /**
     * Each text line's baseline below the text block's top and its right
     * edge from the text column's left (the title, author and owner lines,
     * the link tile after the title's last line): what the mark's room test reads.
     */
    textRows: Array<{ dy: number; endX: number }>;
}

/**
 * How near (px) a text line's baseline may sit to the mark's before the two
 * share a row: less than one author line apart. The mark's baseline is the
 * card's last text row, `HEADER_CARD_PADDING_BOTTOM` above its bottom.
 */
const MARK_ROW_CLEARANCE_PX = HEADER_AUTHOR_LINE_HEIGHT_PX;

/**
 * Whether the card's bottom-right corner holds the attribution mark as sized:
 * every text line whose baseline is within a row of the mark's reaches no
 * further than a gutter short of the mark. Above mode has the band's height
 * but not the final canvas width, so any text on the mark's row counts.
 */
function markRowFits(sized: SizedHeader, hasLogo: boolean, bandHeight?: number): boolean {
    const height = bandHeight ?? sized.cardHeight;
    const top = hasLogo ? Math.max(0, (height - sized.textCardHeight) / 2) : 0;
    const markBaseline = height - HEADER_CARD_PADDING_BOTTOM;
    const markX = sized.cardWidth - HEADER_CARD_PADDING_X - ATTRIBUTION_GLYPH_WIDTH;
    return sized.textRows.every((row) => {
        if (Math.abs(top + row.dy - markBaseline) >= MARK_ROW_CLEARANCE_PX) return true;
        if (bandHeight !== undefined) return false;
        return HEADER_CARD_PADDING_X + sized.logoSlot + row.endX <= markX - GUTTER_PX;
    });
}

/**
 * The card width that keeps the mark clear of a logo whose box meets the
 * mark's row: the logo, a gutter, the mark and the card's two paddings.
 * Zero when the logo is clear of the row.
 */
function logoClearingCardWidth(sized: SizedHeader, logo: LogoDimensions): number {
    const height = sized.cardHeight;
    const markTop = height - HEADER_CARD_PADDING_BOTTOM - ATTRIBUTION_BASELINE_PX;
    const logoTop = (height - logo.height) / 2;
    const meets = logoTop < markTop + ATTRIBUTION_GLYPH_HEIGHT && logoTop + logo.height > markTop;
    return meets ? 2 * HEADER_CARD_PADDING_X + logo.width + GUTTER_PX + ATTRIBUTION_GLYPH_WIDTH : 0;
}

function sizeBesideHeader(
    title: string,
    author: string | undefined,
    owner: string | undefined,
    ownerStyle: AuthoredStyle | undefined,
    hasLink: boolean,
    font: string,
    logo?: LogoDimensions,
    /** Width the roadmap's `icon:` takes ahead of the title's first line, gap included. */
    iconLead = 0,
    /** Rows the card grows by, for the attribution mark to sit on (0 or 1). */
    extraRows = 0,
    /** The card is at least this wide (it clears a logo beside the mark). */
    minCardWidth = 0,
): SizedHeader {
    const maxContentWidth = HEADER_BESIDE_MAX_WIDTH_PX - 2 * HEADER_CARD_PADDING_X;
    // A linked title wraps short of the tile, so the tile after its last
    // line stays inside the text column. An icon leads the first line like
    // an emoji and a space (`wrapLedByIcon`).
    const linkSpan = hasLink ? TITLE_LINK_TILE_GAP_PX + ITEM_LINK_ICON_TILE_SIZE_PX : 0;
    const wrapTitle = (budget: number): string[] =>
        wrapLedByIcon(
            title,
            iconLead,
            budget,
            budget,
            (line) => estimateTextWidth(line, HEADER_TITLE_FONT_SIZE_PX),
            (firstWidth) => wrapText(title, budget, HEADER_TITLE_FONT_SIZE_PX, firstWidth),
        );
    let wrapped: string[] = [];
    const titleLines = hasLink
        ? wrapBeforeTile(
              maxContentWidth,
              linkSpan,
              (budget) => {
                  wrapped = wrapTitle(budget);
                  return wrapped;
              },
              (line) =>
                  estimateSemiboldTextWidth(line, HEADER_TITLE_FONT_SIZE_PX, font) +
                  (wrapped.length === 1 ? iconLead : 0),
          )
        : wrapTitle(maxContentWidth);
    const authorLines = wrapText(author ?? '', maxContentWidth, HEADER_AUTHOR_FONT_SIZE_PX);
    // Owner lines start past the glyph; wrapped ones keep that indent. A
    // bold or mono owner name is measured as wide as it draws.
    const ownerIndent = headerOwnerIndent(ownerStyle);
    const ownerWidth = (line: string): number =>
        estimateOwnerNameWidth(line, HEADER_AUTHOR_FONT_SIZE_PX, ownerStyle);
    // An owner whose name `text:none` hides but whose `icon:` stays is one
    // line holding the glyph alone.
    const ownerLines =
        owner === ''
            ? ['']
            : wrapText(
                  owner ?? '',
                  maxContentWidth - ownerIndent,
                  HEADER_AUTHOR_FONT_SIZE_PX,
                  undefined,
                  ownerWidth,
              );

    let widest = 0;
    // The icon's lead counts on the title's first line (the only line, or `''`).
    titleLines.forEach((line, i) => {
        widest = Math.max(
            widest,
            (i === 0 ? iconLead : 0) + estimateTextWidth(line, HEADER_TITLE_FONT_SIZE_PX),
        );
    });
    for (const line of authorLines)
        widest = Math.max(widest, estimateTextWidth(line, HEADER_AUTHOR_FONT_SIZE_PX));
    for (const line of ownerLines) widest = Math.max(widest, ownerIndent + ownerWidth(line));
    let linkOffsetX: number | undefined;
    if (hasLink) {
        const last = titleLines[titleLines.length - 1] ?? '';
        const lastWidth = estimateSemiboldTextWidth(last, HEADER_TITLE_FONT_SIZE_PX, font);
        const lastLead = titleLines.length === 1 ? iconLead : 0;
        linkOffsetX = last ? lastLead + lastWidth + TITLE_LINK_TILE_GAP_PX : lastLead;
        widest = Math.max(widest, linkOffsetX + ITEM_LINK_ICON_TILE_SIZE_PX);
    }

    // A logo sits left of the text and widens the card past the text-only
    // MAX clamp (which bounds the text column, not the logo slot).
    const hasText = titleLines.length > 0 || authorLines.length > 0 || ownerLines.length > 0;
    const logoSlot = logo ? logo.width + (hasText ? HEADER_LOGO_GAP_PX : 0) : 0;

    const naturalCardWidth = widest + 2 * HEADER_CARD_PADDING_X;
    // `HEADER_BESIDE_{MIN,MAX}_WIDTH_PX` bound the **boxWidth** (= cardWidth
    // + left outer pad). Subtract one outer pad to derive the cardWidth
    // bounds.
    const cardWidth = Math.max(
        HEADER_BESIDE_MIN_WIDTH_PX - HEADER_CARD_OUTER_PAD,
        Math.min(HEADER_BESIDE_MAX_WIDTH_PX - HEADER_CARD_OUTER_PAD, naturalCardWidth) + logoSlot,
        minCardWidth,
    );

    const titleBlockHeight =
        titleLines.length > 0 ? (titleLines.length - 1) * HEADER_TITLE_LINE_HEIGHT_PX : 0;
    // The owner lines stack under the author's, one subtitle block.
    const subtitleLineCount = authorLines.length + ownerLines.length;
    const authorBlockHeight =
        subtitleLineCount > 0
            ? HEADER_TITLE_TO_AUTHOR_GAP_PX + (subtitleLineCount - 1) * HEADER_AUTHOR_LINE_HEIGHT_PX
            : 0;
    const textCardHeight =
        HEADER_CARD_PADDING_TOP +
        titleBlockHeight +
        authorBlockHeight +
        HEADER_CARD_PADDING_BOTTOM +
        extraRows * HEADER_AUTHOR_LINE_HEIGHT_PX;
    // A logo taller than the text block grows the card; logo and text are
    // then both centered vertically.
    const cardHeight = logo
        ? Math.max(textCardHeight, logo.height + 2 * HEADER_LOGO_PAD_Y_PX)
        : textCardHeight;

    // `boxWidth` only includes the LEFT outer pad — the right-side breathing
    // room between the card and the chart is owned by `GUTTER_PX` in the
    // measure phase. So `boxWidth` doubles as `chartLeftX` (the card's right
    // edge in canvas coordinates).
    const boxWidth = cardWidth + HEADER_CARD_OUTER_PAD;
    // Every text line the mark's room test reads, from the text block's top.
    const textRows: SizedHeader['textRows'] = [];
    const lastTitleDy =
        HEADER_CARD_PADDING_TOP + Math.max(0, titleLines.length - 1) * HEADER_TITLE_LINE_HEIGHT_PX;
    titleLines.forEach((line, i) => {
        const lead = i === 0 ? iconLead : 0;
        const isLast = i === titleLines.length - 1;
        textRows.push({
            dy: HEADER_CARD_PADDING_TOP + i * HEADER_TITLE_LINE_HEIGHT_PX,
            endX:
                hasLink && isLast && linkOffsetX !== undefined
                    ? linkOffsetX + ITEM_LINK_ICON_TILE_SIZE_PX
                    : lead + estimateTextWidth(line, HEADER_TITLE_FONT_SIZE_PX),
        });
    });
    authorLines.forEach((line, j) => {
        textRows.push({
            dy: lastTitleDy + HEADER_TITLE_TO_AUTHOR_GAP_PX + j * HEADER_AUTHOR_LINE_HEIGHT_PX,
            endX: estimateTextWidth(line, HEADER_AUTHOR_FONT_SIZE_PX),
        });
    });
    ownerLines.forEach((line, k) => {
        textRows.push({
            dy:
                lastTitleDy +
                HEADER_TITLE_TO_AUTHOR_GAP_PX +
                (authorLines.length + k) * HEADER_AUTHOR_LINE_HEIGHT_PX,
            endX: ownerIndent + ownerWidth(line),
        });
    });
    return {
        titleLines,
        authorLines,
        ownerLines,
        ...(linkOffsetX !== undefined ? { linkOffsetX } : {}),
        cardWidth,
        cardHeight,
        textCardHeight,
        logoSlot,
        boxWidth,
        textRows,
    };
}

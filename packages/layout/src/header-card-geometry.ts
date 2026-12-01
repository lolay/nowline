// Header card geometry — sizing and text-stack metrics for the
// "header card" that sits beside the timeline (title + author block).
//
// Layout owns the card *size* (computed up-front in `HeaderNode.measure`
// from wrapped title/author text). The renderer paints the rectangle +
// text using the *same* paddings, line heights, and font sizes so the
// card is laid out and drawn consistently.
//
// Bumping any of these constants changes the visible size of the
// header card and the position of every text line inside it. Always
// keep the layout's `HeaderNode` and the renderer's
// `renderHeader` aligned by going through this module.

import { ownerGlyphSlot } from './owner-display.js';
import type { AuthoredStyle } from './types.js';

/** Horizontal padding (px) inside the card from edge to text. */
export const HEADER_CARD_PADDING_X = 16;

/**
 * Top padding (px) — measured to the BASELINE of the first title
 * line. Larger than a typical "padding top" because it includes the
 * cap-to-baseline distance for the 16 pt title font.
 */
export const HEADER_CARD_PADDING_TOP = 26;

/**
 * Bottom padding (px) below the descender of the last text line.
 * Symmetric-feeling visual padding (smaller than `PADDING_TOP` since
 * top includes the cap-to-baseline distance).
 */
export const HEADER_CARD_PADDING_BOTTOM = 14;

/** Baseline-to-baseline spacing between consecutive title lines. */
export const HEADER_TITLE_LINE_HEIGHT_PX = 20;

/** Baseline-to-baseline spacing between consecutive author lines. */
export const HEADER_AUTHOR_LINE_HEIGHT_PX = 14;

/**
 * Vertical gap (px) between the LAST title baseline and the FIRST
 * author baseline. Larger than a normal line height because it spans
 * the title's descender + the author's cap height.
 */
export const HEADER_TITLE_TO_AUTHOR_GAP_PX = 18;

/** Font size (px) of the title text. */
export const HEADER_TITLE_FONT_SIZE_PX = 16;

/** Size (px) of the roadmap's `icon:`, ahead of the title's first line: one em. */
export const HEADER_TITLE_ICON_PX = HEADER_TITLE_FONT_SIZE_PX;

/** Font size (px) of the author text (subtitle). */
export const HEADER_AUTHOR_FONT_SIZE_PX = 11;

/**
 * Size (px) of the person / people glyph that leads the owner line: one em
 * of the author text, as the frame tab's owner glyph is of its text.
 */
export const HEADER_OWNER_GLYPH_PX = HEADER_AUTHOR_FONT_SIZE_PX;

/** Gap (px) between the owner glyph and the owner name. */
export const HEADER_OWNER_GLYPH_GAP_PX = 3;

/**
 * How far (px) the owner lines sit in from the text column: past the glyph,
 * or flush under the author when the owner's style sets `icon:none`.
 */
export function headerOwnerIndent(ownerStyle?: AuthoredStyle): number {
    return ownerGlyphSlot(HEADER_OWNER_GLYPH_PX, HEADER_OWNER_GLYPH_GAP_PX, ownerStyle);
}

/**
 * How far (px) the link tile's top sits above the last title baseline, so
 * the 14 px tile centres on the 16 px title's capitals.
 */
export const HEADER_LINK_TILE_RISE_PX = 13;

/** Horizontal gap (px) between a company logo and the title / author text. */
export const HEADER_LOGO_GAP_PX = 12;

/**
 * Minimum clearance (px) above and below a company logo inside the card.
 * A logo taller than the text block grows the card to keep it.
 */
export const HEADER_LOGO_PAD_Y_PX = 10;

/**
 * Widest a company logo may draw (px). A logo whose `logo-size:` height
 * would make it wider scales down uniformly until it fits.
 */
export const HEADER_LOGO_MAX_WIDTH_PX = 160;

// FootnoteNode + indexFootnotes / buildFootnotePanel — footnote area at the bottom of the
// chart. Each footnote gets a stable index (1-based, in document order) and
// records its `on:` host references so item / swimlane sequencing can
// emit the matching superscript indicators. An isolated region's
// footnotes continue the numbering after the host's, in include order,
// and share the one panel under a heading row with the region's title.
// An entry whose text does not fit the panel's width wraps onto more
// rows at the title's x. The panel grows to fit: 28 px header + (entry
// rows and region headings × FOOTNOTE_ROW_HEIGHT) + 16 px padding.

import type { FootnoteDeclaration } from '@nowline/core';
import { withDefaultProps } from '@nowline/core/internal';
import { propValue, propValues } from '../dsl-utils.js';
import { entityIconLeadPx, resolveEntityIcon, wrapLedByIcon } from '../entity-icon.js';
import { estimateSemiboldTextWidth } from '../frame-tab-geometry.js';
import { ITEM_LINK_ICON_TILE_SIZE_PX } from '../item-bar-geometry.js';
import type { LayoutContext } from '../layout-context.js';
import { resolveLinkTarget, wrapBeforeTile } from '../link-target.js';
import {
    estimateOwnerNameWidth,
    type OwnerDisplay,
    ownerGlyphSlot,
    resolveOwnerDisplay,
} from '../owner-display.js';
import { isAuthoredStyleEmpty, resolveAuthoredStyle, resolveStyle } from '../style-resolution.js';
import { estimateTextWidth, wrapText } from '../text-measure.js';
import {
    FOOTNOTE_HEADER_HEIGHT_PX,
    FOOTNOTE_ICON_PX,
    FOOTNOTE_PANEL_PADDING_PX,
    FOOTNOTE_ROW_HEIGHT,
} from '../themes/shared.js';
import type {
    AuthoredStyle,
    BoundingBox,
    PositionedFootnoteArea,
    PositionedFootnoteEntry,
    PositionedFootnoteLine,
    PositionedFootnoteOwner,
} from '../types.js';

/** Each footnote's 1-based number (in document order) and its `on:` host ids. */
export interface FootnoteIndex {
    index: Map<string, number>;
    hosts: Map<string, string[]>;
}

/**
 * Pure: depends only on the footnote declarations. Numbers start after
 * `precedingCount` (an isolated region continues after the host and the
 * regions before it). The map's order is document order: the resolver
 * inserts a file's own footnotes as declared, then each merged include's.
 */
export function indexFootnotes(
    footnotes: Map<string, FootnoteDeclaration>,
    precedingCount = 0,
): FootnoteIndex {
    const index = new Map<string, number>();
    const hosts = new Map<string, string[]>();
    [...footnotes.entries()].forEach(([id, f], i) => {
        index.set(id, precedingCount + i + 1);
        hosts.set(id, propValues(f.properties, 'on'));
    });
    return { index, hosts };
}

/** An isolated region's footnotes, numbered and styled by its own context. */
export interface RegionFootnotes {
    /** The region's title, as on its label tab. */
    title: string;
    footnotes: Map<string, FootnoteDeclaration>;
    ctx: LayoutContext;
}

/** Font sizes (px) of an entry's title and description. */
const FOOTNOTE_TEXT_FONT_SIZE_PX = 11;
/** The description column never starts closer than this to the title's x. */
const FOOTNOTE_DESCRIPTION_MIN_OFFSET_PX = 120;
/** Per-character advance the description column is placed by. */
const FOOTNOTE_TITLE_CHAR_ADVANCE_PX = 6;
const DESCRIPTION_LEAD = '— ';
/** Gap (px) between an entry's title and its link tile. */
const FOOTNOTE_LINK_TILE_GAP_PX = 4;
/** How far (px) the link tile's top sits above the title's baseline, so the
 *  14 px tile centres on the 11 px title's capitals. */
const FOOTNOTE_LINK_TILE_RISE_PX = 11;
/** Gap (px) between an entry's title (or its link tile) and its owner, and between its owner and the description. */
const FOOTNOTE_OWNER_GAP_PX = 8;
/** Size (px) of the person / people glyph that leads an owner: one em of the entry's text. */
export const FOOTNOTE_OWNER_GLYPH_PX = FOOTNOTE_TEXT_FONT_SIZE_PX;
/** Gap (px) between an owner's glyph and its name. */
const FOOTNOTE_OWNER_GLYPH_GAP_PX = 3;

/**
 * The panel below the chart, spanning the final canvas (`chartRightX`):
 * the host's footnotes, then each region's under its title, each in
 * document order. The canvas does not grow for the panel: an entry whose
 * title or description runs past the panel's inner right edge wraps onto
 * more rows, which start at the title's x and use the whole width.
 */
export function buildFootnotePanel(
    footnotes: Map<string, FootnoteDeclaration>,
    ctx: LayoutContext,
    chartBottomY: number,
    chartRightX: number,
    regions: readonly RegionFootnotes[] = [],
): PositionedFootnoteArea {
    const boxX = FOOTNOTE_PANEL_PADDING_PX;
    const boxY = chartBottomY + FOOTNOTE_PANEL_PADDING_PX;
    const boxWidth = chartRightX - 2 * FOOTNOTE_PANEL_PADDING_PX;
    const titleX = boxX + 2 * FOOTNOTE_PANEL_PADDING_PX;
    const textRightX = boxX + boxWidth - FOOTNOTE_PANEL_PADDING_PX;
    const firstRowY = boxY + FOOTNOTE_HEADER_HEIGHT_PX + FOOTNOTE_PANEL_PADDING_PX;
    const entries: PositionedFootnoteEntry[] = [];
    let row = 0;
    const add = (
        decls: Map<string, FootnoteDeclaration>,
        source: LayoutContext,
        region?: string,
    ): void => {
        for (const [id, f] of decls) {
            const title = f.title ?? id;
            const description = f.description?.text;
            const authored = resolveAuthoredStyle('footnote', f.properties, source.styleCtx);
            const scale = {
                title: footnoteWidthScale(authored, true),
                description: footnoteWidthScale(authored, false),
            };
            const link = resolveLinkTarget(propValue(f.properties, 'link'));
            const linkSpan = link ? FOOTNOTE_LINK_TILE_GAP_PX + ITEM_LINK_ICON_TILE_SIZE_PX : 0;
            // The footnote's `icon:` leads its title's first row.
            const icon = resolveEntityIcon(authored.icon, source.symbols);
            const iconLead = entityIconLeadPx(icon, FOOTNOTE_ICON_PX);
            // A footnote without its own `owner:` takes `default footnote owner:`.
            const ownerDisplay = resolveOwnerDisplay(
                propValue(
                    withDefaultProps('footnote', f.properties, source.styleCtx.defaults),
                    'owner',
                ),
                source,
            );
            const lines = entryLines(
                title,
                description,
                titleX,
                textRightX,
                linkSpan,
                scale,
                iconLead,
                ownerDisplay,
            );
            const y = firstRowY + row * FOOTNOTE_ROW_HEIGHT;
            const at = (l: { x: number; row: number; text: string }): PositionedFootnoteLine => ({
                x: l.x,
                y: y + l.row * FOOTNOTE_ROW_HEIGHT,
                text: l.text,
            });
            const entry: PositionedFootnoteEntry = {
                number: source.footnoteIndex.get(id) ?? entries.length + 1,
                y,
                title,
                titleLines: lines.title.map(at),
                description,
                style: resolveStyle('footnote', f.properties, source.styleCtx),
            };
            if (lines.description.length > 0) entry.descriptionLines = lines.description.map(at);
            if (link) {
                // After the title's last row, which wraps short of the tile.
                const last = entry.titleLines[entry.titleLines.length - 1];
                entry.link = {
                    ...link,
                    x:
                        last.x +
                        estimateSemiboldTextWidth(last.text, FOOTNOTE_TEXT_FONT_SIZE_PX) *
                            scale.title +
                        FOOTNOTE_LINK_TILE_GAP_PX,
                    y: last.y - FOOTNOTE_LINK_TILE_RISE_PX,
                };
            }
            if (ownerDisplay && lines.owner) {
                const owner: PositionedFootnoteOwner = {
                    kind: ownerDisplay.kind,
                    lines: lines.owner.lines.map(at),
                };
                if (lines.owner.glyphX !== undefined) {
                    owner.glyph = { x: lines.owner.glyphX, y: at(lines.owner.lines[0]).y };
                }
                if (ownerDisplay.style) owner.style = ownerDisplay.style;
                if (ownerDisplay.icon) owner.icon = ownerDisplay.icon;
                entry.owner = owner;
            }
            if (!isAuthoredStyleEmpty(authored)) entry.authored = authored;
            if (icon) entry.icon = icon;
            if (region !== undefined) entry.region = region;
            entries.push(entry);
            row += lines.rows;
        }
    };
    add(footnotes, ctx);
    for (const r of regions) {
        if (r.footnotes.size === 0) continue;
        // The region's heading takes a row of its own above its entries.
        const headingY = firstRowY + row * FOOTNOTE_ROW_HEIGHT;
        row += 1;
        const first = entries.length;
        add(r.footnotes, r.ctx, r.title);
        entries[first].regionHeadingY = headingY;
    }
    const box: BoundingBox = {
        x: boxX,
        y: boxY,
        width: boxWidth,
        height:
            entries.length === 0
                ? 0
                : FOOTNOTE_HEADER_HEIGHT_PX + row * FOOTNOTE_ROW_HEIGHT + FOOTNOTE_PANEL_PADDING_PX,
    };
    return { box, entries };
}

interface EntryLine {
    x: number;
    /** Rows below the entry's first row. */
    row: number;
    text: string;
}

/**
 * Wrap one entry into rows. The title starts at `titleX`; the description
 * follows on the title's row at the description column (`— ` first) and
 * wraps at `titleX`. A wrapped title, or a description whose first word
 * does not fit beside the title, starts the description on a row of its
 * own. A single word wider than the panel stays whole on its row, as
 * `wrapText` never splits a word.
 */
function entryLines(
    title: string,
    description: string | undefined,
    titleX: number,
    textRightX: number,
    /** Width a link tile takes after the title, gap included; 0 without one. */
    linkSpan = 0,
    /** How much wider than the estimate a styled title and description draw. */
    scale: { title: number; description: number } = { title: 1, description: 1 },
    /** Width the footnote's `icon:` takes ahead of the title's first row, gap included. */
    iconLead = 0,
    /** The entry's `owner:`, led by its glyph and placed after the title. */
    owner?: OwnerDisplay,
): {
    title: EntryLine[];
    description: EntryLine[];
    owner?: { glyphX: number | undefined; lines: EntryLine[] };
    rows: number;
} {
    const fullWidth = textRightX - titleX;
    // A wide (styled) run is measured against proportionally less room, and
    // a linked title wraps short of its tile, by the semibold estimate the
    // tile is placed with (`buildFootnotePanel`). An icon leads the first
    // row like an emoji and a space (`wrapLedByIcon`).
    let lastRows: string[] = [];
    const fitTitle = (budget: number): string[] => {
        lastRows = wrapLedByIcon(
            title,
            iconLead,
            budget,
            budget,
            (line) => estimateTextWidth(line, FOOTNOTE_TEXT_FONT_SIZE_PX) * scale.title,
            (firstWidth) => fitsOrWraps(title, budget / scale.title, firstWidth / scale.title),
        );
        return lastRows;
    };
    const titleRows =
        linkSpan > 0
            ? wrapBeforeTile(
                  fullWidth,
                  linkSpan,
                  fitTitle,
                  (line) =>
                      estimateSemiboldTextWidth(line, FOOTNOTE_TEXT_FONT_SIZE_PX) * scale.title +
                      (lastRows.length === 1 ? iconLead : 0),
              )
            : fitTitle(fullWidth);
    const titleLines = titleRows.map((text, row) => ({
        x: row === 0 ? titleX + iconLead : titleX,
        row,
        text,
    }));

    // The owner is one unit, glyph first: after the title (and its tile) on
    // the title's last row when all of it fits there, else on rows of its
    // own at the title's x, with the glyph on the first. A name wider than
    // the panel wraps under its first line, past the glyph.
    let ownerOut: { glyphX: number | undefined; lines: EntryLine[] } | undefined;
    let ownerEndX: number | undefined;
    let blockRows = titleRows.length;
    if (owner) {
        const slot = ownerGlyphSlot(
            FOOTNOTE_OWNER_GLYPH_PX,
            FOOTNOTE_OWNER_GLYPH_GAP_PX,
            owner.style,
        );
        const nameWidth = (text: string): number =>
            estimateOwnerNameWidth(
                text,
                FOOTNOTE_TEXT_FONT_SIZE_PX,
                owner.style,
                estimateTextWidth(text, FOOTNOTE_TEXT_FONT_SIZE_PX) * scale.description,
            );
        const lastTitle = titleRows[titleRows.length - 1] ?? '';
        const besideX =
            titleX +
            (titleRows.length === 1 ? iconLead : 0) +
            estimateSemiboldTextWidth(lastTitle, FOOTNOTE_TEXT_FONT_SIZE_PX) * scale.title +
            linkSpan +
            FOOTNOTE_OWNER_GAP_PX;
        const glyphX = (x: number): number | undefined => (slot > 0 ? x : undefined);
        if (besideX + slot + nameWidth(owner.text) <= textRightX) {
            ownerOut = {
                glyphX: glyphX(besideX),
                lines: [{ x: besideX + slot, row: titleRows.length - 1, text: owner.text }],
            };
            ownerEndX = besideX + slot + nameWidth(owner.text);
        } else {
            const rows = wrapText(
                owner.text,
                fullWidth - slot,
                FOOTNOTE_TEXT_FONT_SIZE_PX,
                undefined,
                nameWidth,
            );
            ownerOut = {
                glyphX: glyphX(titleX),
                lines: (rows.length > 0 ? rows : [owner.text]).map((text, i) => ({
                    x: titleX + slot,
                    row: titleRows.length + i,
                    text,
                })),
            };
            blockRows += ownerOut.lines.length;
        }
    }
    const withOwner = ownerOut ? { owner: ownerOut } : {};
    if (!description) {
        return { title: titleLines, description: [], ...withOwner, rows: blockRows };
    }

    const leadWidth = estimateTextWidth(DESCRIPTION_LEAD, FOOTNOTE_TEXT_FONT_SIZE_PX);
    const firstWord = description.trim().split(/\s+/)[0] ?? '';
    const columnX =
        titleX +
        Math.max(
            FOOTNOTE_DESCRIPTION_MIN_OFFSET_PX,
            title.length * FOOTNOTE_TITLE_CHAR_ADVANCE_PX * scale.title + linkSpan + iconLead,
            // A link tile sits at the title's semibold-estimated end, which
            // runs past the per-character advance for capitals: the column
            // starts one gap past the tile.
            linkSpan > 0
                ? estimateSemiboldTextWidth(title, FOOTNOTE_TEXT_FONT_SIZE_PX) * scale.title +
                      linkSpan +
                      FOOTNOTE_LINK_TILE_GAP_PX +
                      iconLead
                : 0,
            // The description follows an owner beside the title by one gap.
            ownerEndX !== undefined ? ownerEndX + FOOTNOTE_OWNER_GAP_PX - titleX : 0,
        );
    const besideTitle =
        blockRows === 1 &&
        leadWidth + estimateTextWidth(firstWord, FOOTNOTE_TEXT_FONT_SIZE_PX) * scale.description <=
            textRightX - columnX;
    const firstX = besideTitle ? columnX : titleX;
    const firstRow = besideTitle ? blockRows - 1 : blockRows;
    const rows = fitsOrWraps(
        description,
        fullWidth / scale.description,
        (textRightX - firstX - leadWidth) / scale.description,
    );
    const descriptionLines = rows.map((text, i) => ({
        x: i === 0 ? firstX : titleX,
        row: firstRow + i,
        text: i === 0 ? `${DESCRIPTION_LEAD}${text}` : text,
    }));
    return {
        title: titleLines,
        description: descriptionLines,
        ...withOwner,
        rows: firstRow + rows.length,
    };
}

/**
 * How much wider than the regular sans estimate a footnote's styled text
 * draws: a `font:mono` title or description, or a `weight:bold` title (the
 * title's own semibold is already in the estimate), by the 1.05 the marker
 * labels and meta line use; 1 otherwise, so an unstyled entry measures as
 * before.
 */
function footnoteWidthScale(authored: AuthoredStyle, isTitle: boolean): number {
    const wide = authored.font === 'mono' || (isTitle && authored.weight === 'bold');
    return wide ? FOOTNOTE_WIDE_TEXT_FACTOR : 1;
}

const FOOTNOTE_WIDE_TEXT_FACTOR = 1.05;

/**
 * `text` as is when it fits `firstWidth`, else wrapped (`wrapText`, which
 * collapses whitespace), so an entry that fits keeps its exact text.
 */
function fitsOrWraps(text: string, width: number, firstWidth: number): string[] {
    if (estimateTextWidth(text, FOOTNOTE_TEXT_FONT_SIZE_PX) <= firstWidth) return [text];
    const rows = wrapText(text, width, FOOTNOTE_TEXT_FONT_SIZE_PX, firstWidth);
    return rows.length > 0 ? rows : [text];
}

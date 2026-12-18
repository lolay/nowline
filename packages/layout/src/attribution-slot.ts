// Where the "Powered by nowline" mark draws (`attribution-position`,
// specs/rendering.md § Attribution, specs/layout-phases.md f16). Four slots,
// each a box the mark fills: `swimlane` (the bottom of the last lane's
// label column), `header` (the bottom-right of the header card, or the
// empty top-left cell when the roadmap draws no card), and `bottom` (a band
// under the content, the mark's old home). `auto` takes the first with room.
//
// The rules live here once: measure decides the slot (header growth feeds
// the chart's position), finalize f16 computes the box, `paginate` re-tests a
// lane slot per page. A different drawing of the mark reuses the boxes.

import { FRAME_TAB_OFFSET_FROM_BOX_PX } from './frame-tab-geometry.js';
import {
    ATTRIBUTION_GLYPH_HEIGHT,
    ATTRIBUTION_GLYPH_WIDTH,
    ATTRIBUTION_SCALE,
    ATTRIBUTION_WORDMARK_FONT_SIZE,
    FRAME_TAB_HEIGHT_PX,
    GUTTER_PX,
} from './themes/shared.js';
import type {
    AttributionPosition,
    AttributionSlot,
    BoundingBox,
    PositionedAttribution,
    PositionedIncludeRegion,
    PositionedSwimlane,
} from './types.js';

/** The mark's inset from a lane's left edge and bottom: the frame tab's own offset. */
export const LANE_MARK_INSET_PX = FRAME_TAB_OFFSET_FROM_BOX_PX;
/** The label column's least width for the mark: its inset and its width. */
export const LANE_MARK_MIN_COLUMN_PX = LANE_MARK_INSET_PX + ATTRIBUTION_GLYPH_WIDTH;
/** A lane's top to the bottom of its tab, plus the breathing room under it. */
export const LANE_TAB_FOOT_PX = 10 + FRAME_TAB_HEIGHT_PX + 6;
/** The tab's bottom edge below the lane's top (no breathing room). */
export const LANE_TAB_BOTTOM_PX = 10 + FRAME_TAB_HEIGHT_PX;
/** From the mark's top to its text baseline. */
export const ATTRIBUTION_BASELINE_PX = ATTRIBUTION_WORDMARK_FONT_SIZE * ATTRIBUTION_SCALE;
/** The band under the content: a gutter above and below the mark. */
export const ATTRIBUTION_BAND_PX = 2 * GUTTER_PX + ATTRIBUTION_GLYPH_HEIGHT;
/** What the band adds over the tail every slot keeps under the content. */
export const ATTRIBUTION_BAND_EXTRA_PX = ATTRIBUTION_BAND_PX - GUTTER_PX;

const EPS = 1e-9;

export interface SlotInputs {
    requested: AttributionPosition;
    /** The roadmap has a lane for the `swimlane` slot (a main lane, or one in an isolated region). */
    hasLane: boolean;
    /** The header is beside the chart (a label column exists). */
    beside: boolean;
    /** The header draws a card. */
    hasCard: boolean;
    /** The label column's width (beside), else 0. */
    chartLeftX: number;
    /**
     * With no card: the header rows leave an empty top-left cell tall enough
     * for the mark. Known once the header rows are sized; before that, false.
     */
    cellRoom?: boolean;
}

export interface SlotChoice {
    slot: AttributionSlot;
    fallback?: { from: 'swimlane' | 'header' };
}

/** Whether the lane-label column is wide enough for the mark under a lane's tab. */
export function columnHoldsMark(chartLeftX: number): boolean {
    return chartLeftX + EPS >= LANE_MARK_MIN_COLUMN_PX;
}

/**
 * The slot the mark takes. `auto`: `swimlane`, then `header`, then `bottom`,
 * with no fallback to report. An explicit `swimlane` or `header` with no room
 * draws at `bottom` and says so (NL.I1009); `header` with a card always has
 * room (the card grows a row), and `bottom` never falls back.
 */
export function chooseSlot(input: SlotInputs): SlotChoice {
    const { requested } = input;
    const swimlane = input.hasLane && input.beside && columnHoldsMark(input.chartLeftX);
    const header =
        input.hasCard ||
        (input.beside && columnHoldsMark(input.chartLeftX) && input.cellRoom === true);
    if (requested === 'bottom') return { slot: 'bottom' };
    if (requested === 'swimlane') {
        if (swimlane) return { slot: 'swimlane' };
        return input.hasLane
            ? { slot: 'bottom', fallback: { from: 'swimlane' } }
            : { slot: 'bottom' };
    }
    if (requested === 'header') {
        return header ? { slot: 'header' } : { slot: 'bottom', fallback: { from: 'header' } };
    }
    if (swimlane) return { slot: 'swimlane' };
    if (header) return { slot: 'header' };
    return { slot: 'bottom' };
}

/**
 * Every leaf lane of the model: the main lanes and the lanes of each isolated
 * region, descending into `nested` (a leaf has none), in document order.
 */
export function leafLanes(
    swimlanes: readonly PositionedSwimlane[],
    includes: readonly Pick<PositionedIncludeRegion, 'nestedSwimlanes'>[],
): PositionedSwimlane[] {
    const out: PositionedSwimlane[] = [];
    const walk = (lane: PositionedSwimlane): void => {
        if (lane.nested.length === 0) out.push(lane);
        else for (const n of lane.nested) walk(n);
    };
    for (const lane of swimlanes) walk(lane);
    for (const region of includes) for (const lane of region.nestedSwimlanes) walk(lane);
    return out.sort((a, b) => a.box.y - b.box.y);
}

/**
 * The last leaf lane: the greatest `box.y + box.height`, the later in document
 * order on a tie. Undefined for a roadmap with no lane.
 */
export function lastLeafLane(
    swimlanes: readonly PositionedSwimlane[],
    includes: readonly Pick<PositionedIncludeRegion, 'nestedSwimlanes'>[],
): PositionedSwimlane | undefined {
    let last: PositionedSwimlane | undefined;
    for (const lane of leafLanes(swimlanes, includes)) {
        if (!last || lane.box.y + lane.box.height >= last.box.y + last.box.height) last = lane;
    }
    return last;
}

/** The `swimlane` slot: the bottom-left of `lane`'s label column, aligned with its tab. */
export function laneMarkBox(lane: BoundingBox, bottom = lane.y + lane.height): BoundingBox {
    return {
        x: lane.x + LANE_MARK_INSET_PX,
        y: bottom - LANE_MARK_INSET_PX - ATTRIBUTION_GLYPH_HEIGHT,
        width: ATTRIBUTION_GLYPH_WIDTH,
        height: ATTRIBUTION_GLYPH_HEIGHT,
    };
}

/** Whether a lane's mark box clears the lane's tab (or its top inset, with no tab). */
export function laneMarkClearsTab(lane: PositionedSwimlane, box: BoundingBox): boolean {
    const top = lane.box.y + (lane.tab ? LANE_TAB_FOOT_PX : LANE_MARK_INSET_PX);
    return box.y + EPS >= top;
}

/**
 * The `header` slot with a card: its bottom-right, the mark's baseline on the
 * card's last text row (`HEADER_CARD_PADDING_BOTTOM` above the card's bottom).
 */
export function cardMarkBox(
    card: BoundingBox,
    paddingX: number,
    paddingBottom: number,
): BoundingBox {
    const baseline = card.y + card.height - paddingBottom;
    return {
        x: card.x + card.width - paddingX - ATTRIBUTION_GLYPH_WIDTH,
        y: baseline - ATTRIBUTION_BASELINE_PX,
        width: ATTRIBUTION_GLYPH_WIDTH,
        height: ATTRIBUTION_GLYPH_HEIGHT,
    };
}

/** The `header` slot with no card: the empty top-left cell, its bottom where a card's would be. */
export function cellMarkBox(rowsBottomY: number): BoundingBox {
    return {
        x: LANE_MARK_INSET_PX,
        y: rowsBottomY - ATTRIBUTION_GLYPH_HEIGHT,
        width: ATTRIBUTION_GLYPH_WIDTH,
        height: ATTRIBUTION_GLYPH_HEIGHT,
    };
}

/** The cell has room when the mark clears a 4 px top inset (the beside card's own). */
export function cellHoldsMark(rowsBottomY: number): boolean {
    return rowsBottomY - ATTRIBUTION_GLYPH_HEIGHT + EPS >= 4;
}

/** The `bottom` slot: the band under the content, at the canvas's right. */
export function bottomMarkBox(canvasRightX: number, contentBottomY: number): BoundingBox {
    return {
        x: canvasRightX - GUTTER_PX - ATTRIBUTION_GLYPH_WIDTH,
        y: contentBottomY + GUTTER_PX,
        width: ATTRIBUTION_GLYPH_WIDTH,
        height: ATTRIBUTION_GLYPH_HEIGHT,
    };
}

/** The model's `attribution` record for a slot choice. */
export function positionedAttribution(
    requested: AttributionPosition,
    choice: SlotChoice,
    bottomBox: BoundingBox,
): PositionedAttribution {
    return {
        requested,
        slot: choice.slot,
        ...(choice.fallback ? { fallback: choice.fallback } : {}),
        bottomBox,
    };
}

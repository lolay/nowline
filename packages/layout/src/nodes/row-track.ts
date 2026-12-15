// Row track — the child loop that `SwimlaneNode` and `GroupNode` share
// (specs/layout-phases.md §3.8). Feeds a lane's or a group's content to
// a `RowPacker` in DSL order: an item is measured (`measureItem`) so the
// packer can bump it to a fresh row before `sequenceItem` places it with
// the same measure; a parallel or nested group goes through `sequenceOne`,
// on the last row when it fits beside that row's content, else on a fresh
// row of its own. The callers keep what differs between them: the lane
// its title tab and top-pad collapse, the group its header and body. Both
// read the packer's used height and right edge, and the track's span in
// time, from the result.

import type { GroupBlock, SwimlaneDeclaration } from '@nowline/core';
import { isItemDeclaration } from '@nowline/core';
import { type TrackNode, trackChildren } from '@nowline/core/internal';
import {
    CONTAINER_BODY_PAD_PX,
    CONTAINER_HEADER_CLEARANCE_PX,
    containerHeaderRightX,
} from '../container-header-geometry.js';
import { ITEM_SPILL_GUTTER_PX } from '../item-bar-geometry.js';
import { type LayoutContext, type LayoutHelpers, newCursor } from '../layout-context.js';
import { RowPacker } from '../row-packer.js';
import { resolveChildStart } from '../start-rules.js';
import type { PositionedItem, PositionedTrackChild } from '../types.js';
import { itemSpanPx } from '../working-span.js';
import { trackChildPaintedRightX } from './content-extent.js';
import { measureItem } from './item-measure.js';
import {
    firstBarOffsetY,
    hasUnevenRow,
    restoreSequencing,
    rowBarTargets,
    snapshotSequencing,
    withBarFloor,
} from './row-equalize.js';
import { sequenceItem } from './sequence-item.js';

/** Ids of every named item under `node`, `node` included. */
function itemIdsUnder(node: TrackNode): string[] {
    if (isItemDeclaration(node)) return node.name ? [node.name] : [];
    return trackChildren(node).flatMap(itemIdsUnder);
}

export interface RowTrackOrigin {
    /** Left edge of the track: the lane's left x, or the group's content left x. */
    leftX: number;
    /** Top of the first row (the packer's `originY`). */
    firstRowY: number;
}

export interface RowTrackResult {
    children: PositionedTrackChild[];
    /**
     * Compact cursor, in time: item duration ends and blocks' compact ends
     * only, never a caption spill.
     */
    timeCursorX: number;
    /**
     * Earliest child start, in time: where a group's bracket and body open.
     * The track's left x when it has no children.
     */
    timeStartX: number;
    /** The packer the children were fed to; read `usedHeight()` and `usedRightX()` from it. */
    packer: RowPacker;
}

/**
 * Sequence a lane's or a group's track children (core's `trackChildren`:
 * description directives skipped) into rows starting at `origin`, in DSL
 * order. Nested blocks recurse through `sequenceOne`, which carries the
 * inherited state (cursor, flow key) the walk alone does not.
 */
export function sequenceRowTrack(
    container: SwimlaneDeclaration | GroupBlock,
    origin: RowTrackOrigin,
    ctx: LayoutContext,
    helpers: LayoutHelpers,
    firstRowBarFloor = 0,
): RowTrackResult {
    // Bars on one row grow to the row's tallest (`row-equalize.ts`). Rows
    // are known only once placed, so a track whose rows came out uneven is
    // placed again from the same context state, each child floored at the
    // target of the row it landed on. A grown row moves the rows below it,
    // and a slack corridor checks a row's y, so a child can land on another
    // row the next time: the result is checked again, with floors that only
    // rise, until every row is even. Floors are bounded by the tallest bar,
    // so this settles; the cap only guards that reasoning.
    //
    // A titled block that fits beside a row of bare items would put its bars
    // a header band below theirs. The pass asks for that row's bars to sit
    // lower (`wantRowOffsets`, keyed by the child that opens the row), and
    // the track is placed again with them there, so the block joins level.
    // A lowered row that no block joins level on that pass (a taller row
    // can meet a slack corridor and move what follows) is put back and not
    // lowered again, so items never sit a header band low beside nothing.
    const snapshot = snapshotSequencing(ctx);
    const parentFloor = (row: number) => (row === 0 ? firstRowBarFloor : 0);
    const childFloors: number[] = [];
    const rowOffsets = new Map<number, number>();
    const refused = new Set<number>();
    const floorOf: BarFloor = (child, row) => Math.max(childFloors[child] ?? 0, parentFloor(row));
    let pass = placeRowTrack(container, origin, ctx, helpers, floorOf, rowOffsets);
    for (let placed = 1; placed < MAX_TRACK_PLACEMENTS; placed++) {
        let lowered = false;
        for (const opener of pass.unmetOpeners) {
            rowOffsets.delete(opener);
            refused.add(opener);
            lowered = true;
        }
        for (const [opener, offset] of pass.wantRowOffsets) {
            if (refused.has(opener)) continue;
            if (offset > (rowOffsets.get(opener) ?? 0) + BAR_LEVEL_TOLERANCE_PX) {
                rowOffsets.set(opener, offset);
                lowered = true;
            }
        }
        const targets = rowBarTargets(pass.children, pass.rowOf);
        const uneven = hasUnevenRow(pass.children, pass.rowOf, targets);
        if (!lowered && !uneven) break;
        if (uneven) {
            pass.rowOf.forEach((row, child) => {
                childFloors[child] = Math.max(childFloors[child] ?? 0, targets.get(row) ?? 0);
            });
        }
        restoreSequencing(ctx, snapshot);
        pass = placeRowTrack(container, origin, ctx, helpers, floorOf, rowOffsets);
    }
    return pass.result;
}

/**
 * Most placements of one track: the first, one with rows lowered to meet a
 * titled block, the equalized one, and three more for a child that a moved
 * row sent to another row.
 */
const MAX_TRACK_PLACEMENTS = 6;

/** Two first-bar offsets closer than this put the bars level on one row. */
const BAR_LEVEL_TOLERANCE_PX = 0.01;

/** The least bar height for the `child`-th child, landed on row `row`. */
type BarFloor = (child: number, row: number) => number;

interface RowTrackPass {
    result: RowTrackResult;
    children: PositionedTrackChild[];
    /** The row each of `children` landed on. */
    rowOf: number[];
    /**
     * Rows whose bars should sit lower so a titled block can join them, by
     * the index of the child that opens the row: the block's first-bar
     * offset, to use as the row's `contentOffsetY`.
     */
    wantRowOffsets: Map<number, number>;
    /** Children whose row was lowered (`rowOffsets`) but no block joined it level. */
    unmetOpeners: number[];
}

/** One placement of a track, each child's first-row bars at least `floorOf` tall. */
function placeRowTrack(
    container: SwimlaneDeclaration | GroupBlock,
    origin: RowTrackOrigin,
    ctx: LayoutContext,
    helpers: LayoutHelpers,
    floorOf: BarFloor,
    rowOffsets: ReadonlyMap<number, number>,
): RowTrackPass {
    const step = ctx.bandScale.step();
    const bandwidth = ctx.bandScale.bandwidth();
    const rowOf: number[] = [];
    const leftX = origin.leftX;

    // Topmost-fit row pack. See `RowPacker` for the full contract.
    // The packer owns the rows; we feed it children in DSL order and
    // it returns each child's resolved (rowIndex, y).
    const packer = new RowPacker({
        laneLeftX: leftX,
        originY: origin.firstRowY,
        minRowHeight: step,
        slackCorridors: ctx.slackCorridors,
    });
    let timeCursorX = leftX;
    let timeStartX = Number.POSITIVE_INFINITY;
    // Items not yet placed in this track: an item never bumps for the slack
    // arrow of one still to come, since rows never move up and that item
    // would follow it down.
    const pendingIds = new Set(trackChildren(container).flatMap(itemIdsUnder));

    const children: PositionedTrackChild[] = [];
    // The child that opened each row, and rows to lower next pass.
    const rowOpener: number[] = [];
    const wantRowOffsets = new Map<number, number>();
    // Rows a block joined level without being shifted: what lowering one is for.
    const metRows = new Set<number>();
    for (const child of trackChildren(container)) {
        for (const id of itemIdsUnder(child)) pendingIds.delete(id);
        const childIndex = children.length;
        const rowOffsetIfNew = rowOffsets.get(childIndex) ?? 0;
        if (!isItemDeclaration(child)) {
            const blockStart = resolveChildStart(child, timeCursorX, ctx);
            // A block that fits beside the last row's content joins it, its
            // first bar level with that row's bars (`contentOffsetY`). A block
            // whose bars sit higher is placed again lower to meet them. One
            // whose bars sit lower (a titled group beside bare items) asks for
            // the row to be lowered on the next pass and opens a fresh row on
            // this one. A block whose first item a slack arrow drops to an
            // inner row opens a fresh row: its bars are a whole row down.
            const beforeBlock = snapshotSequencing(ctx);
            let placement = packer.placeBlock(blockStart, rowOffsetIfNew);
            let cursor = newCursor(blockStart, placement.y);
            const sequenceAt = (y: number) => {
                restoreSequencing(ctx, beforeBlock);
                cursor = newCursor(blockStart, y);
                return helpers.sequenceOne(
                    child,
                    cursor,
                    ctx,
                    floorOf(childIndex, placement.rowIndex),
                );
            };
            let positioned = sequenceAt(placement.y);
            let rowLevel = packer.rowContentOffsetY(placement.rowIndex);
            let offset = firstBarOffsetY(positioned);
            if (placement.joined && offset > rowLevel + BAR_LEVEL_TOLERANCE_PX) {
                if (opensOnFirstRow(positioned, step)) {
                    const opener = rowOpener[placement.rowIndex];
                    wantRowOffsets.set(opener, Math.max(wantRowOffsets.get(opener) ?? 0, offset));
                }
                placement = packer.placeBlockOnFreshRow(rowOffsetIfNew);
                positioned = sequenceAt(placement.y);
                rowLevel = packer.rowContentOffsetY(placement.rowIndex);
                offset = firstBarOffsetY(positioned);
            }
            let shift = 0;
            if (offset < rowLevel - BAR_LEVEL_TOLERANCE_PX) {
                shift = rowLevel - offset;
                positioned = sequenceAt(placement.y + shift);
                if (
                    Math.abs(firstBarOffsetY(positioned) + shift - rowLevel) >
                    BAR_LEVEL_TOLERANCE_PX
                ) {
                    shift = 0;
                    if (placement.joined) placement = packer.placeBlockOnFreshRow(rowOffsetIfNew);
                    positioned = sequenceAt(placement.y);
                }
            }
            const rowIndex = placement.rowIndex;
            if (placement.joined && shift === 0) metRows.add(rowIndex);
            rowOpener[rowIndex] ??= childIndex;
            children.push(positioned);
            rowOf.push(rowIndex);
            // A block's box spans only its dates, so a caption its children
            // spill and a header title that runs past its end are outside
            // it; the row reserves them, as it does an item's spill, so the
            // next child drops a row rather than landing on them
            // (specs/true-width-layout.md §3.2, §3.3). The time cursor takes
            // the block's end in time, so that child still starts on its
            // date, as in engine C (specs/scheduler-unification.md §8
            // decision 7).
            const blockEnd = positioned.box.x + positioned.box.width;
            const blockHeight = shift + Math.max(step, cursor.height);
            const contentRight = reservedRightX(positioned);
            packer.commitBlock({
                rowIndex,
                placed: positioned,
                blockHeight,
                blockEnd,
                contentOffsetY: shift + firstBarOffsetY(positioned),
                spillReservation: contentRight > blockEnd ? contentRight : null,
                paintedRight: trackChildPaintedRightX(positioned),
                headerClearX: headerClearX(positioned),
            });
            timeStartX = Math.min(timeStartX, cursor.startX);
            timeCursorX = Math.max(timeCursorX, cursor.x);
            continue;
        }

        const item = child;
        const desiredStart = resolveChildStart(item, timeCursorX, ctx);
        // Measure the item where `sequenceItem` will place it, so the row
        // pack can decide BEFORE handing off: the measure gives the logical
        // extent and the bar's growth, and `sequenceItem` reuses it. Under
        // `show` the bar snaps to a working day; the cursor below keeps the
        // raw start.
        const predictedStart = ctx.scale.startX(desiredStart);
        const natural = measureItem(item, predictedStart, ctx);
        const desiredEnd = natural.itemStartX + natural.naturalWidth;
        const { rowIndex, y: rowY } = packer.placeItem({
            childId: item.name ?? '',
            desiredStart: natural.itemStartX,
            desiredEnd,
            predictedHeight: step + natural.barExtra,
            pendingIds,
            rowOffsetIfNew,
        });
        rowOpener[rowIndex] ??= childIndex;
        // The row's floor grows the bar to the row's tallest
        // (`row-equalize.ts`); only its height changes, never its extent.
        const measure = withBarFloor(natural, floorOf(children.length, rowIndex), bandwidth);
        // Row pitch = `step()` + the bar's growth. Keeps the inter-row
        // visible gap (= step - bandwidth) intact when a title wraps or an
        // item's labels wrap and grow the bar. The placed box is
        // `bandwidth + barExtra` tall, so this is also the placed pitch.
        const pitch = step + measure.barExtra;

        const cursor = newCursor(desiredStart, rowY);
        const positioned = sequenceItem(item, cursor, ctx, measure);
        children.push(positioned);
        rowOf.push(rowIndex);
        timeStartX = Math.min(timeStartX, cursor.startX);

        // The painted footprint in LOGICAL space: the item's span, or the
        // painted box when the 1 px floor makes it wider. The row packer
        // keeps it, so a following bar never overlaps it.
        const itemLogicalEnd = Math.max(
            measure.itemStartX + measure.naturalWidth,
            positioned.box.x + positioned.box.width,
        );
        // The time cursor advances by the duration, so the next chained
        // item starts on its date, as in engine C.
        const durationEnd = measure.breaks
            ? measure.breaks.end
            : predictedStart + itemSpanPx(ctx, predictedStart, measure.durationDays);
        timeCursorX = Math.max(timeCursorX, durationEnd);

        packer.commitItem({
            rowIndex,
            placed: positioned,
            logicalEnd: itemLogicalEnd,
            spillReservation: itemSpillReservation(positioned),
            rowHeight: pitch,
        });
    }

    if (timeStartX === Number.POSITIVE_INFINITY) timeStartX = ctx.scale.startX(leftX);
    const unmetOpeners = rowOpener.filter(
        (opener, row) => (rowOffsets.get(opener) ?? 0) > 0 && !metRows.has(row),
    );
    return {
        result: { children, timeCursorX, timeStartX, packer },
        children,
        rowOf,
        wantRowOffsets,
        unmetOpeners,
    };
}

/**
 * The row reservation an item's spill claims, or null when nothing spills.
 * `decorationsRightX` already aggregates the spilled dot / icon / footnote /
 * caption right edges from `sequenceItem`; the chip column tracks separately
 * via `chipsRightX`. A 6 px buffer leaves the next chained item's bar a
 * visible gutter (`ITEM_SPILL_GUTTER_PX`) past the spilled cluster instead of
 * butting against it.
 */
function itemSpillReservation(item: PositionedItem): number | null {
    // A caption cluster in the first gap of an item with breaks lies inside
    // the item's hull, which the packer already holds (specs/break.md §6): it
    // reserves nothing past the last stretch.
    if (item.captionPlacement === 'gap') return null;
    const spills =
        item.textSpills ||
        item.chipsOutside ||
        item.dotSpills ||
        item.iconSpills ||
        item.footnoteSpills;
    if (!spills) return null;
    return (
        Math.max(item.decorationsRightX, item.chipsOutside ? item.chipsRightX : 0) +
        ITEM_SPILL_GUTTER_PX
    );
}

/**
 * True when a block's first child sits on the block's first inner row, and
 * so on down its first children: its bars are a header band below its top,
 * not a whole row. A slack arrow can drop a block's first item a row; the
 * row beside it is not lowered to meet that.
 */
function opensOnFirstRow(child: PositionedTrackChild, step: number): boolean {
    if (child.kind === 'item') return true;
    const first = child.children[0];
    if (!first) return true;
    const firstRowBottom = child.box.y + child.headerHeight + CONTAINER_BODY_PAD_PX + step;
    return first.box.y < firstRowBottom && opensOnFirstRow(first, step);
}

/**
 * Least space between one block's header text and the next block's title on
 * a shared row: two clearances, so two titles at one size and baseline read
 * as two, not as one title with a wide space.
 */
const HEADER_TO_HEADER_GAP_PX = 2 * CONTAINER_HEADER_CLEARANCE_PX;

/**
 * Where the next block on a row may start beside a placed block: past its
 * header text, the right-aligned cluster (`before:` glyph, footnotes,
 * `past <cap>` caption) included, plus clearance. Undefined when the block
 * draws no header text.
 */
export function headerClearX(block: PositionedTrackChild): number | undefined {
    if (block.kind === 'item') return undefined;
    const right = Math.max(
        containerHeaderRightX(block),
        block.overrun?.caption?.rightX ?? -Infinity,
    );
    return Number.isFinite(right) ? right + HEADER_TO_HEADER_GAP_PX : undefined;
}

/**
 * Rightmost x a placed child reserves on its row: an item's bar or spill
 * reservation; for a group or parallel, whose box spans only its dates, the
 * furthest of its header (title and glyphs, plus clearance) and its
 * children's reservations.
 */
export function reservedRightX(child: PositionedTrackChild): number {
    const boxRight = child.box.x + child.box.width;
    if (child.kind === 'item') return Math.max(boxRight, itemSpillReservation(child) ?? boxRight);
    const headerRight = containerHeaderRightX(child);
    return Math.max(
        boxRight,
        headerRight > boxRight ? headerRight + CONTAINER_HEADER_CLEARANCE_PX : boxRight,
        ...child.children.map(reservedRightX),
    );
}

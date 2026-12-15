// RowPacker — the row-pack engine shared by `SwimlaneNode` and
// `GroupNode`. A child never lands above the one before it
// (specs/true-width-layout.md §3.2), so it either joins the last row or
// opens a new one below it: it drops a row when it would collide with the
// last row's `rightEdge`, caption `spillX`, or a slack-arrow corridor.
// Each row's height is the max of its placed children's heights, with a
// per-packer minimum.
//
// A row a multi-track block opened is taller than one row of bars: the
// block's lower tracks sit inside it. Those tracks are the row's lower
// levels. A child that does not fit beside the previous child tries each
// level below it in the same row, where it fits when its painted footprint
// clears everything already painted in the row, before a fresh row opens
// (`lowerLevelTops`, `footprintFits`, `commitLower`).
//
// Two-phase API per child:
//   1) `placeItem(...)` / `placeBlock(...)` decides which row the child
//      lands on. The caller then sequences the child at the returned
//      `(rowIndex, y)`, producing a fully positioned subtree.
//   2) `commitItem(...)` / `commitBlock(...)` records the placed child
//      back into the packer so the row's `rightEdge` / `spillX` advance
//      and the row's height grows to accommodate the new child.
//
// A child only ever commits to the last row, so a row that grows has no
// rows below it to move.

import type { PositionedItem, PositionedTrackChild, SlackCorridor } from './types.js';

export interface PackedRow {
    /** Top-y of the row in canvas px. */
    y: number;
    /** Visible height of the row. Grows with the tallest committed child. */
    height: number;
    /** Logical x of the rightmost extent reached by a committed child. */
    rightEdge: number;
    /** Reserved x for caption spill. Items whose `desiredStart < spillX`
     *  bump to a new row even if `rightEdge` would let them in. */
    spillX: number;
    /** How far below `y` an item joining this row sits: 0 for a row of items,
     *  and for a row a parallel or group opened, the distance from its top to
     *  its first track, so the item beside it aligns with that track rather
     *  than with the block's header band. */
    contentOffsetY: number;
    /** Least x a block joining this row may start at: past the header text
     *  (title, glyphs, footnotes, overrun caption) of every block already on
     *  it, plus clearance, so two headers never run together. */
    headerClearX: number;
    /** What committed children paint in this row, for a child that drops to
     *  a lower level of it (`footprintFits`). */
    footprints: FootprintRect[];
    /** Top and height of every bar committed to this row, nested ones
     *  included: the row's levels. */
    bars: BarSpan[];
}

/** A painted rectangle in canvas px: a bar, a spilled caption, a header. */
export interface FootprintRect {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
}

/** One bar's top and height. */
export interface BarSpan {
    top: number;
    height: number;
}

/** What a placed child paints and where its bars are, for the row's levels. */
export interface ChildFootprint {
    /** Top of the child's first-row bars: the level it sits on. */
    levelTop: number;
    footprints: FootprintRect[];
    bars: BarSpan[];
}

export interface RowPackerOptions {
    /** Logical left x of the track this packer owns (lane left edge or
     *  group's content left). New rows reset their `rightEdge` /
     *  `spillX` to this value. */
    laneLeftX: number;
    /** Top-y of the first row. */
    originY: number;
    /** Minimum height of any row. Typically `bandScale.step()`. */
    minRowHeight: number;
    /** Slack-arrow corridors to avoid. Items whose vertical band
     *  intersects a corridor at the candidate row bump to a new row. */
    slackCorridors: SlackCorridor[];
}

/** Item placement query — passed to `placeItem` BEFORE sequencing. */
export interface ItemPlacementInput {
    /** Item id; corridor-bumping is skipped for the corridor's own
     *  predecessor (the slack arrow's source item is exempt). */
    childId: string;
    /** Logical left x where the item wants to start. */
    desiredStart: number;
    /** Logical right x of the item's natural extent. */
    desiredEnd: number;
    /** Predicted intrinsic height of the item. Used to set the row's
     *  initial height when this is the first item in a fresh row, or
     *  to grow the row when a taller item lands in an existing row. */
    predictedHeight: number;
    /** Ids of the items still to come in this track. A slack corridor
     *  whose arrow starts at one of them never bumps this item: rows
     *  never move up, so that item would follow it down. */
    pendingIds?: ReadonlySet<string>;
    /** `contentOffsetY` of the row, when this item opens it: how far below
     *  the row's top its bars sit, to meet a titled block that joins the
     *  row later. 0 when omitted. */
    rowOffsetIfNew?: number;
}

/** Result of a `placeItem` query. */
export interface ItemPlacement {
    rowIndex: number;
    y: number;
}

/** Item-commit payload — passed to `commitItem` AFTER sequencing. */
export interface ItemCommitInput {
    rowIndex: number;
    placed: PositionedItem;
    /** Logical right edge of the placed item: its span in time, so the
     *  next chained item butts edge-to-edge in logical space (each bar
     *  keeps its seams inside its own dates). */
    logicalEnd: number;
    /** Reserved spill x for captions that overflow the bar's right
     *  edge. `null` resets the row's spill reservation to `laneLeftX`. */
    spillReservation: number | null;
    /** Total vertical reservation the placed item needs (e.g. bar
     *  height plus a multi-row spilled chip column hanging below the
     *  bar). When omitted, the row only grows to `placed.box.height`,
     *  which is fine for items whose entire content fits inside the
     *  bar. Set this to `predictedHeight` from `placeItem(...)` when
     *  the item has a chip overhang so the row grows even if it
     *  landed in an EXISTING row (where the placement step ignores
     *  `predictedHeight`). */
    rowHeight?: number;
    /** What the item paints and where its bar is (see `ChildFootprint`). */
    footprint?: ChildFootprint;
}

/** Result of a `placeBlock` query (parallel/group as a child). */
export interface BlockPlacement {
    rowIndex: number;
    y: number;
    /** True when the block shares a row that already holds a child. */
    joined: boolean;
}

/** Block-commit payload — passed to `commitBlock` AFTER sequencing. */
export interface BlockCommitInput {
    rowIndex: number;
    placed: PositionedTrackChild;
    /** Total vertical extent the block occupies (the block's reported
     *  `box.height`). The row this block landed on grows to at least
     *  this height. */
    blockHeight: number;
    /** Logical right edge of the block. */
    blockEnd: number;
    /** Distance from the block's top to its first track (header band plus
     *  body pad); 0 when it has no header or children. An item that joins
     *  the block's row lands this far down. */
    contentOffsetY?: number;
    /** Reserved spill x for what the block paints past its right edge
     *  (a header title, a caption its children spill). Omitted or
     *  `null` resets the row's spill reservation to `laneLeftX`. */
    spillReservation?: number | null;
    /** Rightmost x anything inside the block paints, when it can pass
     *  `blockEnd` (see `trackChildPaintedRightX`): a container's box spans
     *  only its dates, so a caption its children spill is not in it. It widens
     *  `usedRightX()` (the lane's extent, and so the canvas); the
     *  caller reserves it on the row through `spillReservation`. */
    paintedRight?: number;
    /** Right x of the block's header text plus clearance; see
     *  `PackedRow.headerClearX`. Omitted when the block draws no header text. */
    headerClearX?: number;
    /** What the block paints and where its bars are (see `ChildFootprint`). */
    footprint?: ChildFootprint;
}

/** Commit payload for a child placed on a lower level of the last row. */
export interface LowerCommitInput {
    rowIndex: number;
    footprint: ChildFootprint;
    /** Bottom of the child's vertical reservation in canvas px. */
    bottom: number;
    /** Rightmost x the child reserves or paints. */
    rightX: number;
}

/** Two bar tops closer than this sit on one level. */
const LEVEL_TOLERANCE_PX = 0.01;

export class RowPacker {
    public readonly rows: PackedRow[];
    private readonly opts: RowPackerOptions;
    /** Rightmost `BlockCommitInput.paintedRight` committed so far. */
    private paintedRightX: number;
    /** Index of the last row a child committed to; -1 before the first. */
    private lastCommittedRow = -1;
    /** Bar top of the last committed child's level; NaN before the first. */
    private levelTop = Number.NaN;
    /** True when the last committed child sits on a lower level of its row. */
    private onLowerLevel = false;

    constructor(opts: RowPackerOptions) {
        this.opts = opts;
        this.paintedRightX = opts.laneLeftX;
        this.rows = [
            {
                y: opts.originY,
                height: opts.minRowHeight,
                rightEdge: opts.laneLeftX,
                spillX: opts.laneLeftX,
                contentOffsetY: 0,
                headerClearX: opts.laneLeftX,
                footprints: [],
                bars: [],
            },
        ];
    }

    /**
     * Join the last row (the last committed child's) when the item's natural
     * extent fits there without colliding with sibling content or a slack
     * corridor; otherwise append a fresh row below it.
     */
    placeItem(input: ItemPlacementInput): ItemPlacement {
        const last = this.rows[this.rows.length - 1];
        const offset = input.rowOffsetIfNew ?? 0;
        if (this.isEmpty(this.rows.length - 1)) last.contentOffsetY = offset;
        const fits =
            !this.onLowerLevel &&
            input.desiredStart >= last.rightEdge &&
            input.desiredStart >= last.spillX &&
            !this.rowIntersectsCorridor(last, input) &&
            !this.rowCrossesOwnCorridor(last, input);
        const row = fits
            ? last
            : this.appendRow(Math.max(this.opts.minRowHeight, input.predictedHeight), offset);
        return { rowIndex: this.rows.length - 1, y: row.y + row.contentOffsetY };
    }

    /**
     * A block (parallel / group) joins the last row when that row already
     * holds a child and the block starts at or past both its `rightEdge` and
     * its caption `spillX`, so a run of consecutive groups reads as one row.
     * Otherwise it claims the bottom row: the empty one if there is one, else
     * a fresh row, so its inner tracks have contiguous rows to expand into.
     *
     * A joined block's first bar must sit level with the row's
     * (`contentOffsetY`); the caller checks that once the block is placed and
     * calls `placeBlockOnFreshRow()` when it does not. `rowOffsetIfNew` is
     * the `contentOffsetY` of a row this block opens (see `placeItem`).
     */
    placeBlock(desiredStart: number, rowOffsetIfNew = 0): BlockPlacement {
        const last = this.rows[this.rows.length - 1];
        if (last.rightEdge <= this.opts.laneLeftX) {
            if (this.isEmpty(this.rows.length - 1)) last.contentOffsetY = rowOffsetIfNew;
            return { rowIndex: this.rows.length - 1, y: last.y, joined: false };
        }
        if (
            !this.onLowerLevel &&
            desiredStart >= last.rightEdge &&
            desiredStart >= last.spillX &&
            desiredStart >= last.headerClearX
        ) {
            return { rowIndex: this.rows.length - 1, y: last.y, joined: true };
        }
        return this.placeBlockOnFreshRow(rowOffsetIfNew);
    }

    /** Append a row for a block that cannot share the last one. */
    placeBlockOnFreshRow(rowOffsetIfNew = 0): BlockPlacement {
        const fresh = this.appendRow(this.opts.minRowHeight, rowOffsetIfNew);
        return { rowIndex: this.rows.length - 1, y: fresh.y, joined: false };
    }

    /**
     * True when an item would join the last row beside the previous child
     * (`placeItem` without appending a row).
     */
    itemFitsLastRow(input: ItemPlacementInput): boolean {
        const last = this.rows[this.rows.length - 1];
        return (
            !this.onLowerLevel &&
            input.desiredStart >= last.rightEdge &&
            input.desiredStart >= last.spillX &&
            !this.rowIntersectsCorridor(last, input) &&
            !this.rowCrossesOwnCorridor(last, input)
        );
    }

    /**
     * True when a block would join the last row beside the previous child,
     * or claim it while it is empty (`placeBlock` without appending a row).
     */
    blockFitsLastRow(desiredStart: number): boolean {
        const last = this.rows[this.rows.length - 1];
        if (last.rightEdge <= this.opts.laneLeftX) return true;
        return (
            !this.onLowerLevel &&
            desiredStart >= last.rightEdge &&
            desiredStart >= last.spillX &&
            desiredStart >= last.headerClearX
        );
    }

    /**
     * Bar tops of the last row's levels a child may drop to, top first: the
     * previous child's own level when it sits on a lower level, then every
     * level below it. Never one above the previous child (rows never move up).
     */
    lowerLevelTops(): number[] {
        if (this.lastCommittedRow !== this.rows.length - 1) return [];
        const last = this.rows[this.rows.length - 1];
        const floor =
            this.levelTop + (this.onLowerLevel ? -LEVEL_TOLERANCE_PX : LEVEL_TOLERANCE_PX);
        const tops: number[] = [];
        for (const top of last.bars.map((b) => b.top).sort((a, b) => a - b)) {
            if (top < floor) continue;
            if (tops.length > 0 && top - tops[tops.length - 1] < LEVEL_TOLERANCE_PX) continue;
            tops.push(top);
        }
        return tops;
    }

    /** Tallest bar already on the last row's level at `top`; 0 when none. */
    levelBarHeight(top: number): number {
        const last = this.rows[this.rows.length - 1];
        let height = 0;
        for (const bar of last.bars) {
            if (Math.abs(bar.top - top) < LEVEL_TOLERANCE_PX) height = Math.max(height, bar.height);
        }
        return height;
    }

    /**
     * True when `rects` overlap nothing painted on the last row and no slack
     * corridor runs through them. A corridor whose arrow starts at one of
     * `exemptIds` (the child's own items, or items still to come) is ignored.
     */
    footprintFits(rects: readonly FootprintRect[], exemptIds: ReadonlySet<string>): boolean {
        const last = this.rows[this.rows.length - 1];
        const overlaps = (a: FootprintRect, b: FootprintRect) =>
            a.x0 < b.x1 - LEVEL_TOLERANCE_PX &&
            b.x0 < a.x1 - LEVEL_TOLERANCE_PX &&
            a.y0 < b.y1 - LEVEL_TOLERANCE_PX &&
            b.y0 < a.y1 - LEVEL_TOLERANCE_PX;
        for (const rect of rects) {
            if (last.footprints.some((placed) => overlaps(rect, placed))) return false;
            const crossed = this.opts.slackCorridors.some(
                (c) =>
                    !exemptIds.has(c.slackPredId) &&
                    c.y >= rect.y0 &&
                    c.y < rect.y1 &&
                    rect.x0 < c.xEnd &&
                    rect.x1 > c.xStart,
            );
            if (crossed) return false;
        }
        return true;
    }

    /**
     * Record a child placed on a lower level of the last row (one
     * `lowerLevelTops` offered and `footprintFits` cleared). The row grows
     * to hold it; the next child starts from its level.
     */
    commitLower(input: LowerCommitInput): void {
        const row = this.rows[input.rowIndex];
        row.height = Math.max(row.height, input.bottom - row.y);
        this.recordFootprint(row, input.footprint);
        this.onLowerLevel = true;
        if (input.rightX > this.paintedRightX) this.paintedRightX = input.rightX;
    }

    /** How far below its top the given row's bars sit (see `PackedRow`). */
    rowContentOffsetY(rowIndex: number): number {
        return this.rows[rowIndex].contentOffsetY;
    }

    /**
     * Record a placed item back into its row. Grows the row's height to
     * fit the item, advances `rightEdge` and sets the caption spill.
     */
    commitItem(input: ItemCommitInput): void {
        const row = this.rows[input.rowIndex];
        row.height = Math.max(
            row.height,
            row.contentOffsetY + Math.max(input.placed.box.height, input.rowHeight ?? 0),
        );
        row.rightEdge = input.logicalEnd;
        row.spillX = input.spillReservation ?? this.opts.laneLeftX;
        this.lastCommittedRow = input.rowIndex;
        if (input.footprint) this.recordFootprint(row, input.footprint);
        this.onLowerLevel = false;
    }

    /**
     * Record a placed block. Grows the row to the block's full height and
     * advances `rightEdge` and the spill reservation past it.
     */
    commitBlock(input: BlockCommitInput): void {
        const row = this.rows[input.rowIndex];
        row.height = Math.max(row.height, input.blockHeight);
        row.contentOffsetY = input.contentOffsetY ?? 0;
        row.rightEdge = input.blockEnd;
        row.spillX = input.spillReservation ?? this.opts.laneLeftX;
        row.headerClearX = Math.max(row.headerClearX, input.headerClearX ?? this.opts.laneLeftX);
        this.lastCommittedRow = input.rowIndex;
        if (input.footprint) this.recordFootprint(row, input.footprint);
        this.onLowerLevel = false;
        if (input.paintedRight !== undefined && input.paintedRight > this.paintedRightX) {
            this.paintedRightX = input.paintedRight;
        }
    }

    /** Total vertical extent reached (last row's bottom - originY). */
    usedHeight(): number {
        const last = this.rows[this.rows.length - 1];
        return last.y + last.height - this.opts.originY;
    }

    /** Rightmost extent reached — bar logical end OR caption spill,
     *  whichever is wider, across every row, and anything a committed
     *  block paints past its own box (`BlockCommitInput.paintedRight`).
     *  Empty rows contribute `laneLeftX`. */
    usedRightX(): number {
        let x = this.paintedRightX;
        for (const r of this.rows) {
            if (r.rightEdge > x) x = r.rightEdge;
            if (r.spillX > x) x = r.spillX;
        }
        return x;
    }

    private rowIntersectsCorridor(r: PackedRow, p: ItemPlacementInput): boolean {
        return this.opts.slackCorridors.some(
            (c) =>
                c.y >= r.y &&
                c.y < r.y + r.height &&
                p.desiredStart < c.xEnd &&
                p.desiredEnd > c.xStart &&
                c.slackPredId !== p.childId &&
                !p.pendingIds?.has(c.slackPredId),
        );
    }

    /**
     * An overrun slack arrow runs left, from its source back to a milestone
     * dated before the source ends. Rows never move up, so the source cannot
     * push the work before it out of that path; it drops to a row where the
     * path is clear instead.
     */
    private rowCrossesOwnCorridor(r: PackedRow, p: ItemPlacementInput): boolean {
        return this.opts.slackCorridors.some(
            (c) =>
                c.slackPredId === p.childId &&
                c.xStart < p.desiredStart &&
                r.rightEdge > Math.max(c.xStart, this.opts.laneLeftX),
        );
    }

    private recordFootprint(row: PackedRow, footprint: ChildFootprint): void {
        row.footprints.push(...footprint.footprints);
        row.bars.push(...footprint.bars);
        this.levelTop = footprint.levelTop;
    }

    /** True while no child has committed to the row. */
    private isEmpty(rowIndex: number): boolean {
        return rowIndex > this.lastCommittedRow;
    }

    private appendRow(height: number, contentOffsetY = 0): PackedRow {
        const last = this.rows[this.rows.length - 1];
        const r: PackedRow = {
            y: last.y + last.height,
            height,
            rightEdge: this.opts.laneLeftX,
            spillX: this.opts.laneLeftX,
            contentOffsetY,
            headerClearX: this.opts.laneLeftX,
            footprints: [],
            bars: [],
        };
        this.rows.push(r);
        return r;
    }
}

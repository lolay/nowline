// Row equalization — every item bar in a visual row is as tall as the
// tallest one (specs/rendering.md § Item Bars, "Row bar heights"). A visual row is one
// row of a track plus, when a group or parallel opened that row, the bars
// of that block's first row, through any nested first child: an item that
// joins a block's row sits level with the block's first bar
// (`firstBarOffsetY`), so the two read as one row.
//
// Bars grow downward only. A bar's floor raises its `barExtra`, the one
// input that sizes the box, the overflow tail and the row pitch; every
// caption baseline, the dot, the icon and in-bar chips are measured from
// the bar's top and stay put, and the progress strip rides the new bottom.
// A track learns its rows' heights only once it is placed, so a track
// whose rows came out uneven is placed again with each row's floor
// (`sequenceRowTrack`).

import type { MapWrite } from '../journaled-map.js';
import type { LayoutContext } from '../layout-context.js';
import type { PositionedItem, PositionedTrackChild } from '../types.js';
import type { ItemMeasure } from './item-measure.js';

/** Every item bar under `child`, `child` included. */
export function itemBarsUnder(child: PositionedTrackChild): PositionedItem[] {
    if (child.kind === 'item') return [child];
    return child.children.flatMap(itemBarsUnder);
}

/**
 * The bars of a placed child's first row: the item itself, or a block's
 * topmost bars. A block's first row is the one its first track opens, and
 * every bar on it shares that top.
 */
export function firstRowBars(child: PositionedTrackChild): PositionedItem[] {
    const bars = itemBarsUnder(child);
    if (bars.length === 0) return [];
    const top = Math.min(...bars.map((b) => b.box.y));
    // A bar beside a nested block is placed at `row.y + contentOffsetY`,
    // which can miss the block's own bar top by a rounding error.
    return bars.filter((b) => b.box.y - top < SAME_ROW_TOLERANCE_PX);
}

/** Two bar tops closer than this share a row; rows are at least 64 px apart. */
const SAME_ROW_TOLERANCE_PX = 0.01;

/**
 * How far below a block's top its first bar sits: header bands and body
 * pads of the block and of any nested first child. 0 for an item, and for a
 * block with no items.
 */
export function firstBarOffsetY(child: PositionedTrackChild): number {
    const bars = itemBarsUnder(child);
    if (child.kind === 'item' || bars.length === 0) return 0;
    return Math.min(...bars.map((b) => b.box.y)) - child.box.y;
}

/**
 * The bar height each row of a placed track should reach: the tallest
 * first-row bar among the children on that row. `rowOf[i]` is the row
 * `children[i]` landed on.
 */
export function rowBarTargets<K>(
    children: readonly PositionedTrackChild[],
    rowOf: readonly K[],
): Map<K, number> {
    const targets = new Map<K, number>();
    children.forEach((child, i) => {
        for (const bar of firstRowBars(child)) {
            const row = rowOf[i];
            targets.set(row, Math.max(targets.get(row) ?? 0, bar.box.height));
        }
    });
    return targets;
}

/** True when some first-row bar on a row is shorter than the row's target. */
export function hasUnevenRow<K>(
    children: readonly PositionedTrackChild[],
    rowOf: readonly K[],
    targets: ReadonlyMap<K, number>,
): boolean {
    return children.some((child, i) => {
        const target = targets.get(rowOf[i]) ?? 0;
        return firstRowBars(child).some((bar) => bar.box.height < target);
    });
}

/**
 * The measure with its bar grown to at least `floor` px tall. `barExtra`
 * is what sizes the box, the overflow tail and the row pitch; nothing else
 * in the measure depends on the bar's height.
 */
export function withBarFloor(measure: ItemMeasure, floor: number, bandwidth: number): ItemMeasure {
    const barExtra = Math.max(measure.barExtra, floor - bandwidth);
    return barExtra === measure.barExtra ? measure : { ...measure, barExtra };
}

/**
 * What placing a track writes into the context. A track placed a second
 * time starts from this state, so an `after:` that named a sibling not yet
 * placed reads the same edge on both passes. The maps are held as marks
 * (`JournaledMap`), so a snapshot costs nothing to take and restoring it
 * costs what was placed since; it stays good until an earlier snapshot is
 * restored.
 */
export interface SequencingSnapshot {
    entityLeftEdges: number;
    entityRightEdges: number;
    itemFlowKey: number;
    placedItems: number;
    nextParallelId: number;
    nextGroupId: number;
    currentFlowKey: string;
}

export function snapshotSequencing(ctx: LayoutContext): SequencingSnapshot {
    return {
        entityLeftEdges: ctx.entityLeftEdges.mark(),
        entityRightEdges: ctx.entityRightEdges.mark(),
        itemFlowKey: ctx.itemFlowKey.mark(),
        placedItems: ctx.placedItems.mark(),
        nextParallelId: ctx.nextParallelId,
        nextGroupId: ctx.nextGroupId,
        currentFlowKey: ctx.currentFlowKey,
    };
}

/** Map writes taken back by `rewindSequencing`. */
export interface SequencingWrites {
    entityLeftEdges: MapWrite<string, number>[];
    entityRightEdges: MapWrite<string, number>[];
    itemFlowKey: MapWrite<string, string>[];
    placedItems: MapWrite<string, PositionedItem>[];
}

/** Put the context back as `snapshot` found it. */
export function restoreSequencing(
    ctx: LayoutContext,
    snapshot: SequencingSnapshot,
    taken?: SequencingWrites,
): void {
    ctx.entityLeftEdges.rewind(snapshot.entityLeftEdges, taken?.entityLeftEdges);
    ctx.entityRightEdges.rewind(snapshot.entityRightEdges, taken?.entityRightEdges);
    ctx.itemFlowKey.rewind(snapshot.itemFlowKey, taken?.itemFlowKey);
    ctx.placedItems.rewind(snapshot.placedItems, taken?.placedItems);
    ctx.nextParallelId = snapshot.nextParallelId;
    ctx.nextGroupId = snapshot.nextGroupId;
    ctx.currentFlowKey = snapshot.currentFlowKey;
}

/**
 * Run `place` as if the work named `ids` were not placed yet: an `after:` or
 * `before:` naming one reads its scheduled span, as a forward reference does.
 */
export function withUnplaced<T>(ctx: LayoutContext, ids: ReadonlySet<string>, place: () => T): T {
    if (ids.size === 0) return place();
    return ctx.entityLeftEdges.withHidden(ids, () => ctx.entityRightEdges.withHidden(ids, place));
}

/**
 * `restoreSequencing`, keeping what it takes back, for a placement that is
 * tried over an earlier one and may be given up (`packTracks`).
 */
export function rewindSequencing(
    ctx: LayoutContext,
    snapshot: SequencingSnapshot,
): SequencingWrites {
    const taken: SequencingWrites = {
        entityLeftEdges: [],
        entityRightEdges: [],
        itemFlowKey: [],
        placedItems: [],
    };
    restoreSequencing(ctx, snapshot, taken);
    return taken;
}

/**
 * Make the writes `rewindSequencing` took back again, once the context is
 * back at the snapshot it rewound to. The counters are not part of them.
 */
export function replaySequencing(ctx: LayoutContext, taken: SequencingWrites): void {
    ctx.entityLeftEdges.replay(taken.entityLeftEdges);
    ctx.entityRightEdges.replay(taken.entityRightEdges);
    ctx.itemFlowKey.replay(taken.itemFlowKey);
    ctx.placedItems.replay(taken.placedItems);
}

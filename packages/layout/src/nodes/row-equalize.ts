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
export function rowBarTargets(
    children: readonly PositionedTrackChild[],
    rowOf: readonly number[],
): Map<number, number> {
    const targets = new Map<number, number>();
    children.forEach((child, i) => {
        for (const bar of firstRowBars(child)) {
            const row = rowOf[i];
            targets.set(row, Math.max(targets.get(row) ?? 0, bar.box.height));
        }
    });
    return targets;
}

/** True when some first-row bar on a row is shorter than the row's target. */
export function hasUnevenRow(
    children: readonly PositionedTrackChild[],
    rowOf: readonly number[],
    targets: ReadonlyMap<number, number>,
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
 * placed reads the same edge on both passes.
 */
export interface SequencingSnapshot {
    entityLeftEdges: Map<string, number>;
    entityRightEdges: Map<string, number>;
    itemFlowKey: Map<string, string>;
    placedItems: Map<string, PositionedItem>;
    nextParallelId: number;
    nextGroupId: number;
    currentFlowKey: string;
}

export function snapshotSequencing(ctx: LayoutContext): SequencingSnapshot {
    return {
        entityLeftEdges: new Map(ctx.entityLeftEdges),
        entityRightEdges: new Map(ctx.entityRightEdges),
        itemFlowKey: new Map(ctx.itemFlowKey),
        placedItems: new Map(ctx.placedItems),
        nextParallelId: ctx.nextParallelId,
        nextGroupId: ctx.nextGroupId,
        currentFlowKey: ctx.currentFlowKey,
    };
}

/** Put the context back as `snapshot` found it, keeping each map's identity. */
export function restoreSequencing(ctx: LayoutContext, snapshot: SequencingSnapshot): void {
    refill(ctx.entityLeftEdges, snapshot.entityLeftEdges);
    refill(ctx.entityRightEdges, snapshot.entityRightEdges);
    refill(ctx.itemFlowKey, snapshot.itemFlowKey);
    refill(ctx.placedItems, snapshot.placedItems);
    ctx.nextParallelId = snapshot.nextParallelId;
    ctx.nextGroupId = snapshot.nextGroupId;
    ctx.currentFlowKey = snapshot.currentFlowKey;
}

function refill<K, V>(target: Map<K, V>, source: ReadonlyMap<K, V>): void {
    target.clear();
    for (const [k, v] of source) target.set(k, v);
}

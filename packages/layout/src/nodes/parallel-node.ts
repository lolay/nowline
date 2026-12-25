// ParallelNode — Renderable for a `parallel { ... }` block. Stacks
// children top-to-bottom inside its body (each child owns a fresh
// sub-track) under a header band, the way a group is drawn
// (specs/true-width-layout.md §3.3; `container-header-geometry.ts`). Each
// child is sequenced via the injected `helpers.sequenceOne` callback
// (`sequence-one.ts`), which dispatches to `sequenceItem`, `GroupNode` or a
// nested `ParallelNode`.

import type { GroupBlock, ItemDeclaration, ParallelBlock } from '@nowline/core';
import { withDefaultProps } from '@nowline/core/internal';
import {
    containerChrome,
    containerHeaderFootnotes,
    containerOverrun,
} from '../container-header-geometry.js';
import { propValue } from '../dsl-utils.js';
import { resolveEntityIcon } from '../entity-icon.js';
import {
    computeContainerInlineDatePins,
    inlineDateTerms,
    pickInlineDate,
} from '../inline-date-pin-geometry.js';
import {
    footnoteNumbersOn,
    type LayoutContext,
    type LayoutHelpers,
    newCursor,
    type TrackCursor,
} from '../layout-context.js';
import { resolveOwnerDisplay } from '../owner-display.js';
import { earliestBeforeCap, resolvePinnedOrSequentialStart } from '../start-rules.js';
import { entityHide, resolveStyle } from '../style-resolution.js';
import type { BoundingBox, PositionedParallel, PositionedTrackChild } from '../types.js';
import { waveFloorX } from '../wave-layout.js';
import {
    firstBarOffsetY,
    firstRowBars,
    replaySequencing,
    restoreSequencing,
    rewindSequencing,
    type SequencingSnapshot,
    snapshotSequencing,
    withUnplaced,
} from './row-equalize.js';
import { headerClearX, reservedRightX } from './row-track.js';

export class ParallelNode {
    constructor(
        public readonly node: ParallelBlock,
        private readonly helpers: LayoutHelpers,
    ) {}

    get id(): string {
        return this.node.name ?? '';
    }

    /**
     * Sequence children into stacked sub-tracks, advance the parent
     * `cursor` to the parallel's end in time (the latest track end), and
     * return a `PositionedParallel`. `firstRowBarFloor` is the least height
     * of every bar on the first track's first row, so they match the row
     * the parallel sits on (`row-equalize.ts`).
     */
    place(cursor: TrackCursor, ctx: LayoutContext, firstRowBarFloor = 0): PositionedParallel {
        const { node } = this;
        const { helpers } = this;
        const style = resolveStyle('parallel', node.properties, ctx.styleCtx);
        // The block starts after every `after:` term, then its own wave and
        // its lead wave floor the shared start (specs/waves.md §5.1); each
        // track is floored again by its own wave where it is placed. A lane
        // or group child's cursor already sits there (`resolveChildStart`),
        // so this is the identity for it; a parallel's parallel track starts
        // at the outer block's start, so this is where its `after:` applies,
        // as for a group track (specs/scheduler-unification.md §8 decision 5).
        const startX = waveFloorX(
            node,
            resolvePinnedOrSequentialStart(node.properties, cursor.x, ctx),
            ctx,
        );
        const afterDate = pickInlineDate(inlineDateTerms(node.properties, 'after', ctx));
        const beforeRaw = inlineDateTerms(node.properties, 'before', ctx);
        const beforeDate = pickInlineDate(beforeRaw);
        const title = node.title ?? node.name;
        const footnotes = footnoteNumbersOn(node.name, ctx);
        // `hide:owner` leaves the owner out of the header, as if unset.
        const owner = entityHide(node.properties, style).has('owner')
            ? undefined
            : resolveOwnerDisplay(
                  // A block without its own `owner:` takes `default parallel owner:`.
                  propValue(
                      withDefaultProps('parallel', node.properties, ctx.styleCtx.defaults),
                      'owner',
                  ),
                  ctx,
              );
        // The parallel's own `icon:` leads its title in the header.
        const icon = resolveEntityIcon(style.icon, ctx.symbols);
        const chrome = containerChrome({
            drawn: true,
            hasTitle: Boolean(title || owner),
            hasIcon: icon !== undefined,
            hasPins: Boolean(afterDate || beforeDate),
            hasFootnotes: footnotes.length > 0,
            hasBracket: style.bracket !== 'none',
        });
        const firstTrackY = cursor.y + chrome.header + chrome.pad;

        // Each child of a parallel block lives on its own sub-track,
        // so each child starts a fresh flow segment under the parent's
        // path. Two predecessors that sit on different parallel
        // sub-tracks therefore stay in different flows for milestone
        // slack-arrow dedupe.
        const previousFlowKey = ctx.currentFlowKey;
        ctx.nextParallelId += 1;
        const parId = node.name ?? `parallel-${ctx.nextParallelId}`;
        const tracks = node.content
            .filter((child) => child.$type !== 'DescriptionDirective')
            .map((child, childIndex) => ({
                child: child as ItemDeclaration | GroupBlock | ParallelBlock,
                flowKey: `${previousFlowKey}/par:${parId}#${childIndex}`,
            }));
        const rows = packTracks(tracks, {
            startX,
            firstTrackY,
            firstRowBarFloor,
            ctx,
            sequenceOne: helpers.sequenceOne,
        });
        ctx.currentFlowKey = previousFlowKey;

        // Children keep DSL order; a row may hold several tracks.
        const placed = rows.flatMap((row) => row.tracks).sort((a, b) => a.order - b.order);
        const children: PositionedTrackChild[] = placed.map((t) => t.positioned);
        // The tracks' span in time: the bracket and body open on the
        // earliest track start and close on the latest track end, the join
        // (bars span exactly their dates, specs/true-width-layout.md §3.1).
        let minTimeLeft = Math.min(...placed.map((t) => t.cursor.startX));
        let maxTimeRight = Math.max(...placed.map((t) => t.cursor.x));
        const accumulatedHeight =
            rows.length === 0 ? 0 : rows[rows.length - 1].bottom - firstTrackY;
        if (children.length === 0) {
            // Under `show` an empty box still opens on a working day.
            minTimeLeft = ctx.scale.showsNonWorking ? ctx.scale.startX(startX) : startX;
            maxTimeRight = minTimeLeft;
        }

        // Each track's height carries the inter-row gap below it; the body
        // ends `pad` below the last track's painted bottom, and the cursor
        // adds the gap back after the body.
        const step = ctx.bandScale.step();
        const interRowGap = step - ctx.bandScale.bandwidth();
        const contentHeight = Math.max(step, accumulatedHeight) - interRowGap;
        const box: BoundingBox = {
            x: minTimeLeft,
            y: cursor.y,
            width: maxTimeRight - minTimeLeft,
            height: chrome.header + chrome.pad + contentHeight + chrome.pad,
        };

        // No tail gutter: the parallel joins on its latest track end in
        // time, as engine C does (specs/scheduler-unification.md §8
        // decisions 6, 8).
        cursor.startX = box.x;
        cursor.x = maxTimeRight;
        cursor.height = Math.max(cursor.height, box.height + interRowGap);

        const id = node.name;
        // `after:` the parallel is a time path: its latest track end.
        if (id) {
            ctx.entityLeftEdges.set(id, box.x);
            ctx.entityRightEdges.set(id, maxTimeRight);
        }

        const inlineDatePins = computeContainerInlineDatePins({
            box,
            afterDate,
            beforeDate,
            title,
            owner: owner?.text,
            ownerStyle: owner?.style,
            titleFont: style.font,
            hasIcon: icon !== undefined,
            footnoteNumbers: footnotes,
        });
        const headerFootnotes = containerHeaderFootnotes({
            box,
            title,
            owner: owner?.text,
            ownerStyle: owner?.style,
            titleFont: style.font,
            hasIcon: icon !== undefined,
            hasAfterGlyph: Boolean(afterDate),
            hasBeforeGlyph: Boolean(beforeDate),
            numbers: footnotes,
        });

        // `before:` is a time path: the parallel overruns when its latest
        // track end passes the earliest cap.
        const overrun = containerOverrun({
            box,
            headerHeight: chrome.header,
            endX: maxTimeRight,
            hasChildren: children.length > 0,
            cap: earliestBeforeCap(beforeRaw, ctx),
            title,
            owner: owner?.text,
            ownerStyle: owner?.style,
            titleFont: style.font,
            hasIcon: icon !== undefined,
            hasAfterGlyph: Boolean(afterDate),
            hasBeforeGlyph: Boolean(beforeDate),
            footnoteNumbers: footnotes,
        });
        return {
            kind: 'parallel',
            id,
            title,
            box,
            headerHeight: chrome.header,
            children,
            style,
            inlineDatePins: inlineDatePins.length > 0 ? inlineDatePins : undefined,
            ...(headerFootnotes ? { headerFootnotes } : {}),
            ...(owner
                ? {
                      owner: owner.text,
                      ownerKind: owner.kind,
                      ...(owner.style ? { ownerStyle: owner.style } : {}),
                      ...(owner.icon ? { ownerIcon: owner.icon } : {}),
                  }
                : {}),
            ...(icon ? { icon } : {}),
            ...(overrun ? { overrun } : {}),
        };
    }
}

let appendInPlace = true;

/**
 * Test hook: `false` places every row again for each track that joins one,
 * the result `appendToRow` must match. On by default.
 */
export function setRowAppendInPlace(enabled: boolean): void {
    appendInPlace = enabled;
}

/** One child of a parallel, in DSL order, with the flow key its track runs under. */
interface TrackInput {
    child: ItemDeclaration | GroupBlock | ParallelBlock;
    flowKey: string;
}

/** A track as placed: where, and its first bar's offset below its top. */
interface PlacedTrack {
    order: number;
    input: TrackInput;
    positioned: PositionedTrackChild;
    cursor: TrackCursor;
    /** Where the track's top sits: lowered on a shared row to level its bars. */
    top: number;
    offset: number;
}

/** A track to put on a row: its place in DSL order and its first bar's offset. */
type RowMember = Pick<PlacedTrack, 'order' | 'input' | 'offset'>;

/** A row of tracks, and what tells whether another can join it. */
interface TrackRow {
    y: number;
    tracks: PlacedTrack[];
    /** `rowClearX` of the tracks. */
    clearX: number;
    /** Where the row below starts: under the deepest track, inter-row gap included. */
    bottom: number;
    /** Set when placing the row again would leave these tracks as they are (`appendToRow`). */
    settled?: SettledRow;
}

interface SettledRow {
    /** The largest first-bar offset, which the tracks' tops are set from. */
    offset: number;
    /** The row's placement passes. */
    passes: readonly BarPass[];
    /** The first track with bars, which the others sit level with. */
    level: PlacedTrack | undefined;
}

/** One placement pass of a row: its bar floor and the tallest bar it made. */
interface BarPass {
    floor: number;
    tallest: number;
}

/** The ids a track declares, and those its properties name. */
interface TrackIds {
    own: string[];
    refs: string[];
}

/** Which row declares each id placed so far, and every id a placed track names. */
interface PlacedIds {
    rowOf: Map<string, number>;
    named: Set<string>;
    /** True when a declared id reads like the handle of an unnamed block. */
    hasHandleId: boolean;
}

/** The flow-key handle an unnamed block gets (`ParallelNode`, `GroupNode`). */
const BLOCK_HANDLE = /^(group|parallel)-\d+$/;

interface PackTracksOptions {
    startX: number;
    firstTrackY: number;
    firstRowBarFloor: number;
    ctx: LayoutContext;
    sequenceOne: LayoutHelpers['sequenceOne'];
}

/**
 * Most placements of one row: the first and the equalized one, plus two
 * more in case a grown floor changes how a nested track packs, as in
 * `sequenceRowTrack`.
 */
const MAX_ROW_PLACEMENTS = 4;

/** Two first-bar tops closer than this put the bars level on one row. */
const BAR_LEVEL_TOLERANCE_PX = 0.01;

/**
 * Lay a parallel's tracks out in rows, in DSL order. A track that starts at
 * or past everything on a row, its header text and spill included, joins
 * the topmost such row instead of opening its own, so a track that only
 * starts once an earlier one has ended reads beside it. Joining a row above
 * the last places the rows below it again, under it. On a
 * shared row the bars are level and as tall as the row's tallest: a track
 * whose first bar sits higher (a bare item beside a titled group) moves
 * down to meet the lowest, so the row opens a header band where it needs
 * one. A join that would leave the bars off level (a slack arrow that drops
 * a group's first item to an inner row at the new height) is undone, and
 * the track opens its own row.
 *
 * Placing every row again per join grows with the square of the tracks, so
 * a track is added to a row in place where that gives the same result
 * (`appendToRow`), and the rows are placed again only where it may not.
 */
function packTracks(inputs: readonly TrackInput[], opts: PackTracksOptions): TrackRow[] {
    const { ctx } = opts;
    const start = snapshotSequencing(ctx);
    let rows: TrackRow[] = [];
    const placed: PlacedIds = { rowOf: new Map(), named: new Set(), hasHandleId: false };
    inputs.forEach((input, order) => {
        const before = snapshotSequencing(ctx);
        const last = rows[rows.length - 1];
        const ids = trackIds(input.child);
        if (last) {
            ctx.currentFlowKey = input.flowKey;
            const trial = opts.sequenceOne(input.child, newCursor(opts.startX, last.y), ctx, 0);
            restoreSequencing(ctx, before);
            const member = { order, input, offset: firstBarOffsetY(trial) };
            for (let r = 0; r < rows.length; r++) {
                if (trial.box.x < rows[r].clearX) continue;
                const appended = appendToRow(rows, r, member, ids, placed, opts);
                if (appended === 'joined') {
                    recordIds(placed, ids, r);
                    return;
                }
                if (appended === 'refused') continue;
                // Place every row again, the track on row `r`.
                const rowWrites = rewindSequencing(ctx, start);
                const plan = rows.map((row, i) => (i === r ? [...row.tracks, member] : row.tracks));
                const laid = layoutRows(plan, start, opts);
                const joined = laid[r].tracks;
                const added = joined[joined.length - 1];
                if (
                    laid.every((row) => barsLevel(row.tracks)) &&
                    added.positioned.box.x >= rowClearX(joined.slice(0, -1))
                ) {
                    rows = laid;
                    recordIds(placed, ids, r);
                    return;
                }
                // The rows stand as first placed.
                restoreSequencing(ctx, start);
                replaySequencing(ctx, rowWrites);
                restoreSequencing(ctx, before);
            }
        }
        const y = last ? last.bottom : opts.firstTrackY;
        const floor = last ? 0 : opts.firstRowBarFloor;
        recordIds(placed, ids, rows.length);
        rows.push(placeRow(y, before, floor, [{ order, input, offset: 0 }], opts));
    });
    return rows;
}

/**
 * Add `member` to row `r` without placing what is on the rows again. It can
 * when the row's own tracks would stay where they are with it beside them,
 * and, for a row above the last, when the rows below would too: the track
 * makes the row no deeper and declares no id they may have read. `unknown`
 * when it can't tell, `refused` when the join would not hold; either way the
 * context is left as found.
 *
 * Unnamed blocks are numbered in another order than placing every row again
 * would give. The numbers only tell flows apart (`itemFlowKey`), and each
 * track's flow has its own prefix, so no flow merges or splits, unless an id
 * in the track reads like one of those handles.
 */
function appendToRow(
    rows: readonly TrackRow[],
    r: number,
    member: RowMember,
    ids: TrackIds,
    placed: PlacedIds,
    opts: PackTracksOptions,
): 'joined' | 'refused' | 'unknown' {
    const { ctx } = opts;
    const row = rows[r];
    const { settled } = row;
    if (!appendInPlace || !settled || member.offset > settled.offset) return 'unknown';
    const isLast = r === rows.length - 1;
    const isBelow = (id: string) => (placed.rowOf.get(id) ?? -1) > r;
    if (
        !isLast &&
        (placed.hasHandleId ||
            ids.own.some((id) => placed.named.has(id) || isBelow(id) || BLOCK_HANDLE.test(id)))
    ) {
        return 'unknown';
    }

    const here = snapshotSequencing(ctx);
    const top = row.y + settled.offset - member.offset;
    // A row placed again is placed before the rows below it, so the track
    // reads what they hold as still ahead.
    const added = withUnplaced(ctx, new Set(ids.refs.filter(isBelow)), () => {
        let track: PlacedTrack | undefined;
        for (const { floor, tallest } of settled.passes) {
            restoreSequencing(ctx, here);
            track = placeTrack(member, top, floor, opts);
            const bars = firstRowBars(track.positioned);
            if (bars.some((b) => b.box.height > tallest)) return undefined;
        }
        return track;
    });
    const tallest = settled.passes[settled.passes.length - 1].tallest;
    const bottom = added ? trackBottomY(added, ctx) : 0;
    if (
        !added ||
        firstRowBars(added.positioned).some((b) => b.box.height < tallest) ||
        (!isLast && bottom > row.bottom)
    ) {
        restoreSequencing(ctx, here);
        return 'unknown';
    }
    if (
        !barsLevel(settled.level ? [settled.level, added] : [added]) ||
        added.positioned.box.x < row.clearX
    ) {
        restoreSequencing(ctx, here);
        return 'refused';
    }
    row.tracks.push(added);
    row.clearX = Math.max(row.clearX, rowClearX([added]));
    row.bottom = Math.max(row.bottom, bottom);
    if (added.offset !== member.offset) row.settled = undefined;
    else if (!settled.level && firstRowBars(added.positioned).length > 0) settled.level = added;
    return 'joined';
}

/**
 * Place every row of `plan` from the context state `start`, top to bottom,
 * each row under the one above it.
 */
function layoutRows(
    plan: readonly (readonly RowMember[])[],
    start: SequencingSnapshot,
    opts: PackTracksOptions,
): TrackRow[] {
    restoreSequencing(opts.ctx, start);
    const rows: TrackRow[] = [];
    let y = opts.firstTrackY;
    plan.forEach((members, i) => {
        const floor = i === 0 ? opts.firstRowBarFloor : 0;
        const row = placeRow(y, snapshotSequencing(opts.ctx), floor, members, opts);
        rows.push(row);
        y = row.bottom;
    });
    return rows;
}

/** Place one track with its top at `top` and its first-row bars at least `barFloor` tall. */
function placeTrack(
    member: RowMember,
    top: number,
    barFloor: number,
    opts: PackTracksOptions,
): PlacedTrack {
    const { ctx } = opts;
    ctx.currentFlowKey = member.input.flowKey;
    const cursor = newCursor(opts.startX, top);
    const positioned = opts.sequenceOne(member.input.child, cursor, ctx, barFloor);
    return { ...member, positioned, cursor, top, offset: firstBarOffsetY(positioned) };
}

/**
 * Place `members` on one row at `y`, from the context state `before`: each
 * track lowered so its first bar meets the lowest, and every first-row bar
 * grown to the row's tallest (`row-equalize.ts`).
 */
function placeRow(
    y: number,
    before: SequencingSnapshot,
    floor: number,
    members: readonly RowMember[],
    opts: PackTracksOptions,
): TrackRow {
    const { ctx } = opts;
    const rowOffset = Math.max(...members.map((m) => m.offset));
    let barFloor = floor;
    let tracks: PlacedTrack[] = [];
    const passes: BarPass[] = [];
    let isEven = false;
    for (let pass = 0; pass < MAX_ROW_PLACEMENTS; pass++) {
        restoreSequencing(ctx, before);
        tracks = members.map((m) => placeTrack(m, y + rowOffset - m.offset, barFloor, opts));
        const bars = tracks.flatMap((t) => firstRowBars(t.positioned));
        const tallest = Math.max(barFloor, ...bars.map((b) => b.box.height));
        passes.push({ floor: barFloor, tallest });
        isEven = bars.every((b) => b.box.height >= tallest);
        if (tracks.length === 1 || isEven) break;
        barFloor = tallest;
    }

    const offset = Math.max(...tracks.map((t) => t.offset));
    const isSettled = isEven && tracks.every((t) => y + offset - t.offset === t.top);
    return {
        y,
        tracks,
        clearX: rowClearX(tracks),
        bottom: Math.max(y + ctx.bandScale.step(), ...tracks.map((t) => trackBottomY(t, ctx))),
        ...(isSettled
            ? {
                  settled: {
                      offset,
                      passes,
                      level: tracks.find((t) => firstRowBars(t.positioned).length > 0),
                  },
              }
            : {}),
    };
}

/** Where the row below a track may start: under it, inter-row gap included. */
function trackBottomY(track: PlacedTrack, ctx: LayoutContext): number {
    return track.top + Math.max(ctx.bandScale.step(), track.cursor.height);
}

function recordIds(placed: PlacedIds, ids: TrackIds, row: number): void {
    for (const id of ids.own) {
        placed.rowOf.set(id, Math.max(row, placed.rowOf.get(id) ?? row));
        if (BLOCK_HANDLE.test(id)) placed.hasHandleId = true;
    }
    for (const ref of ids.refs) placed.named.add(ref);
}

/** Every name a track declares and every property value in it, which covers its refs. */
function trackIds(node: unknown, ids: TrackIds = { own: [], refs: [] }): TrackIds {
    if (Array.isArray(node)) {
        for (const child of node) trackIds(child, ids);
    } else if (typeof node === 'object' && node !== null && '$type' in node) {
        for (const [key, value] of Object.entries(node)) {
            // `$container` points back up the tree.
            if (key.startsWith('$')) continue;
            if (key === 'name' && typeof value === 'string') ids.own.push(value);
            else if (key === 'value' && typeof value === 'string') ids.refs.push(value);
            else if (key === 'values' && Array.isArray(value)) ids.refs.push(...value);
            else trackIds(value, ids);
        }
    }
    return ids;
}

/** True when every track on the row has its first bars at one height. */
function barsLevel(tracks: readonly PlacedTrack[]): boolean {
    const tops = tracks
        .filter((t) => firstRowBars(t.positioned).length > 0)
        .map((t) => t.positioned.box.y + t.offset);
    return tops.every((top) => Math.abs(top - tops[0]) <= BAR_LEVEL_TOLERANCE_PX);
}

/** Where the next track on a row may start: past everything the row's tracks reserve. */
function rowClearX(tracks: readonly PlacedTrack[]): number {
    return Math.max(
        ...tracks.map((t) =>
            Math.max(reservedRightX(t.positioned), headerClearX(t.positioned) ?? -Infinity),
        ),
    );
}

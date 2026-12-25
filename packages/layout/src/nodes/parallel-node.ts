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
    type SequencingWrites,
    snapshotSequencing,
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
            rows.length === 0 ? 0 : rowBottomY(rows[rows.length - 1], ctx) - firstTrackY;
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

/** A row of tracks, and where the next track on it may start (`rowClearX`). */
interface TrackRow {
    y: number;
    tracks: PlacedTrack[];
    clearX: number;
}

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
 */
function packTracks(inputs: readonly TrackInput[], opts: PackTracksOptions): TrackRow[] {
    const { ctx } = opts;
    const start = snapshotSequencing(ctx);
    let rows: TrackRow[] = [];
    inputs.forEach((input, order) => {
        const before = snapshotSequencing(ctx);
        const last = rows[rows.length - 1];
        if (last) {
            ctx.currentFlowKey = input.flowKey;
            const trial = opts.sequenceOne(input.child, newCursor(opts.startX, last.y), ctx, 0);
            restoreSequencing(ctx, before);
            const member = { order, input, offset: firstBarOffsetY(trial) };
            // The rows' own writes, taken back once a join is tried.
            let rowWrites: SequencingWrites | undefined;
            for (let r = 0; r < rows.length; r++) {
                if (trial.box.x < rows[r].clearX) continue;
                rowWrites ??= rewindSequencing(ctx, start);
                const plan = rows.map((row, i) => (i === r ? [...row.tracks, member] : row.tracks));
                const laid = layoutRows(plan, start, opts);
                const joined = laid[r].tracks;
                const added = joined[joined.length - 1];
                if (
                    laid.every((row) => barsLevel(row.tracks)) &&
                    added.positioned.box.x >= rowClearX(joined.slice(0, -1))
                ) {
                    rows = laid;
                    return;
                }
            }
            // The rows stand as first placed.
            if (rowWrites) {
                restoreSequencing(ctx, start);
                replaySequencing(ctx, rowWrites);
            }
            restoreSequencing(ctx, before);
        }
        const y = last ? rowBottomY(last, ctx) : opts.firstTrackY;
        const floor = last ? 0 : opts.firstRowBarFloor;
        rows.push(trackRow(y, placeRow(y, before, floor, [{ order, input, offset: 0 }], opts)));
    });
    return rows;
}

/**
 * Place every row of `plan` from the context state `start`, top to bottom,
 * each row under the one above it.
 */
function layoutRows(
    plan: readonly (readonly Pick<PlacedTrack, 'order' | 'input' | 'offset'>[])[],
    start: SequencingSnapshot,
    opts: PackTracksOptions,
): TrackRow[] {
    restoreSequencing(opts.ctx, start);
    const rows: TrackRow[] = [];
    let y = opts.firstTrackY;
    plan.forEach((members, i) => {
        const floor = i === 0 ? opts.firstRowBarFloor : 0;
        const before = snapshotSequencing(opts.ctx);
        const row = trackRow(y, placeRow(y, before, floor, members, opts));
        rows.push(row);
        y = rowBottomY(row, opts.ctx);
    });
    return rows;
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
    members: readonly Pick<PlacedTrack, 'order' | 'input' | 'offset'>[],
    opts: PackTracksOptions,
): PlacedTrack[] {
    const { ctx } = opts;
    const rowOffset = Math.max(...members.map((m) => m.offset));
    let barFloor = floor;
    let placed: PlacedTrack[] = [];
    for (let pass = 0; pass < MAX_ROW_PLACEMENTS; pass++) {
        restoreSequencing(ctx, before);
        placed = members.map((m) => {
            ctx.currentFlowKey = m.input.flowKey;
            const top = y + rowOffset - m.offset;
            const cursor = newCursor(opts.startX, top);
            const positioned = opts.sequenceOne(m.input.child, cursor, ctx, barFloor);
            return { ...m, positioned, cursor, top, offset: firstBarOffsetY(positioned) };
        });
        if (placed.length === 1) break;
        const bars = placed.flatMap((t) => firstRowBars(t.positioned));
        const tallest = Math.max(barFloor, ...bars.map((b) => b.box.height));
        if (bars.every((b) => b.box.height >= tallest)) break;
        barFloor = tallest;
    }
    return placed;
}

function trackRow(y: number, tracks: PlacedTrack[]): TrackRow {
    return { y, tracks, clearX: rowClearX(tracks) };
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

/** Where the row below `row` starts: under its deepest track, inter-row gap included. */
function rowBottomY(row: TrackRow, ctx: LayoutContext): number {
    const step = ctx.bandScale.step();
    return Math.max(
        row.y + step,
        ...row.tracks.map((t) => t.top + Math.max(step, t.cursor.height)),
    );
}

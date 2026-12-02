// Start rules — engine A's (the pixel layout's) start rule for a lane or
// group child, built on the parsed terms of `start-terms.ts`: the latest of
// the sequential default and the `after:` terms (refs and inline dates),
// then the wave floor (specs/waves.md §8.4). Also the inline
// `after:` date that reports NL.I1008 when it set an item's start on a
// non-working day (specs/working-calendar.md §6).

import type { EntityProperty, GroupBlock, ItemDeclaration, ParallelBlock } from '@nowline/core';
import { formatIsoDate, parseIsoDate, propValues } from './dsl-utils.js';
import type { LayoutContext } from './layout-context.js';
import { startTermsOf } from './start-terms.js';
import type { BoundingBox, PositionedItem } from './types.js';
import { dateAtX, WAVE_EDGE_TOLERANCE_PX, waveEndX, waveFloorX } from './wave-layout.js';
import { itemSpanPx } from './working-span.js';

// Resolve the desired startX for a swimlane child: the latest of the
// sequential default (`seqDefault`, the lane's rightmost time cursor across
// all rows) and every `after:` term. Work has no fixed start pin, so
// `after:` only ever delays (specs/dsl.md § Item Properties).
//
// `after:` accepts both entity ids (looked up in `ctx.entityRightEdges`) and
// inline ISO date literals (looked up via `ctx.scale.forwardWithinDomain`).
// The validator already enforces "at most one inline date per direction" so
// at most one element in the list will hit the date path.
//
// In a roadmap with waves the result is floored by the child's wave and,
// for a container, its lead wave (specs/waves.md §8.4), so the row
// packer's predicted start matches the start `sequenceItem` / the
// container node places.
export function resolveChildStart(
    child: ItemDeclaration | GroupBlock | ParallelBlock,
    seqDefault: number,
    ctx: LayoutContext,
): number {
    return waveFloorX(
        child,
        resolvePinnedOrSequentialStart(child.properties, seqDefault, ctx),
        ctx,
    );
}

let scheduleWarmStart = true;

/**
 * Turn the warm start from the day schedule on or off: the barrier seed of
 * the place phase. Tests turn it off to compare against a cold start (same
 * output, more barrier passes); layout never does.
 */
export function setScheduleWarmStart(enabled: boolean): void {
    scheduleWarmStart = enabled;
}

/** True unless a test turned the warm start off (`setScheduleWarmStart`). */
export function isScheduleWarmStart(): boolean {
    return scheduleWarmStart;
}

/**
 * The start before the wave floor: the latest `after:` end (ids and inline
 * dates inside the window) no earlier than `seqDefault`, else `seqDefault`.
 */
export function resolvePinnedOrSequentialStart(
    props: EntityProperty[],
    seqDefault: number,
    ctx: LayoutContext,
): number {
    const { after } = startTermsOf(props);
    if (after.length > 0) {
        let maxEnd = seqDefault;
        for (const term of after) {
            if ('date' in term) {
                const xd = ctx.scale.forwardWithinDomain(term.date);
                if (xd !== null) maxEnd = Math.max(maxEnd, xd);
                continue;
            }
            const endX = waveEndX(term.ref, ctx) ?? aheadEdgeX(term.ref, 'end', ctx);
            if (endX !== undefined) maxEnd = Math.max(maxEnd, endX);
        }
        return maxEnd;
    }
    return seqDefault;
}

/**
 * The x of a named item, group or parallel this context has not placed yet
 * (a forward reference), from engine C's span: its start for a `before:`
 * cap, its end for an `after:`. Undefined when the id names no such work
 * in this scope. Engine C settled the forward references, so the x is
 * where the work will be placed.
 *
 * The span's working-day offsets keep their fractions and are projected as
 * engine A projects its own edges, so a forward reference lands where a
 * backward one would and lane order never moves it (specs/dsl.md "Lane
 * order is presentation"): an end is the duration end of `endDay` days of
 * work placed at the origin (`itemSpanPx`, as `sequenceItem`'s
 * `durationEndX`), and a start is that x for `startDay`, snapped as a
 * placed start is (`scale.startX`, the identity except under `show`).
 */
export function aheadEdgeX(
    ref: string,
    edge: 'start' | 'end',
    ctx: LayoutContext,
): number | undefined {
    const span = ctx.aheadSpans.get(ref);
    if (!span) return undefined;
    const origin = ctx.scale.startX(ctx.scale.originX);
    if (edge === 'end') return origin + itemSpanPx(ctx, origin, span.endDay);
    return ctx.scale.startX(origin + itemSpanPx(ctx, origin, span.startDay));
}

/**
 * The earliest `before:` cap among `refs`, with the ref that set it. Each
 * ref is an inline ISO date (its x through the time scale) or an entity id:
 * placed work, an anchor or a milestone through `ctx.entityLeftEdges`, work
 * not placed yet through `aheadEdgeX` (its scheduled start). A ref that
 * resolves to nothing (a floating milestone, an unknown id, a date outside
 * the window) caps nothing. Items, groups and parallels share it: each
 * overruns when its duration end passes `x`.
 */
export function earliestBeforeCap(
    refs: readonly string[],
    ctx: LayoutContext,
): { x: number; ref: string } | undefined {
    let earliest: { x: number; ref: string } | undefined;
    for (const ref of refs) {
        const inlineDate = parseIsoDate(ref);
        const capX = inlineDate
            ? (ctx.scale.forwardWithinDomain(inlineDate) ?? undefined)
            : (ctx.entityLeftEdges.get(ref) ?? aheadEdgeX(ref, 'start', ctx));
        if (capX === undefined) continue;
        if (earliest === undefined || capX < earliest.x) earliest = { x: capX, ref };
    }
    return earliest;
}

/**
 * True when work whose duration ends at `endX` runs past a `before:` cap at
 * `capX`: by more than the edge tolerance, as the barrier solver and the
 * break resolver compare. Pixel edges are float sums (a placed cap) or one
 * product (a forward cap, `aheadEdgeX`), so work that ends exactly on its
 * cap must not overrun by rounding noise in one lane order only. Items,
 * groups, parallels and swimlanes share it.
 */
export function passesCap(endX: number, capX: number): boolean {
    return endX - capX > WAVE_EDGE_TOLERANCE_PX;
}

/**
 * A swimlane's `before:` overrun: its work runs from `startX` to `endX` (its
 * duration end), and the overrun box runs from the earliest cap
 * (`earliestBeforeCap`), or from `startX` when the work starts past it, to
 * `endX`, over the lane band from `y` to `y + height` (specs/rendering.md
 * "Before Constraints"). Undefined when the lane has no work, no cap, or
 * ends by it.
 */
export function laneOverrun(
    props: EntityProperty[],
    span: { startX: number; endX: number; y: number; height: number },
    ctx: LayoutContext,
): { box: BoundingBox; ref: string } | undefined {
    if (span.endX <= span.startX) return undefined;
    const cap = earliestBeforeCap(propValues(props, 'before'), ctx);
    if (cap === undefined || !passesCap(span.endX, cap.x)) return undefined;
    const x = Math.max(cap.x, span.startX);
    return {
        box: { x, y: span.y, width: span.endX - x, height: span.height },
        ref: cap.ref,
    };
}

/**
 * The inline `after:` date on a non-working day that set an item's start
 * (NL.I1008, specs/working-calendar.md §6), for an item placed at `startX`.
 * It reports only when it set the start, that is when the item starts at
 * the date's x (within the edge tolerance): a later `after:` ref, the lane
 * cursor or a wave floor that pushed the item past it never reports. A date
 * on a working day or outside the date window reports nothing.
 */
export function nonWorkingPinOf(
    props: EntityProperty[],
    startX: number,
    ctx: LayoutContext,
): PositionedItem['nonWorkingPin'] {
    if (!ctx.calendar.hasNonWorkingDays) return undefined;
    const pin = startPinOf(props);
    if (!pin || ctx.calendar.isWorkingDay(pin.date)) return undefined;
    const pinX = ctx.scale.forwardWithinDomain(pin.date);
    if (pinX === null || Math.abs(startX - pinX) >= WAVE_EDGE_TOLERANCE_PX) return undefined;
    return { key: pin.key, pin: pin.raw, start: formatIsoDate(dateAtX(startX, ctx)) };
}

/** The inline `after:` date that can set an item's start. */
function startPinOf(
    props: EntityProperty[],
): { key: 'after'; raw: string; date: Date } | undefined {
    const { after } = startTermsOf(props);
    for (const term of after) {
        if ('date' in term) return { key: 'after', raw: term.raw, date: term.date };
    }
    return undefined;
}

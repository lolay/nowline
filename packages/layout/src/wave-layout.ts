// Engine A (pixel layout) wave state: specs/waves.md §8.4.
//
// The place phase (`phases/place.ts`) runs its lane loop (plus a region pass) inside the
// unit-agnostic barrier driver (`solveWaveBarriers`). Every pass floors
// starts with the pass's `S` (in px) and accumulates member ends; this
// module holds that state and the small helpers the sequencers and
// container nodes call. Without waves `LayoutContext.waves` is undefined
// and every helper here is a no-op, so wave-free output is unchanged.

import type { ItemDeclaration, WavePlan } from '@nowline/core';
import { addDays } from './calendar.js';
import type { LayoutContext } from './layout-context.js';
import { waveFloorDates } from './start-terms.js';
import type { TimeScale } from './time-scale.js';
import type { PositionedItem } from './types.js';
import { type WaveBarrierResult, type WaveNode, WavePass } from './wave-barrier.js';
import { spanEndDate } from './working-calendar.js';

/**
 * Sub-pixel tolerance for wave edges: a milestone whose center is closer
 * than this to a boundary sits on it (specs/waves.md §9.2), a wave must
 * move past a date by at least this much to count as an overrun, and an
 * item must start this close to its `after:` date for that date to have
 * set its start (NL.I1008). Pixel ends are float sums, so exact
 * comparisons would flip on rounding noise.
 */
export const WAVE_EDGE_TOLERANCE_PX = 0.5;

/** Engine A's barrier state, shared by the main lanes and the regions. */
export interface WaveLayoutState {
    readonly plan: WavePlan;
    /** Wave ids in declaration order (wave k at index `k - 1`). */
    readonly ids: readonly string[];
    /** The axis origin in px (`S_1 >= origin`). */
    readonly origin: number;
    /**
     * `A_k` in px from the unclamped `scale.forward` of each floor date
     * (never `forwardWithinDomain` or the edge maps), or null: no floor.
     */
    readonly floors: ReadonlyArray<number | null>;
    /** `S_k` / `E_k` in px (0-based) that the current pass floors with and seeds. */
    S: readonly number[];
    E: readonly number[];
    /**
     * Which `E_k` the current pass read (0-based), through `waveEndX`'s
     * lookups and `isOnWaveBoundary`: the driver needs a confirming pass for
     * a changed `E_k` only when a pass read it (`WavePassResult.endRead`).
     * Every read of `E` while the barrier solves must mark it here.
     */
    endRead: boolean[];
    /** The current pass: floors from `S`, plus the member-end accumulator. */
    pass: WavePass;
    /**
     * Set once the driver settles: `S`/`E` are the solved values, `pass` is
     * the pass that ran with them, and later placements (the slack rerun,
     * the final region placement) floor without accumulating. The spans
     * then come from `summarizeWaves(plan, solve, pass, origin, floors)`.
     */
    frozen: boolean;
    /** The driver's result, set with `frozen`. */
    solve?: WaveBarrierResult;
    /**
     * The localized hover line of a background item
     * (`PositionedItem.waveTooltip`), set where the item is placed: the
     * renderer has no locale table (specs/waves.md §9.3).
     */
    readonly backgroundTooltip: string;
    /**
     * Some wave has a member (`hasVisibleWaves`). When none does, the
     * barrier still runs but nothing is drawn: no item is background work.
     */
    readonly visible: boolean;
}

/**
 * Fresh state for a roadmap with waves; `scale` maps the floor dates,
 * `backgroundTooltip` is the locale's background-item line, and `visible`
 * says whether any wave has a member.
 */
export function createWaveLayoutState(
    plan: WavePlan,
    scale: TimeScale,
    origin: number,
    backgroundTooltip: string,
    visible: boolean,
): WaveLayoutState {
    const S = plan.waves.map(() => origin);
    return {
        plan,
        ids: plan.waves.map((w) => w.name as string),
        origin,
        floors: waveFloorDates(plan).map((d) => (d ? scale.forward(d) : null)),
        S,
        E: S,
        endRead: S.map(() => false),
        pass: new WavePass(plan, S),
        frozen: false,
        backgroundTooltip,
        visible,
    };
}

/** Start a barrier pass with the driver's `S`/`E`. */
export function beginWavePass(
    state: WaveLayoutState,
    S: readonly number[],
    E: readonly number[],
): void {
    state.S = S;
    state.E = E;
    state.endRead = S.map(() => false);
    state.pass = new WavePass(state.plan, S);
}

/**
 * Freeze the state on the driver's result. The last pass the driver ran
 * used exactly `result.S` (on convergence and when capped), so
 * `state.pass` already floors with the solved starts. It used `result.E`
 * only where it read it (`endRead`): the caller re-seeds the edge maps
 * that pass left (`seedWaveEdges`).
 */
export function freezeWaves(state: WaveLayoutState, result: WaveBarrierResult): void {
    state.S = result.S;
    state.E = result.E;
    state.frozen = true;
    state.solve = result;
}

/**
 * Seed the wave edges into a pair of entity-edge maps (specs/waves.md
 * §8.4): `entityRightEdges[w_k] = E_k`, `entityLeftEdges[w_k] = S_k`, so
 * `after:<wave>`, `before:<wave>` and a floating `milestone after:<wave>`
 * resolve through the existing lookups. Wave ids get no midpoint, so a
 * wave reference draws no dependency arrow.
 */
export function seedWaveEdges(
    state: WaveLayoutState,
    left: Map<string, number>,
    right: Map<string, number>,
): void {
    state.ids.forEach((id, i) => {
        left.set(id, state.S[i]);
        right.set(id, state.E[i]);
    });
}

/**
 * The end edge of an entity reference: `entityRightEdges.get(ref)`, which
 * for a wave id is its seeded `E_k`. Every lookup of an end edge goes
 * through here, so a pass records the `E_k` it read (`endRead`).
 */
export function waveEndX(ref: string, ctx: LayoutContext): number | undefined {
    const state = ctx.waves;
    if (state && !state.frozen) {
        const k = state.plan.index.get(ref);
        if (k !== undefined) state.endRead[k - 1] = true;
    }
    return ctx.entityRightEdges.get(ref);
}

/**
 * The barrier floor applied to a start: `max(x, S[ew(node)], S[lw(node)])`
 * (specs/waves.md §5.1 start rule). `x` unchanged without waves and for
 * background work with no lead wave.
 */
export function waveFloorX(
    node: WaveNode,
    x: number,
    ctx: LayoutContext,
    ew: number | undefined = ctx.waves?.plan.waveOf.get(node),
): number {
    return ctx.waves ? ctx.waves.pass.apply(node, ew, x) : x;
}

/** Record a placed item's logical end (members only; never while frozen). */
export function accumulateWaveMember(
    node: ItemDeclaration,
    logicalEnd: number,
    ctx: LayoutContext,
    ew: number | undefined = ctx.waves?.plan.memberWave(node),
): void {
    if (ctx.waves && !ctx.waves.frozen) ctx.waves.pass.accumulate(node, ew, logicalEnd);
}

/** `PositionedItem.waveRole`, or undefined when the roadmap draws no waves. */
export function waveRoleOf(node: ItemDeclaration, ctx: LayoutContext): PositionedItem['waveRole'] {
    if (!ctx.waves?.visible) return undefined;
    return ctx.waves.plan.memberWave(node) !== undefined ? 'member' : 'background';
}

/** True when `x` sits on a wave boundary: any `S_k` or `E_k` except the origin. */
export function isOnWaveBoundary(state: WaveLayoutState, x: number): boolean {
    if (!state.frozen) state.endRead.fill(true);
    for (const b of [...state.S, ...state.E]) {
        if (Math.abs(b - state.origin) < WAVE_EDGE_TOLERANCE_PX) continue;
        if (Math.abs(x - b) < WAVE_EDGE_TOLERANCE_PX) return true;
    }
    return false;
}

/**
 * The whole working-day index nearest to `x` on the timeline. Under `show`
 * x is linear in calendar days, so the nearest calendar day is read first
 * and then counted in working days (a non-working day counts as the next
 * working day), which keeps the dates engine A reports equal to engine C's.
 */
function dayAtX(x: number, ctx: LayoutContext): number {
    const days = Math.round((x - ctx.timeline.originX) / ctx.timeline.pixelsPerDay);
    if (!ctx.scale.showsNonWorking) return days;
    const start = ctx.timeline.startDate;
    return ctx.calendar.workingIndexOf(start, addDays(start, days));
}

/**
 * The working day whose start is nearest `x` on the timeline: a point,
 * such as a start (UTC midnight). Extent growth never moves the origin or
 * the pixels-per-day, so this is stable across it.
 */
export function dateAtX(x: number, ctx: LayoutContext): Date {
    return ctx.calendar.dateAtWorkingIndex(ctx.timeline.startDate, dayAtX(x, ctx));
}

/**
 * The exclusive end date of the span [startX, endX] on the timeline
 * (`spanEndDate` over the nearest whole working days): a Mon–Fri span
 * ends on Saturday.
 */
export function spanEndDateAtX(startX: number, endX: number, ctx: LayoutContext): Date {
    return spanEndDate(
        ctx.calendar,
        ctx.timeline.startDate,
        dayAtX(startX, ctx),
        dayAtX(endX, ctx),
    );
}

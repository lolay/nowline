// Engine A's instance of the break resolver (specs/break.md §6): the same
// `resolveBreaks` engine C runs on working days, here on the x axis. Amounts
// (offsets, pauses, work) stay working days, positions are px, so the two
// engines read a break's keys alike and differ only in where a position lands.
// An item's footprint is the first stretch's start to the last stretch's end;
// each piece floors and accumulates into its own wave.

import type { ItemDeclaration } from '@nowline/core';
import { breaksOf } from '@nowline/core';
import { breakStatusOf, resolveBreakInputs } from './break-inputs.js';
import { type BreakAxis, type ResolvedBreaks, resolveBreaks } from './break-windows.js';
import type { LayoutContext } from './layout-context.js';
import { aheadEdgeX } from './start-rules.js';
import { WAVE_EDGE_TOLERANCE_PX, waveEndX } from './wave-layout.js';

/** The x axis of a layout context: positions in px, amounts in working days. */
export function breakAxisX(ctx: Pick<LayoutContext, 'scale'>): BreakAxis {
    const { scale } = ctx;
    return {
        advance: (from, amount) => {
            if (amount >= 0 || !scale.showsNonWorking) return scale.advanceX(from, amount);
            // Back from `from` by working days (a `duration:` + `before:<ref>` stop).
            const target = scale.indexAtX(from) + amount;
            if (target < 0) return scale.originX + target * scale.pixelsPerDay;
            const day = Math.floor(target + 1e-6);
            const date = scale.calendar!.dateAtWorkingIndex(scale.domain[0], day);
            return scale.forward(date) + (target - day) * scale.pixelsPerDay;
        },
        workBetween: (from, to) =>
            scale.showsNonWorking
                ? scale.indexAtX(to) - scale.indexAtX(from)
                : (to - from) / scale.pixelsPerDay,
        epsilon: WAVE_EDGE_TOLERANCE_PX,
    };
}

/**
 * Resolve `node`'s breaks on the x axis for an item whose start (before any
 * break) is `startX`, with `work` working days of work; undefined for an item
 * with no breaks. References read the context's placed edges, engine C's spans
 * for work not placed yet (`aheadEdgeX`), and the wave edges seeded there.
 * One that cannot be placed collapses its break, as in engine C.
 */
export function resolveItemBreaksX(
    node: ItemDeclaration,
    startX: number,
    work: number,
    ctx: LayoutContext,
): ResolvedBreaks | undefined {
    if (breaksOf(node).length === 0) return undefined;
    const plan = ctx.waves?.plan;
    const inputs = resolveBreakInputs(node, {
        work,
        cal: ctx.cal,
        status: breakStatusOf(node, plan, ctx.breakRefs),
        refs: {
            end: (ref) => waveEndX(ref, ctx) ?? aheadEdgeX(ref, 'end', ctx),
            start: (ref) => ctx.entityLeftEdges.get(ref) ?? aheadEdgeX(ref, 'start', ctx),
            date: (date) => ctx.scale.forward(date),
            beforeStart: (date) => date < ctx.scale.domain[0],
        },
        waveStart: (k) => ctx.waves?.pass.S[k - 1],
    });
    const resolved = resolveBreaks(
        { start: startX, work, wave: plan?.waveOf.get(node), breaks: inputs },
        breakAxisX(ctx),
    );
    // Under `show` a resume can land inside a non-working day: a stretch
    // starts on the next working day, as a lane start does (`scale.startX`).
    // The identity for every other display.
    const snap = (x: number): number => ctx.scale.startX(x);
    return {
        pieces: resolved.pieces.map((p) => ({ ...p, start: snap(p.start) })),
        stretches: resolved.stretches.map((s) => ({ ...s, start: snap(s.start) })),
        start: snap(resolved.start),
        end: resolved.end,
        windows: resolved.windows,
    };
}

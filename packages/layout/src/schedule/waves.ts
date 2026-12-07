// The drivers above the lane walker: repeating a walk until forward
// references settle, scheduling an isolated region of a roadmap without
// waves, and iterating the wave barrier to its fixpoint (specs/waves.md
// §8.5). Everything they read comes in through the `ScheduleContext` and
// their arguments; the schedule's result maps stay owned by
// `scheduleRoadmap`, which hands them in.

import type {
    DefaultDeclaration,
    ItemDeclaration,
    ResolvedContent,
    ResolveResult,
    WavePlan,
} from '@nowline/core';
import { hasScheduleLoop } from '@nowline/core/internal';
import { type BreakRefLookup, breakRefLookup } from '../break-inputs.js';
import { resolveSizes } from '../calendar.js';
import { parseIsoDate, propValue } from '../dsl-utils.js';
import type { ScheduledItem, ScheduledSpan, ScheduledWave } from '../schedule.js';
import { solveWaveBarriers, summarizeWaves, WavePass, waveFloorDays } from '../wave-barrier.js';
import type { ScheduleContext } from './context.js';
import {
    makeWalker,
    milestoneDay,
    NO_AHEAD,
    NO_SEEDS,
    type ScopeRun,
    seedDatedMilestones,
    type WaveSeeds,
    walkScope,
} from './walker.js';

/** One walk of a layout unit: every scope it walks, keyed by its content. */
interface WalkRun {
    scopes: Map<object, ScopeRun>;
    /** True when some reference resolved to nothing the walk had placed. */
    missed: boolean;
    /** The latest day the walk's lane cursors reached. */
    reach: number;
}

/** The previous walk's run per scope, keyed by the scope's content. */
export type Ahead = ReadonlyMap<object, ScopeRun>;

/**
 * Repeat `run` until forward references settle. The first walk reads no
 * look-ahead; each later one reads the previous walk's ends (and starts, for
 * a break's `before:`) for work it has not placed yet. Without breaks a walk
 * only moves work later, so the ends grow to the least fixpoint; with them
 * termination rests on the dependency graph instead (specs/break.md §4.1,
 * Convergence). A chain of forward references settles within one
 * walk per named entity. A scope with a loop through lane order never
 * reads ahead (`hasScheduleLoop` turns it off up front), so the cap is a
 * backstop only: past it, `run` returns a walk with no look-ahead, which
 * ignores the forward references as layout did before it honoured them,
 * and `settled` is false.
 */
export function settleForwardRefs<R extends WalkRun>(
    run: (ahead: Ahead) => R,
): R & { settled: boolean } {
    let out = run(new Map());
    if (!out.missed) return { ...out, settled: true };
    let cap = 1;
    for (const scope of out.scopes.values()) cap += scope.ends.size;
    for (let i = 0; i < cap; i++) {
        const ahead = out.scopes;
        out = run(ahead);
        if (sameEnds(out.scopes, ahead)) return { ...out, settled: true };
    }
    return { ...run(new Map()), settled: false };
}

function sameEnds(a: Ahead, b: Ahead): boolean {
    if (a.size !== b.size) return false;
    for (const [key, run] of a) {
        const other = b.get(key);
        if (!other || !sameMap(run.ends, other.ends) || !sameMap(run.starts, other.starts)) {
            return false;
        }
    }
    return true;
}

function sameMap(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
    if (a.size !== b.size) return false;
    for (const [id, value] of a) {
        if (b.get(id) !== value) return false;
    }
    return true;
}

/**
 * The settle checks every scope's walk shares: whether its forward references
 * can settle, the look-ahead it reads, and where a settled scope's spans go.
 * `spansByContent` is the schedule's own map; the memo is per schedule.
 */
export interface Settling {
    settles(content: ResolvedContent): boolean;
    aheadFor(content: ResolvedContent, ahead: Ahead): ScopeRun;
    recordSpans(key: object, run: ScopeRun): void;
}

export function createSettling(
    spansByContent: WeakMap<object, ReadonlyMap<string, ScheduledSpan>>,
): Settling {
    // Whether a scope's forward references can settle: false when its
    // `after:` references and lane order form a loop (rule 25's error), so
    // the scope walks once with no look-ahead instead of up to the cap.
    const settlesMemo = new Map<object, boolean>();
    const settles = (content: ResolvedContent): boolean => {
        let ok = settlesMemo.get(content);
        if (ok === undefined) {
            ok = !hasScheduleLoop(content.swimlanes.values());
            settlesMemo.set(content, ok);
        }
        return ok;
    };
    // The look-ahead a scope's walk reads: none for a scope with a loop.
    const aheadFor = (content: ResolvedContent, ahead: Ahead): ScopeRun =>
        settles(content) ? (ahead.get(content) ?? NO_AHEAD) : NO_AHEAD;

    // Record a settled scope's spans for engine A.
    const recordSpans = (key: object, run: ScopeRun): void => {
        const spans = new Map<string, ScheduledSpan>();
        for (const [id, start] of run.starts) {
            if (run.seeded.has(id)) continue; // a wave edge, not named work
            spans.set(id, { startDay: start, endDay: run.ends.get(id)! });
        }
        spansByContent.set(key, spans);
    };

    return { settles, aheadFor, recordSpans };
}

// An isolated region in a roadmap without waves: fresh id maps, its own
// sizes (specs/scheduler-unification.md §8, decision 2), its anchors and
// milestones (resolved inside the region and counted in the extent, never
// in the results) and its nested regions.
// First-level region items join `byNode`; their ids stay out of `items`.
export function scheduleRegion(
    ctx: ScheduleContext,
    settling: Settling,
    byNode: WeakMap<ItemDeclaration, ScheduledItem>,
    content: ResolvedContent,
    defaults: ReadonlyMap<string, DefaultDeclaration>,
    firstLevel: boolean,
    reach: (day: number) => void,
): void {
    const regionAnchorEnd = new Map<string, number>();
    const regionMilestoneEnd = new Map<string, number>();
    for (const [id, anchor] of content.anchors) {
        const d = parseIsoDate(propValue(anchor.properties, 'date'));
        if (d) {
            const day = ctx.dayOf(d);
            regionAnchorEnd.set(id, day);
            reach(day);
        }
    }
    seedDatedMilestones(ctx, content.milestones, regionMilestoneEnd);
    const regionSizes = resolveSizes(content.sizes, ctx.cal);
    const regionLookup = breakRefLookup(content, undefined);
    const settled = settleForwardRefs((ahead) => {
        let walkReach = 0;
        const run = walkScope(
            ctx,
            content.swimlanes.values(),
            {
                ahead: settling.aheadFor(content, ahead),
                refLookup: regionLookup,
                anchorEnd: regionAnchorEnd,
                milestoneEnd: regionMilestoneEnd,
                sizes: regionSizes,
                defaults,
                byNode: firstLevel ? byNode : undefined,
            },
            NO_SEEDS,
            undefined,
            (day) => {
                walkReach = Math.max(walkReach, day);
            },
        );
        return {
            scopes: new Map([[content, run]]),
            missed: run.missed && settling.settles(content),
            reach: walkReach,
        };
    });
    reach(settled.reach);
    const run = settled.scopes.get(content)!;
    if (firstLevel && settled.settled && settling.settles(content))
        settling.recordSpans(content, run);
    const { resolveAfterDay } = makeWalker(
        ctx,
        {
            itemEnd: run.ends,
            itemStart: run.starts,
            ahead: NO_AHEAD,
            refLookup: regionLookup,
            anchorEnd: regionAnchorEnd,
            milestoneEnd: regionMilestoneEnd,
            sizes: regionSizes,
            defaults,
        },
        undefined,
        reach,
    );
    for (const [id, ms] of content.milestones) {
        const day = milestoneDay(ctx, ms, resolveAfterDay);
        if (day === undefined) continue;
        regionMilestoneEnd.set(id, day);
        reach(day);
    }
    for (const nested of content.isolatedRegions) {
        scheduleRegion(ctx, settling, byNode, nested.content, nested.config.defaults, false, reach);
    }
}

/** The per-walk result maps `scheduleRoadmap` owns and every walk rebuilds. */
export interface WalkResults {
    items: Map<string, ScheduledItem>;
    byNode: WeakMap<ItemDeclaration, ScheduledItem>;
}

/**
 * Wave barriers (specs/waves.md §8.5) for a roadmap with waves: the lane walk
 * iterated to the least fixpoint, the main lanes and the first-level isolated
 * regions together. `begin` hands each walk fresh result maps; the last
 * walk's stand. Returns the main lanes' settled ends (which the milestones
 * resolve against) and the solved waves.
 */
export function solveWavePasses(
    ctx: ScheduleContext,
    settling: Settling,
    resolved: ResolveResult,
    plan: WavePlan,
    mainLookup: BreakRefLookup,
    begin: () => WalkResults,
    reach: (day: number) => void,
): { mainEnds: Map<string, number>; waves: Map<string, ScheduledWave> } {
    const mainKey = resolved.content;
    // Wave barriers (specs/waves.md §8.5): iterate the lane walk to the
    // least fixpoint. The final pass's results are the schedule. Each
    // barrier pass settles its forward references first, so a pass is
    // a function of `S` alone.
    const ids = plan.waves.map((w) => w.name as string);
    const floors = waveFloorDays(plan, ctx.startDate, ctx.calendar);
    let finalPass: WavePass | undefined;
    let finalScopes: Map<object, ScopeRun> | undefined;
    let finalSettled = true;
    // The extent of the latest pass; the final one ran with the solved S/E.
    let passMax = 0;
    const result = solveWaveBarriers(ids.length, 0, floors, (S, E) => {
        // Seed each wave id with E_k so `after:<wave>` resolves to the
        // wave's end, and with S_k so a break's `before:<wave>` resolves
        // to the wave's start; anchors stay.
        const seeds: WaveSeeds = {
            ends: ids.map((id, i): [string, number] => [id, E[i]]),
            starts: ids.map((id, i): [string, number] => [id, S[i]]),
            ids: new Set(ids),
        };
        const settled = settleForwardRefs((ahead) => {
            const walk = begin();
            let walkReach = 0;
            const reachPass = (day: number): void => {
                walkReach = Math.max(walkReach, day);
            };
            const pass = new WavePass(plan, S);
            const scopes = new Map<object, ScopeRun>();
            const main = walkScope(
                ctx,
                resolved.content.swimlanes.values(),
                {
                    ahead: settling.aheadFor(mainKey, ahead),
                    refLookup: mainLookup,
                    anchorEnd: ctx.anchorEnd,
                    milestoneEnd: ctx.milestoneEnd,
                    sizes: ctx.sizes,
                    defaults: resolved.config.defaults,
                    itemResults: walk.items,
                    byNode: walk.byNode,
                },
                seeds,
                pass,
                reachPass,
            );
            scopes.set(mainKey, main);
            let missed = main.missed && settling.settles(mainKey);
            // Exactly one level of isolated regions, each with fresh id
            // maps seeded only with the wave edges. Region items join
            // the barrier and `byNode`; their ids stay out of `items`.
            // Region anchors, region milestones and nested regions are
            // not walked: engine A draws none of them.
            for (const region of resolved.content.isolatedRegions) {
                const run = walkScope(
                    ctx,
                    region.content.swimlanes.values(),
                    {
                        ahead: settling.aheadFor(region.content, ahead),
                        refLookup: breakRefLookup(region.content, plan),
                        anchorEnd: new Map(),
                        milestoneEnd: new Map(),
                        sizes: resolveSizes(region.content.sizes, ctx.cal),
                        defaults: region.config.defaults,
                        byNode: walk.byNode,
                    },
                    seeds,
                    pass,
                    reachPass,
                );
                scopes.set(region.content, run);
                missed ||= run.missed && settling.settles(region.content);
            }
            return { scopes, missed, reach: walkReach, pass };
        });
        passMax = settled.reach;
        finalPass = settled.pass;
        finalScopes = settled.scopes;
        finalSettled = settled.settled;
        return settled.pass;
    });
    // The content end covers the last wave's end and every wave start,
    // so floors and empty trailing waves stay inside the window.
    reach(Math.max(passMax, ...result.S, ...result.E.slice(-1)));
    if (finalSettled) {
        for (const [key, run] of finalScopes!) {
            if (settling.settles(key as ResolvedContent)) settling.recordSpans(key, run);
        }
    }
    const mainEnds = finalScopes!.get(mainKey)!.ends;
    const waves = new Map<string, ScheduledWave>();
    for (const span of summarizeWaves(plan, result, finalPass!, 0, floors)) {
        waves.set(span.id, {
            index: span.index,
            start: ctx.pointAt(span.start),
            end: ctx.endAt(span.start, span.end),
            memberCount: span.memberCount,
            ...(span.heldBy !== undefined ? { heldBy: span.heldBy } : {}),
            ...(span.floorRef !== undefined ? { floorRef: span.floorRef } : {}),
        });
    }
    return { mainEnds, waves };
}

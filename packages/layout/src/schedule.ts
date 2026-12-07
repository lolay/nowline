// scheduleRoadmap — compute the floating calendar start/end date for every
// named entity (items, milestones, anchors) without running the full layout.
//
// This is the only day-level scheduler (specs/scheduler-unification.md): the
// date window reads its content day from `extent`, and the exporters read the
// dates. The pixel layout keeps its own placement and differs from it in the
// catalogued ways of `test/engine-divergences.json`. The rules, with the
// roadmap-start resolution of the date-window phase (`resolveDateWindow` in
// `phases/date-window.ts`):
//   - sequential default — start where the previous item in the lane ended
//   - after:[id|DATE]  — start no earlier than the maximum predecessor end
//     (work has no fixed start pin: `date:` / `start:` on an item are
//     unknown keys, specs/dsl.md § Item Properties); a parallel ends at its
//     latest track end, a group at its last child's end
//   - forward references — an `after:` naming work placed later (a later
//     swimlane, a later parallel track) reads that work's end from the
//     previous walk, and the walk repeats until no end moves
//     (`settleForwardRefs`); a scope whose `after:` references and lane
//     order form a loop (`hasScheduleLoop`, rule 25's error) walks once and
//     ignores its forward references
//   - wave barriers (roadmaps with waves only) — every start is floored by
//     its wave's start S_k, iterated to a fixpoint by `solveWaveBarriers`
//     (specs/waves.md §8.5)
//   - breaks — an item with `break` lines resolves to pieces and stretches
//     (`resolveBreaks`, specs/break.md §4.1) on the working-day axis: it
//     starts at its first piece, ends at its last, and each piece joins its
//     own wave. A break's references read like an item's (forward ones settle
//     with `settleForwardRefs`); one that reads nothing collapses.
//
// Offsets are working-day indices from the start (specs/working-calendar.md
// §5): dates convert with `workingIndexOf`, so an `after:` date on a
// non-working day starts on the next working day. A start (and an after-only milestone) is a
// point, `dateAtWorkingIndex`; an exclusive end is `spanEndDate`, so a
// Mon–Fri item ends on Saturday. Anchors and dated milestones keep their own
// dates. A calendar with no non-working day keeps calendar-day arithmetic.
//
// The schedule is every exporter's source for the chart's calendar and
// durations (handoff m2p decision 16): `calendar` is the file's resolved
// calendar and `ScheduledItem.days` the duration engine C placed. The XLSX
// exporter also reads the Start / End dates, the milestone dates and the
// wave spans; the Mermaid exporter reads the wave spans.

import type {
    DefaultDeclaration,
    ItemDeclaration,
    MilestoneDeclaration,
    NowlineFile,
    ResolvedContent,
    ResolveResult,
    WavePlan,
} from '@nowline/core';
import { buildWavePlan } from '@nowline/core';
import { hasScheduleLoop } from '@nowline/core/internal';
import { breakRefLookup } from './break-inputs.js';
import { resolveSizes } from './calendar.js';
import { type ResolvedCalendar, resolveWorkingCalendar } from './calendar-resolver.js';
import { parseIsoDate, propValue } from './dsl-utils.js';
import type { ScheduleContext } from './schedule/context.js';
import {
    makeWalker,
    milestoneDay,
    NO_AHEAD,
    NO_SEEDS,
    type ScopeRun,
    seedDatedMilestones,
    type WaveSeeds,
    walkScope,
} from './schedule/walker.js';
import { solveWaveBarriers, summarizeWaves, WavePass, waveFloorDays } from './wave-barrier.js';
import { spanEndDate } from './working-calendar.js';

/** Per-item scheduled interval, keyed by item id (name). */
export interface ScheduledItem {
    start: Date;
    end: Date;
    /**
     * Duration in working days: the `duration:` literal, or the size's effort
     * divided by `capacity:`, under the file's calendar. 0 when the item has
     * neither, or names an undeclared size.
     */
    days: number;
    /**
     * The visible runs of work, present only when a break opens a real gap
     * (specs/break.md §6). `start`, `end` and `days` above keep their meaning:
     * the first stretch's start, the last stretch's end and the total work.
     * Items without a gap carry no key.
     */
    stretches?: ScheduledStretch[];
    /**
     * The pause each break opens, one entry per break in document order,
     * undefined for a break that collapses; present whenever some break opens
     * one, a gap between stretches or a window over the item's start
     * (specs/break.md decision 39). Read by the XLSX `Breaks` sheet and the
     * Mermaid and MS Project exports.
     */
    breakWindows?: Array<ScheduledBreakWindow | undefined>;
    /**
     * The ids of the waves the scheduled work is in, each once, in order:
     * present only for an item with breaks in a roadmap with waves, and empty
     * for background work. A break that never opens (its wave comes after the
     * work) is not listed, unlike the static `WavePlan.pieceWaves`.
     */
    waves?: string[];
}

/** The pause one break opens (UTC midnight; `start` is the first day work does not run, `end` the day it resumes). */
export interface ScheduledBreakWindow {
    /**
     * The first working day the item does not work: the day after the last
     * worked day, skipping non-working days (a Monday for work that stopped on
     * a Friday). For a window over the item's start, the start it delays.
     */
    start: Date;
    /** The first day of the work after it. */
    end: Date;
    /** The pause, in working days. */
    days: number;
    /**
     * True when no work precedes the pause: it covers the item's start and
     * delays it, so `end` is the item's start (or a later window's `start`).
     */
    overStart: boolean;
}

/** One run of an item's work between breaks (UTC midnight; `end` exclusive). */
export interface ScheduledStretch {
    start: Date;
    end: Date;
    /** Work done in the stretch, in working days. */
    days: number;
    /**
     * The id of the wave the stretch's first piece belongs to; omitted for
     * background work and in a roadmap without waves.
     */
    wave?: string;
}

/**
 * A named entity's scheduled span, in working days from the roadmap start
 * (`endDay` exclusive). The offsets keep their fractions (effort `1w` at
 * `capacity:2` is 2.5 days), so engine A projects them the way it projects
 * its own edges (`aheadEdgeX`), not through a whole-day date.
 */
export interface ScheduledSpan {
    startDay: number;
    endDay: number;
}

/**
 * Result of scheduling a roadmap. All dates are UTC midnight.
 *
 * `items` is keyed by DSL id and only contains **named** items.
 * `byNode` is keyed by AST node identity and contains **every** item,
 * including anonymous ones — use this when you have the AST node in hand
 * and want dates regardless of whether an id was declared.
 */
export interface RoadmapSchedule {
    /** Resolved roadmap start date (UTC midnight). */
    startDate: Date;
    /** The file's calendar, which every date and `days` here uses. */
    calendar: ResolvedCalendar;
    /** Named items keyed by their DSL id (`name`). */
    items: Map<string, ScheduledItem>;
    /** Every item keyed by AST node identity (named and anonymous). */
    byNode: WeakMap<ItemDeclaration, ScheduledItem>;
    /** Named milestones keyed by their DSL id. */
    milestones: Map<string, Date>;
    /** Every milestone keyed by AST node identity (named and anonymous). */
    milestoneByNode: WeakMap<MilestoneDeclaration, Date>;
    /** Named anchors: their declared or computed date. */
    anchors: Map<string, Date>;
    /**
     * The span of every named item, group, parallel and swimlane, in
     * working days with their fractions, per layout scope:
     * keyed by the scope's `ResolvedContent` (the root's, and each isolated
     * region's that layout draws). Engine A reads it to resolve an `after:`
     * or `before:` naming work it has not placed yet (a forward reference).
     * A scope whose forward references never settled (a loop through lane
     * order) has no entry, so engine A ignores them as engine C did.
     */
    spansByContent: WeakMap<object, ReadonlyMap<string, ScheduledSpan>>;
    /**
     * Waves by id, in declaration order (specs/waves.md §8.5). Present only
     * when the roadmap declares waves.
     */
    waves?: Map<string, ScheduledWave>;
    /** The wave plan the schedule ran with; undefined without waves. */
    plan?: WavePlan;
    /** The `ResolveResult` this schedule was built from. */
    resolved: ResolveResult;
    /** What the date window needs (specs/scheduler-unification.md §3.3). */
    extent: ScheduleExtent;
}

/**
 * True when some wave has a member (specs/waves.md §9.1). With none, the
 * roadmap draws no waves: no strip, no hatch, no legend. The barrier still
 * runs, so wave floors and `after:<wave>` keep their dates.
 */
export function hasVisibleWaves(schedule: Pick<RoadmapSchedule, 'waves'>): boolean {
    for (const wave of schedule.waves?.values() ?? []) {
        if (wave.memberCount > 0) return true;
    }
    return false;
}

/** A wave's solved span (specs/waves.md §5.1). */
export interface ScheduledWave {
    /** 1-based declaration order. */
    index: number;
    /** `S_k` (UTC midnight). */
    start: Date;
    /** `E_k`, exclusive (UTC midnight); equals `start` for an empty wave. */
    end: Date;
    /** Members placed in the main lanes and first-level isolated regions. */
    memberCount: number;
    /** The member that sets `E_k` (id ?? title); omitted when none ends past `S_k`. */
    heldBy?: string;
    /** The wave's `after:` element that set `S_k`, when it beat the previous wave's end. */
    floorRef?: string;
}

export interface ScheduleOptions {
    /** Passed as the reference date when the roadmap omits `start:`. */
    today?: Date;
    /**
     * The roadmap's wave plan from `buildWavePlan(resolved)`, when the caller
     * already built it; `null` means "built, no waves". Omitted: built here.
     */
    plan?: WavePlan | null;
}

/** What the date window needs from the schedule (specs/scheduler-unification.md §3.2). */
export interface ScheduleExtent {
    /**
     * Latest working-day offset from `startDate` reached by any lane cursor
     * (item ends and container starts), any dated anchor, any milestone, and,
     * with waves, every `S_k` and `E_n`. Isolated regions count too: without
     * waves every region at any depth with its anchors and milestones, with
     * waves the first-level regions' lanes. `today` is not included.
     */
    contentEndDay: number;
}

/**
 * Compute the scheduled start/end date for every named entity in the roadmap.
 * Does NOT run the full layout (no SVG geometry, no pixel coordinates).
 */
export function scheduleRoadmap(
    file: NowlineFile,
    resolved: ResolveResult,
    options: ScheduleOptions = {},
): RoadmapSchedule {
    const resolvedCalendar = resolveWorkingCalendar(file, resolved);
    const { config: cal, working: calendar } = resolvedCalendar;

    // Resolve roadmap start date — same precedence as the date-window phase.
    const startRaw = propValue(file.roadmapDecl?.properties ?? [], 'start');
    const startDate = parseIsoDate(startRaw) ?? utcMidnight(options.today ?? new Date());
    // Working-day index of a date, and back: a point and an exclusive end.
    const dayOf = (date: Date): number => calendar.workingIndexOf(startDate, date);

    // The latest day any lane cursor, anchor, milestone or wave edge reaches.
    // Only `scheduleRoadmap` writes it; the walks report through `reach`
    // callbacks they are handed.
    let contentEndDay = 0;
    const reachMax = (day: number): void => {
        contentEndDay = Math.max(contentEndDay, day);
    };

    // Anchors and dated milestones are constants every walk resolves
    // `after:` against; named work's ends live in each walk's own maps.
    const anchorEnd = new Map<string, number>(); // id → date day
    const milestoneEnd = new Map<string, number>(); // id → date day

    // What the walks read and never change (`schedule/context.ts`).
    const ctx: ScheduleContext = {
        calendar,
        cal,
        startDate,
        sizes: resolveSizes(resolved.content.sizes, cal),
        dayOf,
        pointAt: (day) => calendar.dateAtWorkingIndex(startDate, day),
        endAt: (start, end) => spanEndDate(calendar, startDate, start, end),
        anchorEnd,
        milestoneEnd,
    };

    // Result maps (Date objects). Every walk rebuilds the item maps; the
    // last walk's stand.
    let itemResults = new Map<string, ScheduledItem>();
    let itemByNode = new WeakMap<ItemDeclaration, ScheduledItem>();
    const milestoneResults = new Map<string, Date>();
    const milestoneByNode = new WeakMap<MilestoneDeclaration, Date>();
    const anchorResults = new Map<string, Date>();
    const spansByContent = new WeakMap<object, ReadonlyMap<string, ScheduledSpan>>();

    // Pre-seed named anchors (they may be referenced by item after: before we
    // walk the lanes).
    for (const [id, anchor] of resolved.content.anchors) {
        const d = parseIsoDate(propValue(anchor.properties, 'date'));
        if (d) {
            const day = dayOf(d);
            anchorEnd.set(id, day);
            anchorResults.set(id, d);
            reachMax(day);
        }
    }

    seedDatedMilestones(ctx, resolved.content.milestones, milestoneEnd);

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

    // An isolated region in a roadmap without waves: fresh id maps, its own
    // sizes (specs/scheduler-unification.md §8, decision 2), its anchors and
    // milestones (resolved inside the region and counted in the extent, never
    // in the results) and its nested regions.
    // First-level region items join `byNode`; their ids stay out of `items`.
    const scheduleRegion = (
        content: ResolvedContent,
        defaults: ReadonlyMap<string, DefaultDeclaration>,
        firstLevel: boolean,
        reach: (day: number) => void,
    ): void => {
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
                    ahead: aheadFor(content, ahead),
                    refLookup: regionLookup,
                    anchorEnd: regionAnchorEnd,
                    milestoneEnd: regionMilestoneEnd,
                    sizes: regionSizes,
                    defaults,
                    byNode: firstLevel ? itemByNode : undefined,
                },
                NO_SEEDS,
                undefined,
                (day) => {
                    walkReach = Math.max(walkReach, day);
                },
            );
            return {
                scopes: new Map([[content, run]]),
                missed: run.missed && settles(content),
                reach: walkReach,
            };
        });
        reach(settled.reach);
        const run = settled.scopes.get(content)!;
        if (firstLevel && settled.settled && settles(content)) recordSpans(content, run);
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
            scheduleRegion(nested.content, nested.config.defaults, false, reach);
        }
    };

    const mainKey = resolved.content;
    // The main lanes' settled ends, which the milestones resolve against.
    let mainEnds: Map<string, number>;
    const plan = options.plan !== undefined ? (options.plan ?? undefined) : buildWavePlan(resolved);
    const mainLookup = breakRefLookup(resolved.content, plan);
    let waves: Map<string, ScheduledWave> | undefined;
    if (!plan) {
        const settled = settleForwardRefs((ahead) => {
            itemResults = new Map();
            itemByNode = new WeakMap();
            let reach = 0;
            const run = walkScope(
                ctx,
                resolved.content.swimlanes.values(),
                {
                    ahead: aheadFor(mainKey, ahead),
                    refLookup: mainLookup,
                    anchorEnd,
                    milestoneEnd,
                    sizes: ctx.sizes,
                    defaults: resolved.config.defaults,
                    itemResults,
                    byNode: itemByNode,
                },
                NO_SEEDS,
                undefined,
                (day) => {
                    reach = Math.max(reach, day);
                },
            );
            return {
                scopes: new Map([[mainKey, run]]),
                missed: run.missed && settles(mainKey),
                reach,
            };
        });
        reachMax(settled.reach);
        const run = settled.scopes.get(mainKey)!;
        if (settled.settled && settles(mainKey)) recordSpans(mainKey, run);
        mainEnds = run.ends;
    } else {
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
                itemResults = new Map();
                itemByNode = new WeakMap();
                let reach = 0;
                const reachPass = (day: number): void => {
                    reach = Math.max(reach, day);
                };
                const pass = new WavePass(plan, S);
                const scopes = new Map<object, ScopeRun>();
                const main = walkScope(
                    ctx,
                    resolved.content.swimlanes.values(),
                    {
                        ahead: aheadFor(mainKey, ahead),
                        refLookup: mainLookup,
                        anchorEnd,
                        milestoneEnd,
                        sizes: ctx.sizes,
                        defaults: resolved.config.defaults,
                        itemResults,
                        byNode: itemByNode,
                    },
                    seeds,
                    pass,
                    reachPass,
                );
                scopes.set(mainKey, main);
                let missed = main.missed && settles(mainKey);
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
                            ahead: aheadFor(region.content, ahead),
                            refLookup: breakRefLookup(region.content, plan),
                            anchorEnd: new Map(),
                            milestoneEnd: new Map(),
                            sizes: resolveSizes(region.content.sizes, ctx.cal),
                            defaults: region.config.defaults,
                            byNode: itemByNode,
                        },
                        seeds,
                        pass,
                        reachPass,
                    );
                    scopes.set(region.content, run);
                    missed ||= run.missed && settles(region.content);
                }
                return { scopes, missed, reach, pass };
            });
            passMax = settled.reach;
            finalPass = settled.pass;
            finalScopes = settled.scopes;
            finalSettled = settled.settled;
            return settled.pass;
        });
        // The content end covers the last wave's end and every wave start,
        // so floors and empty trailing waves stay inside the window.
        reachMax(Math.max(passMax, ...result.S, ...result.E.slice(-1)));
        if (finalSettled) {
            for (const [key, run] of finalScopes!) {
                if (settles(key as ResolvedContent)) recordSpans(key, run);
            }
        }
        mainEnds = finalScopes!.get(mainKey)!.ends;
        waves = new Map();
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
    }

    // Milestones, after the items so after: can resolve item end-days, and
    // wave ids their E_k.
    const { resolveAfterDay } = makeWalker(
        ctx,
        {
            itemEnd: mainEnds,
            itemStart: new Map(),
            ahead: NO_AHEAD,
            refLookup: mainLookup,
            anchorEnd,
            milestoneEnd,
            sizes: ctx.sizes,
            defaults: resolved.config.defaults,
        },
        undefined,
        reachMax,
    );
    for (const [id, ms] of resolved.content.milestones) {
        const day = milestoneDay(ctx, ms, resolveAfterDay);
        if (day === undefined) continue;
        // A dated milestone keeps its own date; an after-only one is a point
        // at the latest predecessor end: the next working day.
        const date = parseIsoDate(propValue(ms.properties, 'date')) ?? ctx.pointAt(day);
        milestoneEnd.set(id, day);
        milestoneResults.set(id, date);
        milestoneByNode.set(ms, date);
        reachMax(day);
    }

    // Isolated regions without waves (with waves they joined the passes).
    if (!plan) {
        for (const region of resolved.content.isolatedRegions) {
            scheduleRegion(region.content, region.config.defaults, true, reachMax);
        }
    }
    return {
        startDate,
        calendar: resolvedCalendar,
        items: itemResults,
        byNode: itemByNode,
        milestones: milestoneResults,
        milestoneByNode,
        anchors: anchorResults,
        spansByContent,
        ...(waves ? { waves } : {}),
        ...(plan ? { plan } : {}),
        resolved,
        extent: { contentEndDay },
    };
}

/** One walk of a layout unit: every scope it walks, keyed by its content. */
interface WalkRun {
    scopes: Map<object, ScopeRun>;
    /** True when some reference resolved to nothing the walk had placed. */
    missed: boolean;
    /** The latest day the walk's lane cursors reached. */
    reach: number;
}

/** The previous walk's run per scope, keyed by the scope's content. */
type Ahead = ReadonlyMap<object, ScopeRun>;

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
function settleForwardRefs<R extends WalkRun>(run: (ahead: Ahead) => R): R & { settled: boolean } {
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

function utcMidnight(d: Date): Date {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

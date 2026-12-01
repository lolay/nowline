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
    GroupBlock,
    ItemDeclaration,
    MilestoneDeclaration,
    NowlineFile,
    ResolvedContent,
    ResolveResult,
    SwimlaneDeclaration,
    WavePlan,
} from '@nowline/core';
import { buildWavePlan, isGroupBlock, isItemDeclaration, isParallelBlock } from '@nowline/core';
import {
    hasScheduleLoop,
    type TrackNode,
    trackChildren,
    withDefaultProps,
} from '@nowline/core/internal';
import { deriveItemDurationDays, resolveSizes } from './calendar.js';
import { type ResolvedCalendar, resolveWorkingCalendar } from './calendar-resolver.js';
import { parseIsoDate, propValue } from './dsl-utils.js';
import { type AfterTerm, startTermsOf } from './start-terms.js';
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
}

/** A named entity's scheduled span (UTC midnight; `end` exclusive). */
export interface ScheduledSpan {
    start: Date;
    end: Date;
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
     * The span of every named item, group and parallel, per layout scope:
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
    const sizes = resolveSizes(resolved.content.sizes, cal);

    // Resolve roadmap start date — same precedence as the date-window phase.
    const startRaw = propValue(file.roadmapDecl?.properties ?? [], 'start');
    const startDate = parseIsoDate(startRaw) ?? utcMidnight(options.today ?? new Date());
    // Working-day index of a date, and back: a point and an exclusive end.
    const dayOf = (date: Date): number => calendar.workingIndexOf(startDate, date);
    const pointAt = (day: number): Date => calendar.dateAtWorkingIndex(startDate, day);
    const endAt = (start: number, end: number): Date =>
        spanEndDate(calendar, startDate, start, end);

    // The latest day any lane cursor, anchor, milestone or wave edge reaches.
    let contentEndDay = 0;
    const reachMax = (day: number): void => {
        contentEndDay = Math.max(contentEndDay, day);
    };

    // Anchors and dated milestones are constants every walk resolves
    // `after:` against; named work's ends live in each walk's own maps.
    const anchorEnd = new Map<string, number>(); // id → date day
    const milestoneEnd = new Map<string, number>(); // id → date day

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

    // Pre-seed dated milestones the same way: an item, group or parallel
    // `after:<dated milestone>` resolves to the milestone's day, as engine A
    // seeds date-pinned anchors and milestones together before it places
    // (`phases/place.ts`). After-only milestones still resolve after the lanes.
    const seedDatedMilestones = (
        milestones: ResolvedContent['milestones'],
        into: Map<string, number>,
    ): void => {
        for (const [id, ms] of milestones) {
            const d = parseIsoDate(propValue(ms.properties, 'date'));
            if (d) into.set(id, dayOf(d));
        }
    };
    seedDatedMilestones(resolved.content.milestones, milestoneEnd);

    // The id maps one walk resolves `after:` against: the main lanes have
    // theirs, each isolated region its own.
    interface WalkScope {
        /** Named work's end day, registered as the walk places it. */
        itemEnd: Map<string, number>;
        /** Named work's start day, registered with its end. */
        itemStart: Map<string, number>;
        /**
         * The previous walk's `itemEnd`: what a reference to work this walk
         * has not placed yet (a forward reference) reads.
         */
        ahead: ReadonlyMap<string, number>;
        anchorEnd: ReadonlyMap<string, number>;
        milestoneEnd: ReadonlyMap<string, number>;
        sizes: typeof sizes;
        /**
         * The scope's `default` lines: an item's `capacity:` may come from
         * `default item` (specs/dsl.md § Defaults).
         */
        defaults: ReadonlyMap<string, DefaultDeclaration>;
        /** Id-keyed results; omitted for a region, whose ids stay invisible. */
        itemResults?: Map<string, ScheduledItem>;
        /** False for a nested region: its items count in the extent only. */
        inByNode: boolean;
    }

    // `wave` is the current barrier pass, undefined when there are no waves;
    // `reach` receives every lane cursor, so a container start that passes
    // every child (an empty `group after:x`) still counts in the extent.
    const makeWalker = (
        scope: WalkScope,
        wave: WavePass | undefined,
        reach: (day: number) => void,
    ) => {
        // True once a reference resolved to nothing this walk has placed.
        let missed = false;

        // Resolve a single `after:` element to a day-offset.
        const resolveAfterDay = (term: AfterTerm): number => {
            if ('date' in term) return dayOf(term.date);
            const ref = term.ref;
            if (scope.itemEnd.has(ref)) return scope.itemEnd.get(ref)!;
            if (scope.anchorEnd.has(ref)) return scope.anchorEnd.get(ref)!;
            if (scope.milestoneEnd.has(ref)) return scope.milestoneEnd.get(ref)!;
            missed = true;
            return scope.ahead.get(ref) ?? 0;
        };

        // Walk a sequential lane or group, returning the end-day of the last
        // child. Core's `trackChildren` says what a child is; the recursion
        // stays here because it carries the cursor and the wave pass.
        const walkLane = (
            container: SwimlaneDeclaration | GroupBlock,
            baselineEnd: number,
        ): number => {
            let prevEnd = baselineEnd;
            for (const child of trackChildren(container)) {
                prevEnd = walkNode(child, prevEnd);
                reach(prevEnd);
            }
            return prevEnd;
        };

        const register = (name: string | undefined, start: number, end: number): void => {
            if (!name) return;
            scope.itemEnd.set(name, end);
            scope.itemStart.set(name, start);
        };
        // Where each node's work starts: an item's start, a container's
        // earliest child start (its own start when it is empty). Engine A
        // opens a container's box there, and a `before:<container>` caps at
        // it, so a forward cap reads the same edge a placed one does.
        const workStart = new Map<TrackNode, number>();
        const earliest = (children: readonly TrackNode[], fallback: number): number => {
            let min = Number.POSITIVE_INFINITY;
            for (const child of children) min = Math.min(min, workStart.get(child) ?? min);
            return Number.isFinite(min) ? min : fallback;
        };

        const walkNode = (node: TrackNode, prevEnd: number): number => {
            if (isItemDeclaration(node)) {
                const dur = deriveItemDurationDays(
                    withDefaultProps('item', node.properties, scope.defaults),
                    scope.sizes,
                    cal,
                );
                const { after } = startTermsOf(node.properties);
                let start =
                    after.length > 0 ? Math.max(prevEnd, ...after.map(resolveAfterDay)) : prevEnd;
                // The barrier floor is one more term in the max.
                if (wave) start = wave.apply(node, start);
                const end = start + dur;
                const scheduled: ScheduledItem = {
                    start: pointAt(start),
                    end: endAt(start, end),
                    days: dur,
                };
                if (scope.inByNode) itemByNode.set(node, scheduled);
                workStart.set(node, start);
                register(node.name, start, end);
                if (node.name) scope.itemResults?.set(node.name, scheduled);
                wave?.accumulate(node, end);
                return end;
            }
            if (isParallelBlock(node)) {
                const { after } = startTermsOf(node.properties);
                let containerStart =
                    after.length > 0 ? Math.max(prevEnd, ...after.map(resolveAfterDay)) : prevEnd;
                if (wave) containerStart = wave.apply(node, containerStart);
                let parallelEnd = containerStart;
                const tracks = trackChildren(node);
                for (const child of tracks) {
                    parallelEnd = Math.max(parallelEnd, walkNode(child, containerStart));
                }
                // `after:` a parallel waits for its latest track end.
                const parallelStart = earliest(tracks, containerStart);
                workStart.set(node, parallelStart);
                register(node.name, parallelStart, parallelEnd);
                return parallelEnd;
            }
            if (isGroupBlock(node)) {
                const { after } = startTermsOf(node.properties);
                let containerStart =
                    after.length > 0 ? Math.max(prevEnd, ...after.map(resolveAfterDay)) : prevEnd;
                if (wave) containerStart = wave.apply(node, containerStart);
                // `after:` a group waits for its last child's end.
                const groupEnd = walkLane(node, containerStart);
                const groupStart = earliest(trackChildren(node), containerStart);
                workStart.set(node, groupStart);
                register(node.name, groupStart, groupEnd);
                return groupEnd;
            }
            return prevEnd;
        };

        return { walkLane, resolveAfterDay, missed: (): boolean => missed };
    };

    // A milestone is a point: its `date:`, else its latest predecessor end.
    // Returns the day, or undefined when it has neither.
    const milestoneDay = (
        ms: MilestoneDeclaration,
        resolveAfterDay: (term: AfterTerm) => number,
    ): number | undefined => {
        const d = parseIsoDate(propValue(ms.properties, 'date'));
        if (d) return dayOf(d);
        const { after } = startTermsOf(ms.properties);
        return after.length > 0 ? Math.max(0, ...after.map(resolveAfterDay)) : undefined;
    };

    // One scope's walk: fresh id maps (seeded with `seeds`, the wave ends),
    // every lane in declaration order. Returns the scope's run.
    const walkScope = (
        lanes: Iterable<SwimlaneDeclaration>,
        scope: Omit<WalkScope, 'itemEnd' | 'itemStart'>,
        seeds: ReadonlyArray<[string, number]>,
        wave: WavePass | undefined,
        reach: (day: number) => void,
    ): ScopeRun & { missed: boolean } => {
        const ends = new Map<string, number>(seeds);
        const starts = new Map<string, number>();
        const walker = makeWalker({ ...scope, itemEnd: ends, itemStart: starts }, wave, reach);
        for (const lane of lanes) {
            // A lane's `after:` delays its first child, as a group's does.
            const { after } = startTermsOf(lane.properties);
            const laneStart =
                after.length > 0 ? Math.max(0, ...after.map(walker.resolveAfterDay)) : 0;
            walker.walkLane(lane, laneStart);
        }
        return { ends, starts, missed: walker.missed() };
    };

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
    const aheadFor = (content: ResolvedContent, ahead: Ahead): ReadonlyMap<string, number> =>
        settles(content) ? (ahead.get(content) ?? NO_ENDS) : NO_ENDS;

    // Record a settled scope's spans for engine A.
    const recordSpans = (key: object, run: ScopeRun): void => {
        const spans = new Map<string, ScheduledSpan>();
        for (const [id, start] of run.starts) {
            spans.set(id, { start: pointAt(start), end: endAt(start, run.ends.get(id)!) });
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
    ): void => {
        const regionAnchorEnd = new Map<string, number>();
        const regionMilestoneEnd = new Map<string, number>();
        for (const [id, anchor] of content.anchors) {
            const d = parseIsoDate(propValue(anchor.properties, 'date'));
            if (d) {
                const day = dayOf(d);
                regionAnchorEnd.set(id, day);
                reachMax(day);
            }
        }
        seedDatedMilestones(content.milestones, regionMilestoneEnd);
        const regionSizes = resolveSizes(content.sizes, cal);
        const settled = settleForwardRefs((ahead) => {
            let reach = 0;
            const run = walkScope(
                content.swimlanes.values(),
                {
                    ahead: aheadFor(content, ahead),
                    anchorEnd: regionAnchorEnd,
                    milestoneEnd: regionMilestoneEnd,
                    sizes: regionSizes,
                    defaults,
                    inByNode: firstLevel,
                },
                [],
                undefined,
                (day) => {
                    reach = Math.max(reach, day);
                },
            );
            return {
                scopes: new Map([[content, run]]),
                missed: run.missed && settles(content),
                reach,
            };
        });
        reachMax(settled.reach);
        const run = settled.scopes.get(content)!;
        if (firstLevel && settled.settled && settles(content)) recordSpans(content, run);
        const { resolveAfterDay } = makeWalker(
            {
                itemEnd: run.ends,
                itemStart: run.starts,
                ahead: NO_ENDS,
                anchorEnd: regionAnchorEnd,
                milestoneEnd: regionMilestoneEnd,
                sizes: regionSizes,
                defaults,
                inByNode: false,
            },
            undefined,
            reachMax,
        );
        for (const [id, ms] of content.milestones) {
            const day = milestoneDay(ms, resolveAfterDay);
            if (day === undefined) continue;
            regionMilestoneEnd.set(id, day);
            reachMax(day);
        }
        for (const nested of content.isolatedRegions) {
            scheduleRegion(nested.content, nested.config.defaults, false);
        }
    };

    const mainKey = resolved.content;
    // The main lanes' settled ends, which the milestones resolve against.
    let mainEnds: Map<string, number>;
    const plan = options.plan !== undefined ? (options.plan ?? undefined) : buildWavePlan(resolved);
    let waves: Map<string, ScheduledWave> | undefined;
    if (!plan) {
        const settled = settleForwardRefs((ahead) => {
            itemResults = new Map();
            itemByNode = new WeakMap();
            let reach = 0;
            const run = walkScope(
                resolved.content.swimlanes.values(),
                {
                    ahead: aheadFor(mainKey, ahead),
                    anchorEnd,
                    milestoneEnd,
                    sizes,
                    defaults: resolved.config.defaults,
                    itemResults,
                    inByNode: true,
                },
                [],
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
        const floors = waveFloorDays(plan, startDate, calendar);
        let finalPass: WavePass | undefined;
        let finalScopes: Map<object, ScopeRun> | undefined;
        let finalSettled = true;
        // The extent of the latest pass; the final one ran with the solved S/E.
        let passMax = 0;
        const result = solveWaveBarriers(ids.length, 0, floors, (S, E) => {
            // Seed each wave id with E_k so `after:<wave>` resolves to the
            // wave's end; anchors stay.
            const seeds = ids.map((id, i): [string, number] => [id, E[i]]);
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
                    resolved.content.swimlanes.values(),
                    {
                        ahead: aheadFor(mainKey, ahead),
                        anchorEnd,
                        milestoneEnd,
                        sizes,
                        defaults: resolved.config.defaults,
                        itemResults,
                        inByNode: true,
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
                        region.content.swimlanes.values(),
                        {
                            ahead: aheadFor(region.content, ahead),
                            anchorEnd: new Map(),
                            milestoneEnd: new Map(),
                            sizes: resolveSizes(region.content.sizes, cal),
                            defaults: region.config.defaults,
                            inByNode: true,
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
                start: pointAt(span.start),
                end: endAt(span.start, span.end),
                memberCount: span.memberCount,
                ...(span.heldBy !== undefined ? { heldBy: span.heldBy } : {}),
                ...(span.floorRef !== undefined ? { floorRef: span.floorRef } : {}),
            });
        }
    }

    // Milestones, after the items so after: can resolve item end-days, and
    // wave ids their E_k.
    const { resolveAfterDay } = makeWalker(
        {
            itemEnd: mainEnds,
            itemStart: new Map(),
            ahead: NO_ENDS,
            anchorEnd,
            milestoneEnd,
            sizes,
            defaults: resolved.config.defaults,
            inByNode: false,
        },
        undefined,
        reachMax,
    );
    for (const [id, ms] of resolved.content.milestones) {
        const day = milestoneDay(ms, resolveAfterDay);
        if (day === undefined) continue;
        // A dated milestone keeps its own date; an after-only one is a point
        // at the latest predecessor end: the next working day.
        const date = parseIsoDate(propValue(ms.properties, 'date')) ?? pointAt(day);
        milestoneEnd.set(id, day);
        milestoneResults.set(id, date);
        milestoneByNode.set(ms, date);
        reachMax(day);
    }

    // Isolated regions without waves (with waves they joined the passes).
    if (!plan) {
        for (const region of resolved.content.isolatedRegions) {
            scheduleRegion(region.content, region.config.defaults, true);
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

/** One scope's walk: named work's end and start days. */
interface ScopeRun {
    ends: Map<string, number>;
    starts: Map<string, number>;
}

/** One walk of a layout unit: every scope it walks, keyed by its content. */
interface WalkRun {
    scopes: Map<object, ScopeRun>;
    /** True when some reference resolved to nothing the walk had placed. */
    missed: boolean;
    /** The latest day the walk's lane cursors reached. */
    reach: number;
}

/** The previous walk's ends per scope, keyed by the scope's content. */
type Ahead = ReadonlyMap<object, ReadonlyMap<string, number>>;

const NO_ENDS: ReadonlyMap<string, number> = new Map();

/**
 * Repeat `run` until forward references settle. The first walk reads no
 * look-ahead; each later one reads the previous walk's ends for work it
 * has not placed yet. A walk only moves work later, so the ends grow to the
 * least fixpoint, and a chain of forward references settles within one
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
        const ahead = endsOf(out);
        out = run(ahead);
        if (sameEnds(endsOf(out), ahead)) return { ...out, settled: true };
    }
    return { ...run(new Map()), settled: false };
}

function endsOf(run: WalkRun): Map<object, ReadonlyMap<string, number>> {
    const out = new Map<object, ReadonlyMap<string, number>>();
    for (const [key, scope] of run.scopes) out.set(key, scope.ends);
    return out;
}

function sameEnds(a: Ahead, b: Ahead): boolean {
    if (a.size !== b.size) return false;
    for (const [key, ends] of a) {
        const other = b.get(key);
        if (!other || other.size !== ends.size) return false;
        for (const [id, end] of ends) {
            if (other.get(id) !== end) return false;
        }
    }
    return true;
}

function utcMidnight(d: Date): Date {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

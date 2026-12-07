// The lane walker behind `scheduleRoadmap`: one walk of a scope's swimlanes
// places every item, group and parallel on the working-day axis, resolving
// `after:` against what the walk has placed, the dated anchors and
// milestones, and (for a forward reference) the previous walk's ends. It
// reads what it needs from the `ScheduleContext` and the `WalkScope` it is
// handed and writes only into the id maps and result maps in that scope.

import type {
    DefaultDeclaration,
    EntityProperty,
    GroupBlock,
    ItemDeclaration,
    MilestoneDeclaration,
    ResolvedContent,
    SwimlaneDeclaration,
} from '@nowline/core';
import { breaksOf, isGroupBlock, isItemDeclaration, isParallelBlock } from '@nowline/core';
import { type TrackNode, trackChildren, withDefaultProps } from '@nowline/core/internal';
import { type BreakRefLookup, breakStatusOf, resolveBreakInputs } from '../break-inputs.js';
import { type BreakAxis, resolveBreaks } from '../break-windows.js';
import { deriveItemDurationDays } from '../calendar.js';
import { parseIsoDate, propValue } from '../dsl-utils.js';
import type { ScheduledBreakWindow, ScheduledItem, ScheduledStretch } from '../schedule.js';
import { type AfterTerm, startTermsOf } from '../start-terms.js';
import type { WavePass } from '../wave-barrier.js';
import type { ScheduleContext } from './context.js';

/**
 * The start rule (specs/dsl.md § Item Properties): the latest of `floor` (the
 * sequential default, or 0) and the day every `after:` term resolves to.
 * Work has no fixed start pin, so `after:` only ever delays. Every term is
 * resolved, so a forward reference among them always marks the walk missed.
 */
function latestAfter(
    floor: number,
    after: readonly AfterTerm[],
    resolve: (term: AfterTerm) => number,
): number {
    let start = floor;
    for (const term of after) start = Math.max(start, resolve(term));
    return start;
}

/** One scope's walk: named work's end and start days. */
export interface ScopeRun {
    ends: Map<string, number>;
    starts: Map<string, number>;
    /** Ids seeded into the maps (the waves), which are edges, not named work. */
    seeded: ReadonlySet<string>;
}

/** The wave edges a walk seeds into its id maps: `E_k` into the ends, `S_k` into the starts. */
export interface WaveSeeds {
    ends: ReadonlyArray<[string, number]>;
    starts: ReadonlyArray<[string, number]>;
    ids: ReadonlySet<string>;
}

export const NO_SEEDS: WaveSeeds = { ends: [], starts: [], ids: new Set() };

/** Engine C's break axis: a working-day index, where work and time are the same count. */
const DAY_AXIS: BreakAxis = {
    advance: (from, amount) => from + amount,
    workBetween: (from, to) => to - from,
};

export const NO_AHEAD: ScopeRun = { ends: new Map(), starts: new Map(), seeded: new Set() };

// The id maps one walk resolves `after:` against: the main lanes have
// theirs, each isolated region its own.
export interface WalkScope {
    /** Named work's end day, registered as the walk places it. */
    itemEnd: Map<string, number>;
    /** Named work's start day, registered with its end. */
    itemStart: Map<string, number>;
    /**
     * The previous walk's `itemEnd` and `itemStart`: what a reference to
     * work this walk has not placed yet (a forward reference) reads. An
     * `after:` reads an end, a break's `before:` a start.
     */
    ahead: ScopeRun;
    /** Resolves a break's anchor, milestone and wave references (BK7). */
    refLookup: BreakRefLookup;
    anchorEnd: ReadonlyMap<string, number>;
    milestoneEnd: ReadonlyMap<string, number>;
    sizes: ScheduleContext['sizes'];
    /**
     * The scope's `default` lines: an item's `capacity:` may come from
     * `default item` (specs/dsl.md § Defaults).
     */
    defaults: ReadonlyMap<string, DefaultDeclaration>;
    /** Id-keyed results; omitted for a region, whose ids stay invisible. */
    itemResults?: Map<string, ScheduledItem>;
    /**
     * Where the scope's items register by AST node; omitted for a nested
     * region, whose items count in the extent only.
     */
    byNode?: WeakMap<ItemDeclaration, ScheduledItem>;
}

// Pre-seed dated milestones the same way: an item, group or parallel
// `after:<dated milestone>` resolves to the milestone's day, as engine A
// seeds date-pinned anchors and milestones together before it places
// (`phases/place.ts`). After-only milestones still resolve after the lanes.
export function seedDatedMilestones(
    ctx: ScheduleContext,
    milestones: ResolvedContent['milestones'],
    into: Map<string, number>,
): void {
    for (const [id, ms] of milestones) {
        const d = parseIsoDate(propValue(ms.properties, 'date'));
        if (d) into.set(id, ctx.dayOf(d));
    }
}

// `wave` is the current barrier pass, undefined when there are no waves;
// `reach` receives every lane cursor, so a container start that passes
// every child (an empty `group after:x`) still counts in the extent.
export const makeWalker = (
    ctx: ScheduleContext,
    scope: WalkScope,
    wave: WavePass | undefined,
    reach: (day: number) => void,
) => {
    // True once a reference resolved to nothing this walk has placed.
    let missed = false;

    // The end of the entity `ref` names: placed this walk, a constant, or
    // (a forward reference) the previous walk's. Undefined when none has it.
    const endOfRef = (ref: string): number | undefined => {
        if (scope.itemEnd.has(ref)) return scope.itemEnd.get(ref)!;
        if (scope.anchorEnd.has(ref)) return scope.anchorEnd.get(ref)!;
        if (scope.milestoneEnd.has(ref)) return scope.milestoneEnd.get(ref)!;
        missed = true;
        return scope.ahead.ends.get(ref);
    };
    // The same for a start: a break's `before:` (a wave reads its `S_k`).
    const startOfRef = (ref: string): number | undefined => {
        if (scope.itemStart.has(ref)) return scope.itemStart.get(ref)!;
        if (scope.anchorEnd.has(ref)) return scope.anchorEnd.get(ref)!;
        if (scope.milestoneEnd.has(ref)) return scope.milestoneEnd.get(ref)!;
        missed = true;
        return scope.ahead.starts.get(ref);
    };

    // Resolve a single `after:` element to a day-offset.
    const resolveAfterDay = (term: AfterTerm): number => {
        if ('date' in term) return ctx.dayOf(term.date);
        return endOfRef(term.ref) ?? 0;
    };
    // The start rule for an entity with `properties`, no earlier than `floor`.
    const startAfter = (properties: EntityProperty[], floor: number): number =>
        latestAfter(floor, startTermsOf(properties).after, resolveAfterDay);

    // Walk a sequential lane or group, returning the end-day of the last
    // child. Core's `trackChildren` says what a child is; the recursion
    // stays here because it carries the cursor and the wave pass.
    const walkLane = (container: SwimlaneDeclaration | GroupBlock, baselineEnd: number): number => {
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
                ctx.cal,
            );
            let start = startAfter(node.properties, prevEnd);
            // The barrier floor is one more term in the max.
            const ew = wave?.plan.waveOf.get(node);
            if (wave) start = wave.apply(node, ew, start);
            let end = start + dur;
            let stretches: ScheduledStretch[] | undefined;
            let breakWindows: Array<ScheduledBreakWindow | undefined> | undefined;
            let pieceWaveIds: string[] | undefined;
            if (breaksOf(node).length === 0) {
                wave?.accumulate(node, wave.plan.memberWave(node), end);
            } else {
                // Breaks: the first piece sets the start, the last the end,
                // and each piece joins its own wave (specs/break.md §4.1).
                const inputs = resolveBreakInputs(node, {
                    work: dur,
                    cal: ctx.cal,
                    status: breakStatusOf(node, wave?.plan, scope.refLookup),
                    refs: {
                        end: endOfRef,
                        start: startOfRef,
                        date: ctx.dayOf,
                        beforeStart: (date) => date < ctx.startDate,
                    },
                    waveStart: (k) => wave?.S[k - 1],
                });
                const resolved = resolveBreaks(
                    { start, work: dur, wave: ew, breaks: inputs },
                    DAY_AXIS,
                );
                start = resolved.start;
                end = resolved.end;
                if (wave) {
                    for (const piece of resolved.pieces) {
                        wave.accumulate(node, piece.wave, piece.end);
                    }
                    pieceWaveIds = [
                        ...new Set(
                            resolved.pieces.flatMap((piece) =>
                                piece.wave === undefined
                                    ? []
                                    : [wave.plan.waves[piece.wave - 1].name as string],
                            ),
                        ),
                    ];
                }
                if (resolved.stretches.length > 1) {
                    stretches = resolved.stretches.map((s) => ({
                        start: ctx.pointAt(s.start),
                        end: ctx.endAt(s.start, s.end),
                        days: s.work,
                        ...(wave && s.wave !== undefined
                            ? { wave: wave.plan.waves[s.wave - 1].name as string }
                            : {}),
                    }));
                }
                if (resolved.windows.some((w) => w !== undefined)) {
                    // The pause starts on the first working day not worked,
                    // the position of the stop (not a stretch's exclusive end,
                    // which is a Saturday after a Friday).
                    breakWindows = resolved.windows.map((w) =>
                        w
                            ? {
                                  start: ctx.pointAt(w.stop),
                                  end: ctx.pointAt(w.resume),
                                  days: w.resume - w.stop,
                                  overStart: w.overStart,
                              }
                            : undefined,
                    );
                }
            }
            const scheduled: ScheduledItem = {
                start: ctx.pointAt(start),
                end: ctx.endAt(start, end),
                days: dur,
                ...(stretches ? { stretches } : {}),
                ...(breakWindows ? { breakWindows } : {}),
                ...(pieceWaveIds ? { waves: pieceWaveIds } : {}),
            };
            scope.byNode?.set(node, scheduled);
            workStart.set(node, start);
            register(node.name, start, end);
            if (node.name) scope.itemResults?.set(node.name, scheduled);
            return end;
        }
        if (isParallelBlock(node)) {
            let containerStart = startAfter(node.properties, prevEnd);
            if (wave) containerStart = wave.apply(node, wave.plan.waveOf.get(node), containerStart);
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
            let containerStart = startAfter(node.properties, prevEnd);
            if (wave) containerStart = wave.apply(node, wave.plan.waveOf.get(node), containerStart);
            // `after:` a group waits for its last child's end.
            const groupEnd = walkLane(node, containerStart);
            const groupStart = earliest(trackChildren(node), containerStart);
            workStart.set(node, groupStart);
            register(node.name, groupStart, groupEnd);
            return groupEnd;
        }
        return prevEnd;
    };

    // A named lane is a reference target like a group: `after:` it waits for
    // the end of its last work (wave-less work included), `before:` it caps
    // at the start of its first (an empty lane's own start).
    const walkSwimlane = (lane: SwimlaneDeclaration, laneStart: number): number => {
        const laneEnd = walkLane(lane, laneStart);
        register(lane.name, earliest(trackChildren(lane), laneStart), laneEnd);
        return laneEnd;
    };

    return { walkSwimlane, startAfter, resolveAfterDay, missed: (): boolean => missed };
};

// A milestone is a point: its `date:`, else its latest predecessor end.
// Returns the day, or undefined when it has neither.
export const milestoneDay = (
    ctx: ScheduleContext,
    ms: MilestoneDeclaration,
    resolveAfterDay: (term: AfterTerm) => number,
): number | undefined => {
    const d = parseIsoDate(propValue(ms.properties, 'date'));
    if (d) return ctx.dayOf(d);
    const { after } = startTermsOf(ms.properties);
    return after.length > 0 ? latestAfter(0, after, resolveAfterDay) : undefined;
};

// One scope's walk: fresh id maps (seeded with `seeds`, the wave ends and
// starts), every lane in declaration order. Returns the scope's run.
export const walkScope = (
    ctx: ScheduleContext,
    lanes: Iterable<SwimlaneDeclaration>,
    scope: Omit<WalkScope, 'itemEnd' | 'itemStart'>,
    seeds: WaveSeeds,
    wave: WavePass | undefined,
    reach: (day: number) => void,
): ScopeRun & { missed: boolean } => {
    const ends = new Map<string, number>(seeds.ends);
    const starts = new Map<string, number>(seeds.starts);
    const walker = makeWalker(ctx, { ...scope, itemEnd: ends, itemStart: starts }, wave, reach);
    for (const lane of lanes) {
        // A lane's `after:` delays its first child, as a group's does.
        walker.walkSwimlane(lane, walker.startAfter(lane.properties, 0));
    }
    return { ends, starts, seeded: seeds.ids, missed: walker.missed() };
};

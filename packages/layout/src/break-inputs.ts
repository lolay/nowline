// The caller half of the break resolver (specs/break.md §4.1, §6): turn an
// item's `break` lines into `BreakInput`s, shared by engine C (days) and
// engine A (px). `resolveBreaks` is unit-agnostic and reads no AST, so this
// module does what the spec leaves to the caller: offsets as amounts of work (a
// percent of the item's total), references as positions, a wave a break names
// as that wave's start, and the breaks the validator marks errored as
// collapsed. Positions come from an engine-supplied `BreakRefs`; amounts are
// always working days, so both engines read offsets the same way.

import type { BreakDeclaration, ItemDeclaration, ResolvedContent, WavePlan } from '@nowline/core';
import { breakStatus, breaksOf } from '@nowline/core';
import { isBreakOffset, resolvedContentLookup } from '@nowline/core/internal';
import type { AstNode } from 'langium';
import type { BreakInput } from './break-windows.js';
import { type CalendarConfig, literalToDays } from './calendar.js';
import { parseIsoDate, propValue, propValues } from './dsl-utils.js';

/** What an engine knows about positions, in its own axis (a day index, an x). */
export interface BreakRefs {
    /** The end of the entity `ref` names, or undefined when unknown (see `resolveBreakInputs`). */
    end(ref: string): number | undefined;
    /** The start of the entity `ref` names (a wave: its `S_k`), or undefined when unknown. */
    start(ref: string): number | undefined;
    /** An inline ISO date as a position. */
    date(date: Date): number;
    /** True for a date before the roadmap start: NL.E0413 drops it, so the break never reads it. */
    beforeStart(date: Date): boolean;
}

/** An item's breaks as the validator and the wave plan see them. */
export interface ItemBreakStatus {
    /** Breaks that carry an error: they resolve as collapsed and move no wave. */
    errored: ReadonlySet<BreakDeclaration>;
    /** One entry per break plus one: the wave of each piece (undefined: background). */
    pieces: ReadonlyArray<number | undefined>;
    /** Per break, the reference ids it drops (nothing schedules against them: NL.W0711). */
    ignored?: ReadonlyMap<BreakDeclaration, ReadonlySet<string>>;
}

/** Resolves an id to the declaration it names (anchors, milestones, waves, lanes, track nodes). */
export type BreakRefLookup = (id: string) => AstNode | undefined;

/**
 * A lookup over one layout scope's declarations and the roadmap's waves. It is
 * core's `resolvedContentLookup`, the one the wave plan hands the validator's
 * BK7 check, so a break the validator errors (`before:<enclosing group or
 * parallel>`, a floating milestone) errors here too. The scope is one
 * `ResolvedContent`: an isolated include region resolves its own
 * declarations, not the host's.
 */
export function breakRefLookup(
    content: Pick<ResolvedContent, 'anchors' | 'milestones' | 'waves' | 'swimlanes'> &
        Partial<
            Pick<
                ResolvedContent,
                'roadmap' | 'persons' | 'teams' | 'labels' | 'sizes' | 'statuses' | 'footnotes'
            >
        >,
    plan: WavePlan | undefined,
): BreakRefLookup {
    const base = resolvedContentLookup(content);
    return (id) => {
        const known = base(id);
        if (known) return known;
        // Declared, but nothing schedules against it: the validator's NL.W0711 or
        // NL.E1205 `not-schedulable`, which it reads from the file's own lookup.
        const vocabulary =
            (content.roadmap?.name === id ? content.roadmap : undefined) ??
            content.persons?.get(id) ??
            content.teams?.get(id) ??
            content.labels?.get(id) ??
            content.sizes?.get(id) ??
            content.statuses?.get(id) ??
            content.footnotes?.get(id);
        if (vocabulary) return vocabulary;
        const k = plan?.index.get(id);
        return k === undefined ? undefined : plan?.waves[k - 1];
    };
}

/** The memo key of a call with no wave plan: a roadmap with no waves. */
const NO_PLAN: object = {};

// Per wave plan, then per item: the pieces' waves read the plan, so the same
// AST scheduled with waves and then without (`options.plan: null`) must not
// share an answer.
const statusMemo = new WeakMap<object, WeakMap<ItemDeclaration, ItemBreakStatus>>();

/**
 * The validator's view of `item`'s breaks (errored ones, and the wave of each
 * piece), memoized per wave plan and item: it depends on the AST and the plan
 * alone (the lookup resolves the same anchors and milestones on every call).
 */
export function breakStatusOf(
    item: ItemDeclaration,
    plan: WavePlan | undefined,
    lookup: BreakRefLookup,
): ItemBreakStatus {
    const key = plan ?? NO_PLAN;
    let byItem = statusMemo.get(key);
    if (!byItem) {
        byItem = new WeakMap();
        statusMemo.set(key, byItem);
    }
    let status = byItem.get(item);
    if (!status) {
        const waves = plan
            ? {
                  ids: plan.index,
                  names: plan.waves.map((w) => w.name as string),
                  waveOf: plan.waveOf,
              }
            : { ids: new Map<string, number>(), names: [], waveOf: new WeakMap<AstNode, number>() };
        status = breakStatus(item, waves, lookup);
        byItem.set(item, status);
    }
    return status;
}

export interface BreakInputArgs {
    /** The item's total work `W`, in working days. */
    work: number;
    cal: CalendarConfig;
    status: ItemBreakStatus;
    refs: BreakRefs;
    /**
     * `S_k` of wave `k` (1-based) in the engine's units, or undefined when
     * the engine has no wave solution (no waves in this call): a break then
     * moves no wave.
     */
    waveStart(index: number): number | undefined;
}

/** An offset literal as an amount of work: bar time, a percent of the total. */
function offsetAmount(value: string, work: number, cal: CalendarConfig): number {
    if (value.endsWith('%')) return (Number.parseFloat(value) / 100) * work;
    return literalToDays(value, cal);
}

/**
 * The `BreakInput` of every break of `item`, in document order. A break with an
 * error, or one that names a reference the engine cannot place (a loop through
 * it, work not walked yet, an id that does not resolve), is `errored`: the
 * resolver collapses it (specs/break.md §4.1, §5).
 */
export function resolveBreakInputs(item: ItemDeclaration, args: BreakInputArgs): BreakInput[] {
    const { work, cal, status, refs } = args;
    return breaksOf(item).map((brk, i): BreakInput => {
        if (status.errored.has(brk)) return { errored: true };
        let unresolved = false;
        const side = (key: 'after' | 'before'): BreakInput['after'] => {
            const values = propValues(brk.properties, key);
            if (values.length === 0) return undefined;
            if (values.length === 1 && isBreakOffset(values[0])) {
                return { offset: offsetAmount(values[0], work, cal) };
            }
            // A reference list: the latest end (`after:`), the earliest start (`before:`).
            let at: number | undefined;
            for (const raw of values) {
                if (status.ignored?.get(brk)?.has(raw)) continue;
                const date = parseIsoDate(raw);
                if (date && refs.beforeStart(date)) continue;
                const pos = date
                    ? refs.date(date)
                    : key === 'after'
                      ? refs.end(raw)
                      : refs.start(raw);
                if (pos === undefined) {
                    unresolved = true;
                    continue;
                }
                at =
                    at === undefined
                        ? pos
                        : key === 'after'
                          ? Math.max(at, pos)
                          : Math.min(at, pos);
            }
            return at === undefined ? undefined : { at };
        };
        const after = side('after');
        const before = side('before');
        if (unresolved) return { errored: true };
        const durationRaw = propValue(brk.properties, 'duration');
        const input: BreakInput = {};
        if (after) input.after = after;
        if (before) input.before = before;
        if (durationRaw !== undefined) input.duration = literalToDays(durationRaw, cal);
        // A break moves wave membership when its piece's wave differs from the
        // previous piece's (the plan's list is static and honours BK6).
        const from = status.pieces[i];
        const to = status.pieces[i + 1];
        if (to !== undefined && to !== from) {
            const floor = args.waveStart(to);
            if (floor !== undefined) input.moveTo = { index: to, floor };
        }
        return input;
    });
}

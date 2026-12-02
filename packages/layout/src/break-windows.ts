// The break resolver (specs/break.md §4.1, §4.2): where an item's work runs when
// breaks pause it. Pure and unit-agnostic, like `solveWaveBarriers`: it works
// over a small axis, so engine C instantiates it with working-day indices and
// engine A with pixels (§6). It reads no AST schedule maps and no calendar; the
// caller resolves every break's inputs (offsets as amounts of work, references
// as positions, the wave a break names with that wave's start) and passes them.
//
// Two kinds of quantity, both plain numbers:
//   - a *position* on the axis (a day index, an x);
//   - an *amount* of work or time, in the axis's own unit (days, px). On an axis
//     without non-working gaps they are interchangeable (a day is a day).

/** The axis the resolver walks along. */
export interface BreakAxis {
    /**
     * The position `amount` of work or time after `from`. `amount` may be
     * negative (the stop of a `duration:` + `before:<ref>` break lies a pause
     * length before the reference). `advance(from, 0)` is where work at
     * `from` next runs: `from` itself, except on an axis that draws
     * non-working time (engine A under `non-working:show`), where a position
     * in a non-working day moves to the next working day's start.
     */
    advance(from: number, amount: number): number;
    /** The amount of work between `from` and `to` (`from <= to`); 0 when equal. */
    workBetween(from: number, to: number): number;
    /**
     * How far apart two positions must be to count as different. Engine A
     * passes its sub-pixel edge tolerance, as `solveWaveBarriers` does;
     * default 0 (exact comparison).
     */
    epsilon?: number;
}

/**
 * One break, already resolved by the caller. A break fixes two of `after`,
 * `before` and `duration` (specs/break.md §3.4); the resolver reads which two
 * are present.
 */
export interface BreakInput {
    /**
     * When work stops. `offset`: work to do first, counted from the item's
     * start or the previous resume (a percent already multiplied by the total
     * work). `at`: the end of the referenced work (the latest of a list), a
     * position.
     */
    after?: { offset: number } | { at: number };
    /**
     * When work resumes. `offset`: work left when it stops (percent already
     * applied). `at`: the start of the referenced work (the earliest of a
     * list), a position; for a wave, that wave's start.
     */
    before?: { offset: number } | { at: number };
    /** How long the pause lasts (an amount of time). */
    duration?: number;
    /**
     * Set only when the break moves wave membership: the item is waved, the
     * break names a wave later than the current one, and it has no error.
     * `index` is the wave (1-based, as in `WavePlan`); `floor` its start `S_k`,
     * which holds the resume.
     */
    moveTo?: { index: number; floor: number };
    /** A break with an error resolves as collapsed and moves no wave (§5). */
    errored?: boolean;
}

export interface ResolveBreaksInput {
    /** The item's start `s0`: `max(seq, aft, F(first piece's wave))`, a position. */
    start: number;
    /** The item's total work `W`, an amount. */
    work: number;
    /** The item's own wave (1-based); undefined for background work. */
    wave?: number;
    /** The item's breaks in document order. */
    breaks: readonly BreakInput[];
}

/** A run of work in one wave. */
export interface BreakPiece {
    start: number;
    end: number;
    /** Work done in the piece, an amount. */
    work: number;
    /** The wave the piece belongs to (1-based); undefined: background. */
    wave: number | undefined;
}

/** A maximal run of touching pieces: what is drawn. */
export interface BreakStretch {
    start: number;
    end: number;
    work: number;
    /** The wave of the stretch's first piece (undefined: background). */
    wave: number | undefined;
}

/**
 * The pause one break opens: the window `[stop, resume)` the exporters report
 * per break (the XLSX `Breaks` sheet). A pause between two runs of work is a
 * gap; one that covers the item's start has no work before it and only
 * delays the item.
 */
export interface BreakWindow {
    /** Where the work stopped (for a window over the start, the item's start before it). */
    stop: number;
    /** Where the work resumed. */
    resume: number;
    /**
     * True when no work precedes the pause: it covers the item's start and
     * delays it (specs/break.md §4.2). The exporters carry that delay to the
     * first stretch, since neither Mermaid nor MS Project can follow a break.
     */
    overStart: boolean;
}

export interface ResolvedBreaks {
    /** Always at least one piece; a collapsed break that moves wave leaves two. */
    pieces: BreakPiece[];
    /** One stretch per visible run; more than one only when a break opens a gap. */
    stretches: BreakStretch[];
    /** The first piece's start (later than `start` when a window covers it). */
    start: number;
    /** The last piece's end. */
    end: number;
    /**
     * One entry per break, in document order: the pause it opens (a gap
     * between work, or a window over the item's start), or undefined when it
     * collapses. Read by the exporters; the engines ignore it.
     */
    windows: Array<BreakWindow | undefined>;
}

/**
 * Where the item's work runs (§4.1, §4.2). With no breaks, or only breaks that
 * collapse, the result is one stretch from `start` to `start + work`.
 *
 * The pieces map onto `WavePlan.pieceWaves(item)` by break: that list has one
 * entry per break plus one, the resolver emits a piece only for work that
 * exists, and a piece's `wave` is the wave current when it was emitted. The
 * callers set `moveTo` from the same rule the plan uses, so the two agree.
 */
export function resolveBreaks(input: ResolveBreaksInput, axis: BreakAxis): ResolvedBreaks {
    const eps = axis.epsilon ?? 0;
    const gt = (a: number, b: number): boolean => a - b > eps;
    const ge = (a: number, b: number): boolean => a - b >= -eps;

    const pieces: BreakPiece[] = [];
    let t = input.start;
    let remaining = input.work;
    let wave = input.wave;

    const emit = (end: number): void => {
        const work = axis.workBetween(t, end);
        pieces.push({ start: t, end, work, wave });
        remaining -= work;
    };

    const windows: Array<BreakWindow | undefined> = input.breaks.map(() => undefined);
    for (const [index, brk] of input.breaks.entries()) {
        if (remaining <= 0) break;
        if (brk.errored) continue;

        // timing: the stop and resume the keys give, before any clamp.
        let stop: number;
        let resume: number;
        // A pause counted from the stop (`duration:` with a stop) keeps its
        // length when the stop is clamped; one that ends at a reference does not.
        let pauseLength: number | undefined;
        const endOfWork = axis.advance(t, remaining);
        const { after, before, duration } = brk;
        if (after && 'offset' in after && duration !== undefined) {
            stop = axis.advance(t, after.offset);
            pauseLength = duration;
            resume = stop; // set below from the clamped stop
        } else if (after && 'offset' in after && before && 'at' in before) {
            stop = axis.advance(t, after.offset);
            resume = before.at;
        } else if (before && 'offset' in before && duration !== undefined) {
            stop = axis.advance(t, Math.max(remaining - before.offset, 0));
            pauseLength = duration;
            resume = stop;
        } else if (after && 'at' in after && duration !== undefined) {
            stop = after.at;
            pauseLength = duration;
            resume = stop;
        } else if (after && 'at' in after && before && 'at' in before) {
            stop = after.at;
            resume = before.at;
        } else if (duration !== undefined && before && 'at' in before) {
            stop = axis.advance(before.at, -duration);
            resume = before.at;
        } else {
            continue; // not a valid pair: collapsed
        }

        // A window never starts before the previous resume (§4.1).
        if (stop < t) stop = t;
        if (pauseLength !== undefined) resume = axis.advance(stop, pauseLength);
        // Nothing left after the stop: the break collapses (§4.2). It moves no
        // wave either, since there is no later work to belong to it.
        if (ge(stop, endOfWork)) continue;

        const next = brk.moveTo?.index ?? wave;
        // Work after the break is held at the named wave's start.
        if (brk.moveTo) resume = Math.max(resume, brk.moveTo.floor);
        if (gt(stop, t)) {
            emit(stop);
            t = stop;
        }
        // A resume no later than where work at the stop next runs opens no
        // gap: the break is collapsed. Comparing with `advance(t, 0)` counts
        // only working time, so a stop at Friday's end and a Monday resume
        // hold no working day and collapse under `show` as they do on engine
        // C's working-day axis (§4.2).
        if (gt(resume, axis.advance(t, 0))) {
            windows[index] = { stop: t, resume, overStart: pieces.length === 0 };
            t = resume;
        }
        wave = next;
    }
    emit(axis.advance(t, Math.max(remaining, 0)));

    const stretches: BreakStretch[] = [];
    for (const p of pieces) {
        const last = stretches[stretches.length - 1];
        if (last && !gt(p.start, last.end)) {
            last.end = p.end;
            last.work += p.work;
        } else {
            stretches.push({ start: p.start, end: p.end, work: p.work, wave: p.wave });
        }
    }
    return {
        pieces,
        stretches,
        start: pieces[0].start,
        end: pieces[pieces.length - 1].end,
        windows,
    };
}

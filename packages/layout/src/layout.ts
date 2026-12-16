// layoutRoadmap — the package's layout entry point: builds (or reuses) the
// day schedule and hands the roadmap to `RoadmapNode`, which runs the four
// layout phases (specs/layout-phases.md §3.1).

import type { NowlineFile, ResolveResult } from '@nowline/core';
import { buildWavePlan } from '@nowline/core';
import { utcDay } from './calendar.js';
import type { LogoDimensions } from './header-logo.js';
import { RoadmapNode } from './nodes/roadmap-node.js';
import type { NonWorkingDisplay } from './non-working-display.js';
import { type RoadmapSchedule, scheduleRoadmap } from './schedule.js';
import type { ThemeName } from './themes/index.js';
import type { PositionedRoadmap } from './types.js';

export interface LayoutOptions {
    theme?: ThemeName;
    today?: Date;
    /**
     * Best-effort maximum canvas width in px. Unset (the default) sizes the
     * canvas to its content. When the content is wider, pixels-per-day
     * shrinks to fit, down to `MIN_PIXELS_PER_DAY`; spilled captions and
     * run labels can still widen the canvas past it. See
     * `specs/rendering.md` § Canvas width.
     */
    width?: number;
    /**
     * BCP-47 tag controlling axis labels, the now-pill string, and the
     * quarter prefix. Resolved by the caller (CLI flag → env vars). When
     * undefined, layout falls back to the file's `nowline v1 locale:` and
     * then to `en-US`. See `specs/localization.md`.
     */
    locale?: string;
    /**
     * How a calendar's non-working days are drawn (specs/working-calendar.md
     * §4.2). Overrides the file's `default roadmap non-working:` key; when
     * undefined the key applies, then `hide`.
     */
    nonWorking?: NonWorkingDisplay;
    /**
     * Intrinsic size of the roadmap's `logo:` asset, read by the caller
     * before layout (`loadLogo` in @nowline/renderer). Layout scales it to
     * the `logo-size:` slot inside the header card. Leave it undefined when
     * the file declares no logo or the asset could not be loaded: the
     * header then lays out as if no logo were declared.
     */
    logo?: LogoDimensions;
    /**
     * A day schedule the caller already built for this roadmap
     * (`scheduleRoadmap`, with the wave plan as `schedule.plan`). Layout
     * reuses it when `schedule.resolved` is the very `ResolveResult` passed
     * to `layoutRoadmap`, so a staging step that builds the plan and the
     * schedule once hands them on (specs/scheduler-unification.md §3.6).
     * A schedule built from another `ResolveResult` is ignored and rebuilt.
     * Build it with the same `today` as this call's `today`: the window and
     * the default start date come from it.
     */
    schedule?: RoadmapSchedule;
    /**
     * Stop the render at this date, inclusive: the last day drawn (UTC
     * midnight; specs/render-cutoff.md). The whole roadmap is scheduled and
     * placed as usual, then what lies past the date is left out and what
     * crosses it is clipped (`PositionedRoadmap.cut`). It only caps the
     * axis: on or after the natural end there is no cut, and the model is
     * the uncut one. Before the roadmap's start (`start:`, else `today`)
     * `layoutRoadmap` throws `CutoffBeforeStartError`.
     */
    until?: Date;
    /**
     * Start the render at this date, inclusive: the first day drawn (UTC
     * midnight; specs/render-from.md). The whole roadmap is scheduled and
     * placed as usual, on a scale whose origin is the start bound, then
     * what lies wholly before it is left out and what crosses it is clipped
     * (`PositionedRoadmap.cut.left`). It only trims the axis: on or before
     * the natural start there is no cut, and the model is the uncut one.
     * After `until` `layoutRoadmap` throws `StartBoundAfterCutoffError`;
     * after the axis's end, `StartBoundAfterEndError`.
     */
    from?: Date;
}

/**
 * `LayoutOptions.until` falls before the roadmap's start (`start:`, else the
 * now-line date). It carries both dates so a surface can word its own
 * message (the CLI: `nowline: --until 2026-01-01 is before the roadmap's
 * start, 2026-03-02`).
 */
export class CutoffBeforeStartError extends Error {
    constructor(
        /** The cutoff as given (UTC midnight). */
        readonly until: Date,
        /** The roadmap's start (UTC midnight). */
        readonly start: Date,
    ) {
        super(`the cutoff ${isoDay(until)} is before the roadmap's start, ${isoDay(start)}`);
        this.name = 'CutoffBeforeStartError';
    }
}

/**
 * `LayoutOptions.from` falls after the end of the uncut axis (its natural
 * end, or where finalize extends it for a spilled caption or a diamond on
 * the last day). It carries both dates so a surface can word its own
 * message (the CLI: `nowline: --from 2028-03-01 is after the roadmap's end,
 * 2027-12-31`).
 */
export class StartBoundAfterEndError extends Error {
    constructor(
        /** The start bound as given (UTC midnight). */
        readonly from: Date,
        /** The last day of the uncut axis (UTC midnight, inclusive). */
        readonly end: Date,
    ) {
        super(`the start bound ${isoDay(from)} is after the roadmap's end, ${isoDay(end)}`);
        this.name = 'StartBoundAfterEndError';
    }
}

/**
 * `LayoutOptions.from` falls after `LayoutOptions.until`: the window would
 * hold no day. Surfaces check this before layout as well, to name the
 * config file a value came from; layout checks it as the last line.
 */
export class StartBoundAfterCutoffError extends Error {
    constructor(
        /** The start bound as given (UTC midnight). */
        readonly from: Date,
        /** The cutoff as given (UTC midnight). */
        readonly until: Date,
    ) {
        super(`the start bound ${isoDay(from)} is after the cutoff ${isoDay(until)}`);
        this.name = 'StartBoundAfterCutoffError';
    }
}

function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

export type LayoutResult = PositionedRoadmap;

export function layoutRoadmap(
    file: NowlineFile,
    resolved: ResolveResult,
    options: LayoutOptions = {},
): LayoutResult {
    // The wave plan and the day schedule (engine C) are built once per
    // layout, unless the caller already built them for this very
    // `ResolveResult` (specs/scheduler-unification.md §3.6). The schedule
    // carries the plan (`schedule.plan`, undefined without waves); engine A
    // reads it for the barrier passes and the date window is a projection of
    // the schedule.
    if (options.from && options.until && utcDay(options.from) > utcDay(options.until)) {
        throw new StartBoundAfterCutoffError(utcDay(options.from), utcDay(options.until));
    }
    const schedule =
        options.schedule?.resolved === resolved
            ? options.schedule
            : scheduleRoadmap(file, resolved, {
                  today: options.today,
                  plan: buildWavePlan(resolved) ?? null,
              });
    // The cutoff is checked after scheduling: the start can come from
    // `today` (specs/render-cutoff.md D6).
    if (options.until && utcDay(options.until) < schedule.startDate) {
        throw new CutoffBeforeStartError(utcDay(options.until), schedule.startDate);
    }
    return new RoadmapNode().place(file, resolved, options, schedule);
}

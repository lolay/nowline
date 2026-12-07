// What every walk of `scheduleRoadmap` reads and no walk changes: the file's
// calendar, the roadmap start, the day helpers over them, and the anchors and
// milestones every `after:` resolves against. Built once by `scheduleRoadmap`
// and handed to the walker and the wave-pass driver, so neither closes over
// the function's locals. The two id maps are the exception to immutable:
// `scheduleRoadmap` fills them between phases (see below), so a walk reads
// them live and never caches their contents.

import type { resolveSizes } from '../calendar.js';
import type { ResolvedCalendar } from '../calendar-resolver.js';

export interface ScheduleContext {
    /** The file's working calendar: working-day indices and their dates. */
    readonly calendar: ResolvedCalendar['working'];
    /** The file's calendar configuration, which durations derive under. */
    readonly cal: ResolvedCalendar['config'];
    /** Resolved roadmap start (UTC midnight): working-day offset 0. */
    readonly startDate: Date;
    /** The main lanes' size table; each isolated region has its own. */
    readonly sizes: ReturnType<typeof resolveSizes>;
    /** Working-day index of a date. */
    readonly dayOf: (date: Date) => number;
    /** The date of a working-day offset: a point (a start, an after-only milestone). */
    readonly pointAt: (day: number) => Date;
    /** The date a span `[start, end)` of working-day offsets ends on (exclusive). */
    readonly endAt: (start: number, end: number) => Date;
    /**
     * The main lanes' anchors, by id → date day. `scheduleRoadmap` seeds them
     * before the first walk.
     */
    readonly anchorEnd: ReadonlyMap<string, number>;
    /**
     * The main lanes' milestones, by id → day. Seeded with the dated ones;
     * `scheduleRoadmap` fills in the after-only ones once the lanes settle,
     * so only the walks that run after that see them.
     */
    readonly milestoneEnd: ReadonlyMap<string, number>;
}

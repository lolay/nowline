// The cut (specs/render-cutoff.md, specs/render-from.md): a render windowed
// by dates. The whole roadmap is scheduled and placed, so every date stays
// true and two views of one file line up row for row; the cut then leaves
// out what lies wholly outside the window and clips what crosses a bound,
// flagging each clipped entity `cutRight` (past `until`) or `cutLeft`
// (before `from`). Rows are not repacked. Under a start bound placement ran
// on a scale whose origin is the bound (`MeasuredRoadmap.axis.shiftX`), so
// the left cut works at the axis origin, the mirror of the right cut at the
// axis end; both sides run in one pass.
//
// It is two finalize steps. `cutPlacement` runs first, on the placement:
// lanes, items, groups, parallels, isolated regions and their own markers,
// the milestones and the date-pinned markers, and the extent f1 grows the
// canvas to. `cutModel` runs after the footnote panel, on what the steps in
// between built from the final scale: waves with their boundaries and
// crossings, anchors, dependency edges, region boxes and footnote entries.
// f2 (`extendTimeline`) caps the axis at the cutoff in between.
//
// `planCut` decides whether there is a cut at all: only when the cutoff
// falls before the end the uncut axis would have, or the start bound after
// its start. Otherwise the model is the uncut one, byte for byte.

import type { FootnoteDeclaration } from '@nowline/core';
import { CAPTION_OVERHANG_BUDGET_PX } from '../axis-columns.js';
import { addDays, daysBetween, utcDay } from '../calendar.js';
import { estimateCapacitySuffixWidth, META_SUFFIX_DX_EM } from '../capacity.js';
import { CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX } from '../container-header-geometry.js';
import { parseIsoDate, propValue, propValues } from '../dsl-utils.js';
import { entityIconLeadPx } from '../entity-icon.js';
import {
    ITEM_CAPTION_INSET_X_PX,
    ITEM_CAPTION_META_FONT_SIZE_PX,
    ITEM_CAPTION_SPILL_GAP_PX,
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_DECORATION_SPILL_GAP_PX,
    ITEM_LINK_ICON_TILE_SIZE_PX,
    ITEM_STATUS_DOT_RADIUS_PX,
    ITEM_TITLE_ICON_SIZE_PX,
    itemCaptionInsetX,
    itemFootnoteRun,
    itemLinkIconSpills,
    itemTitleFirstLineRightReservePx,
    layoutSpillCluster,
    MIN_BAR_WIDTH_FOR_DOT_PX,
} from '../item-bar-geometry.js';
import {
    collectChartInsightData,
    collectWaveInsightData,
    type InsightMilestone,
    type LayoutInsightData,
} from '../layout-insights.js';
import { trackChildPaintedRightX } from '../nodes/content-extent.js';
import { buildFootnotePanel } from '../nodes/footnote-node.js';
import { metaRunsExtraWidth } from '../nodes/item-measure.js';
import {
    estimateItemTitleWidth,
    measureItemCaption,
    resolveCaptionTitleLines,
    TEXT_INSET_PX,
    titleBreakLines,
} from '../nodes/item-node.js';
import { OVERFLOW_LABEL_MIN_WIDTH_PX } from '../nodes/sequence-item.js';
import { ellipsizeToWidth, estimateTextWidth, wrapText } from '../text-measure.js';
import { GUTTER_PX, TIMELINE_TICK_LABEL_FONT_SIZE_PX } from '../themes/shared.js';
import { TimeScale } from '../time-scale.js';
import type {
    BoundingBox,
    CutBar,
    PositionedAnchor,
    PositionedDependencyEdge,
    PositionedGroup,
    PositionedIncludeRegion,
    PositionedItem,
    PositionedMilestone,
    PositionedParallel,
    PositionedRoadmap,
    PositionedSwimlane,
    PositionedTick,
    PositionedTrackChild,
} from '../types.js';
import { buildHeaderTicks } from '../view-preset.js';
import { WAVE_EDGE_TOLERANCE_PX } from '../wave-layout.js';
import type { WorkingCalendar } from '../working-calendar.js';
import type { Cutoff, DateWindow, StartBound } from './date-window.js';
import type { FinalizeContext } from './finalize.js';
import { type MeasuredRoadmap, setCalendarRuns } from './measure.js';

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

/**
 * The start bound against the natural window, or undefined when it falls
 * on or before the natural start: `from` only trims the axis, never extends
 * it, so the model is then the unbounded one.
 */
export function resolveStartBound(
    fromRaw: Date,
    naturalStart: Date,
    calendar: WorkingCalendar,
    showsNonWorking: boolean,
): StartBound | undefined {
    const from = utcDay(fromRaw);
    if (from <= naturalStart) return undefined;
    let startDate: Date;
    let timelineDays: number;
    if (showsNonWorking) {
        startDate = from;
        timelineDays = daysBetween(naturalStart, from);
    } else {
        timelineDays = calendar.workingIndexOf(naturalStart, from);
        startDate = calendar.dateAtWorkingIndex(naturalStart, timelineDays);
    }
    if (timelineDays <= 0) return undefined;
    return { from, startDate, timelineDays };
}

/**
 * The cutoff against the natural window. The axis keeps at least one day,
 * so a cutoff on a hidden first day still draws the first working day.
 */
export function resolveCutoff(
    untilRaw: Date,
    startDate: Date,
    calendar: WorkingCalendar,
    showsNonWorking: boolean,
    naturalTimelineDays: number,
): Cutoff {
    const until = utcDay(untilRaw);
    const dayAfter = addDays(until, 1);
    let endDate: Date;
    let timelineDays: number;
    if (showsNonWorking) {
        timelineDays = Math.max(1, daysBetween(startDate, dayAfter));
        endDate = addDays(startDate, timelineDays);
    } else {
        timelineDays = Math.max(1, calendar.workingIndexOf(startDate, dayAfter));
        endDate = calendar.dateAtWorkingIndex(startDate, timelineDays);
    }
    return { until, endDate, timelineDays, insideWindow: timelineDays < naturalTimelineDays };
}

/** Pixel float noise the cut ignores. */
const CUT_EPSILON_PX = 1e-6;

/** The right bound of a cut (`until`). */
export interface CutRightPlan {
    /** The last day drawn (UTC midnight). */
    until: Date;
    /** Where the capped axis ends (`Cutoff.endDate`). */
    endDate: Date;
    /** The x of `endDate` on the placement scale: the cut line, and the capped axis's end. */
    x: number;
    /** Where the uncut axis would end. */
    naturalEndDate: Date;
    /** The x of `naturalEndDate`: a spilled caption stays inside the uncut canvas. */
    uncutEndX: number;
}

/** The left bound of a cut (`from`). */
export interface CutLeftPlan {
    /** The first day drawn, as given (UTC midnight). */
    from: Date;
    /** Where the windowed axis starts (`StartBound.startDate`). */
    startDate: Date;
    /** The x of `startDate`: the axis origin, and the left cut line. */
    x: number;
    /** Where the uncut axis starts. */
    naturalStartDate: Date;
    /**
     * The working-day index the uncut axis ends at (f2's extension
     * included, 0 when it doesn't extend): the window ends where the uncut
     * render ends, whatever the cut changed in between (a sliver's spill).
     */
    uncutPaddedDays: number;
    /** The x of the uncut axis's end on the placement scale. */
    uncutEndX: number;
}

/** A cut the render makes, decided when finalize starts. */
export interface CutPlan {
    /** The right bound, when `until` falls before the uncut axis's end. */
    right?: CutRightPlan;
    /** The left bound, when `from` falls after the uncut axis's start. */
    left?: CutLeftPlan;
    /** Ids of the entities left out: the main chart's, then each region's. */
    dropped: { main: Set<string>; regions: Set<string>[] };
    /**
     * The items, groups and parallels of `dropped` the left cut left out
     * (wholly before the start bound): an edge to one goes. An edge to one
     * the right cut left out stays, as a stub ending at the cutoff.
     */
    droppedBefore: { main: Set<string>; regions: Set<string>[] };
    /**
     * Ids of the items, groups and parallels clipped at the right bound, as
     * `dropped`: an edge from one is left out (its source runs past the view).
     */
    clipped: { main: Set<string>; regions: Set<string>[] };
    /**
     * The main lanes and the regions as placed, before the cut: the
     * dependency edges are routed around them (f11), so an edge inside the
     * window takes the route it takes in the uncut render. f7 translates
     * them with the chart.
     */
    routing?: { swimlanes: PositionedSwimlane[]; includes: PositionedIncludeRegion[] };
    /**
     * The items, groups and parallels left out of the lanes. Edges to them
     * still route to where they were placed, so f7 translates them with the
     * chart.
     */
    droppedChildren: PositionedTrackChild[];
    /** The uncut roadmap's insights: the lanes' (part a), then the waves' (part b). */
    insights: LayoutInsightData[];
    /** The milestones the wave insights read, as placed before the cut. */
    insightMilestones: InsightMilestone[];
}

/**
 * The cut for the window's bounds, or undefined when neither cuts: the
 * cutoff falls on or after the end the uncut axis would have (f2's
 * extension included), and there is no start bound after the natural start.
 * Throws `StartBoundAfterEndError` for a start bound on or after that end.
 */
export function planCut(
    window: DateWindow,
    measured: MeasuredRoadmap,
    /** `axisExtension`'s `paddedDays`: what f2 would extend the uncut axis to. */
    paddedDays: () => number,
): CutPlan | undefined {
    const padded = paddedDays();
    const uncut = uncutAxisEnd(window, measured, padded);
    const cutoff = window.cutoff;
    const right: CutRightPlan | undefined =
        cutoff && cutoff.timelineDays < uncut.timelineDays
            ? {
                  until: cutoff.until,
                  endDate: cutoff.endDate,
                  x: measured.axis.scale.forward(cutoff.endDate),
                  naturalEndDate: uncut.endDate,
                  uncutEndX: measured.axis.scale.forward(uncut.endDate),
              }
            : undefined;
    const bound = window.startBound;
    let left: CutLeftPlan | undefined;
    if (bound) {
        if (bound.timelineDays >= uncut.timelineDays) {
            throw new StartBoundAfterEndError(
                bound.from,
                lastDayBefore(uncut.endDate, window, measured.axis.scale),
            );
        }
        left = {
            from: bound.from,
            startDate: bound.startDate,
            x: measured.axis.originX,
            naturalStartDate: window.startDate,
            uncutPaddedDays: padded,
            uncutEndX: measured.axis.scale.forward(uncut.endDate),
        };
    }
    if (!right && !left) return undefined;
    return {
        ...(right ? { right } : {}),
        ...(left ? { left } : {}),
        dropped: { main: new Set(), regions: [] },
        droppedBefore: { main: new Set(), regions: [] },
        clipped: { main: new Set(), regions: [] },
        droppedChildren: [],
        insights: [],
        insightMilestones: [],
    };
}

/**
 * Where the uncut axis ends: the natural window's end, or the boundary f2
 * extends it to (`paddedDays`, the working-day index `axisExtension` reads
 * off the placement). The cut compares its bounds with it, so a cutoff on or
 * after it leaves the model uncut.
 */
function uncutAxisEnd(
    window: DateWindow,
    measured: MeasuredRoadmap,
    paddedDays: number,
): { endDate: Date; timelineDays: number } {
    if (paddedDays <= window.spanDays) {
        return { endDate: window.naturalEndDate, timelineDays: window.timelineDays };
    }
    const endDate = window.calendar.dateAtWorkingIndex(window.startDate, paddedDays);
    return {
        endDate,
        timelineDays: measured.axis.scale.showsNonWorking
            ? daysBetween(window.startDate, endDate)
            : paddedDays,
    };
}

/**
 * f2 under a cut: the axis ends at the cutoff, whatever the content, a
 * `length:` or `today` would extend it to (specs/render-cutoff.md D3). Origin
 * and pixels per day stay, so every placed x left of the cut stays valid.
 * The ticks close a partial last column, and the calendar runs and working
 * exceptions are rebuilt for the capped window, so those past it go.
 */
export function capTimeline(fx: FinalizeContext, cut: CutRightPlan, left?: CutLeftPlan): void {
    const { calendar, preset: scale, startDate, nonWorking } = fx.window;
    const originX = fx.scale.originX;
    const timeline = fx.measured.timeline;
    const capped = new TimeScale({
        domain: [startDate, cut.endDate],
        range: [originX, cut.x],
        calendar,
        nonWorking,
    });
    if (left) {
        startTimelineAtBound(fx, left, capped, true);
        fx.canvas.grow(cut.x + GUTTER_PX);
        return;
    }
    fx.extendScale(capped);
    timeline.endDate = cut.endDate;
    timeline.box.width = cut.x - originX;
    timeline.ticks = buildHeaderTicks(capped, scale, calendar, fx.scope.locale, {
        closePartialColumn: true,
    });
    delete timeline.nonWorkingDisplay;
    delete timeline.nonWorking;
    delete timeline.workingExceptions;
    setCalendarRuns(timeline, capped, scale.unit);
    fx.canvas.grow(cut.x + GUTTER_PX);
}

/** The last day an axis ending at `endDate` draws: the day before, or the working day before when non-working days are hidden. */
function lastDayBefore(endDate: Date, window: DateWindow, scale: TimeScale): Date {
    if (scale.showsNonWorking || !window.calendar.hasNonWorkingDays) return addDays(endDate, -1);
    const days = window.calendar.workingIndexOf(window.startDate, endDate);
    return days > 0
        ? window.calendar.dateAtWorkingIndex(window.startDate, days - 1)
        : addDays(endDate, -1);
}

/**
 * The ticks of a window that starts at `leftX`, from `ticks`, the uncut
 * axis's (built from the natural start, so the columns and their labels are
 * the uncut render's): the columns that end at or before it go, and a column
 * it falls inside becomes a partial first column starting at `leftX`, its
 * label centred in what is left when it fits, dropped otherwise
 * (specs/render-from.md D6, the axis).
 */
export function clipTicksLeft(ticks: PositionedTick[], leftX: number): PositionedTick[] {
    let k = -1;
    for (let i = 0; i < ticks.length; i++) {
        if (ticks[i].x <= leftX + CUT_EPSILON_PX) k = i;
    }
    if (k < 0) return ticks;
    const kept = ticks.slice(k);
    const first = kept[0];
    if (first.x >= leftX - CUT_EPSILON_PX) return kept;
    const next = kept[1];
    if (!next) return [{ ...first, x: leftX }];
    const columnPx = next.x - leftX;
    const fits =
        first.label !== undefined &&
        estimateTextWidth(first.label, TIMELINE_TICK_LABEL_FONT_SIZE_PX) <= columnPx;
    const partial: PositionedTick = {
        x: leftX,
        major: first.major,
        ...(first.labelX !== undefined ? { labelX: leftX + columnPx / 2 } : {}),
        ...(fits ? { label: first.label } : {}),
    };
    return [partial, ...kept.slice(1)];
}

// ---- Part a: the placement -------------------------------------------------

/**
 * Start the axis at the start bound (specs/render-from.md D4, D6): the final
 * scale runs from `left.startDate` at the axis origin to `full`'s end, so
 * every later step maps a date inside the window to the x placement gave it
 * and finds a date before it outside the domain. The ticks are `full`'s, the
 * uncut axis's, clipped at the origin, so the columns and their labels are
 * the uncut render's and the first one may be partial; the calendar runs
 * and working exceptions are rebuilt for the window, so those before it go.
 */
export function startTimelineAtBound(
    fx: FinalizeContext,
    left: CutLeftPlan,
    full: TimeScale,
    closePartialColumn: boolean,
): void {
    const { calendar, preset, nonWorking } = fx.window;
    const timeline = fx.measured.timeline;
    const [, endDate] = full.domain;
    const [, endX] = full.range;
    const windowed = new TimeScale({
        domain: [left.startDate, endDate],
        range: [left.x, endX],
        calendar,
        nonWorking,
    });
    fx.extendScale(windowed);
    timeline.startDate = left.startDate;
    timeline.originX = left.x;
    timeline.box.x = left.x;
    timeline.box.width = endX - left.x;
    timeline.endDate = endDate;
    timeline.ticks = clipTicksLeft(
        buildHeaderTicks(full, preset, calendar, fx.scope.locale, { closePartialColumn }),
        left.x,
    );
    delete timeline.nonWorkingDisplay;
    delete timeline.nonWorking;
    delete timeline.workingExceptions;
    setCalendarRuns(timeline, windowed, preset.unit);
}

/** The model's window (`PositionedRoadmap.cut`) from the plan. */
export function positionedCut(cut: CutPlan): NonNullable<PositionedRoadmap['cut']> {
    return {
        ...(cut.right
            ? {
                  right: {
                      x: cut.right.x,
                      date: cut.right.until,
                      naturalEndDate: cut.right.naturalEndDate,
                  },
              }
            : {}),
        ...(cut.left
            ? {
                  left: {
                      x: cut.left.x,
                      date: cut.left.from,
                      naturalStartDate: cut.left.naturalStartDate,
                  },
              }
            : {}),
        insights: cut.insights,
    };
}

/**
 * The cut's first step, after placement and before f1: leave out the items,
 * groups and parallels wholly outside the window (starting past the cutoff,
 * ending before the start bound), the milestones and date-pinned markers
 * dated outside it (an after-only milestone by its x), and an isolated
 * region's own markers the same way; clip what crosses a bound; fit the
 * captions that would run past the overhang budget; and, under a right
 * cut, narrow the extent f1 grows the canvas to. The insights of the uncut
 * lanes are taken first.
 */
export function cutPlacement(fx: FinalizeContext): boolean {
    const cut = fx.cut;
    if (!cut) return false;
    const { chart, resolved } = fx;
    // Insights describe the roadmap, not the view: read them before the cut.
    collectChartInsightData(chart.swimlanes, chart.includes, cut.insights);
    cut.insightMilestones = chart.milestones.map((m) => ({
        id: m.id,
        title: m.title,
        ...(m.overrunByWave !== undefined ? { overrunByWave: m.overrunByWave } : {}),
        ...(m.overrunDate !== undefined ? { overrunDate: m.overrunDate } : {}),
    }));

    cut.routing = {
        swimlanes: deepCopy(chart.swimlanes),
        includes: deepCopy(chart.includes),
    };

    const cutter = new Cutter(cut);
    cutter.lanes(chart.swimlanes, cut.dropped.main, cut.clipped.main, cut.droppedBefore.main);
    chart.includes.forEach((inc, i) => {
        // A region is kept whole on the left, as a lane is: its box, label
        // tab and file chip stay at the canvas's left, left of the axis,
        // where `until` keeps them too. Moving them to the cut ran the chip
        // past a narrow window's canvas.
        const dropped = new Set<string>();
        const clipped = new Set<string>();
        const before = new Set<string>();
        cut.dropped.regions[i] = dropped;
        cut.clipped.regions[i] = clipped;
        cut.droppedBefore.regions[i] = before;
        cutter.lanes(inc.nestedSwimlanes, dropped, clipped, before);
        const content = resolved.content.isolatedRegions[i]?.content;
        if (inc.anchors) {
            const kept = inc.anchors.filter((a) =>
                keepDatedMarker(a.id, content?.anchors, cut, dropped),
            );
            for (const a of kept) cutPredecessorPoints(a, cut);
            setOrDelete(inc, 'anchors', kept);
        }
        if (inc.milestones) {
            const kept = inc.milestones.filter((m) =>
                m.fixed
                    ? keepDatedMarker(m.id, content?.milestones, cut, dropped)
                    : keepPoint(m.center.x, m.id, cut, dropped),
            );
            for (const m of kept) cutPositionedMilestone(m, cut);
            setOrDelete(inc, 'milestones', kept);
        }
    });

    // The main chart's milestones: x, slack arrows and slip from placement.
    const { anchors, milestones } = resolved.content;
    chart.milestones = chart.milestones.filter((m) =>
        m.fixed
            ? keepDatedMarker(m.id, milestones, cut, cut.dropped.main)
            : keepPoint(m.x, m.id, cut, cut.dropped.main),
    );
    const rightX = cut.right?.x;
    const leftX = cut.left?.x;
    for (const m of chart.milestones) {
        // The slipped diamond past the cut is left out; the milestone then
        // draws at its planned date, in the overrun colour.
        if (rightX !== undefined && m.slipX !== undefined && m.slipX > rightX + CUT_EPSILON_PX) {
            delete m.slipX;
        }
        if (m.slackArrows) {
            const arrows = m.slackArrows.filter((a) => insideX(a.x, cut));
            m.slackArrows = arrows.length > 0 ? arrows : undefined;
        }
    }
    fx.datePinned = fx.datePinned.filter((e) =>
        keepDatedMarker(e.id, e.isMilestone ? milestones : anchors, cut, cut.dropped.main),
    );

    // Under a right cut f1 grows the canvas to what the kept lanes paint,
    // overhanging captions included; the canvas starts at the cut line. A
    // left cut alone keeps the placement's extent, which it doesn't move,
    // grown for a caption a sliver spilled (Q1).
    let maxRightX = rightX !== undefined ? (leftX ?? fx.measured.axis.originX) : chart.maxRightX;
    for (const lane of chart.swimlanes) {
        maxRightX = Math.max(maxRightX, lanePaintedRightX(lane));
    }
    chart.maxRightX = maxRightX;
    return true;
}

/** Whether `x` lies inside the window, float noise aside. */
function insideX(x: number, cut: CutPlan): boolean {
    if (cut.right && x > cut.right.x + CUT_EPSILON_PX) return false;
    if (cut.left && x < cut.left.x - CUT_EPSILON_PX) return false;
    return true;
}

/** The bar an item had before the cut, which `cutLeft` and `cutRight` keep. */
function uncutBar(item: PositionedItem): Required<Pick<CutBar, 'x' | 'width'>> & CutBar {
    return {
        x: item.box.x,
        width: item.box.width,
        ...(item.stretches ? { stretches: item.stretches.map((s) => ({ ...s })) } : {}),
    };
}

/** A bar's caption as the uncut render places it, kept for a caption the cut slices. */
interface CaptionOrigin {
    x: number;
    lines: string[] | undefined;
    truncated: boolean;
}

/** What a cut bar's caption fit may use (specs/render-from.md D12). */
interface CaptionCutFit {
    /** How far right a spilled caption (with its decorations) may reach. */
    spillLimitX: number;
    origin: CaptionOrigin;
    /** The cut lines the caption is clipped to when it is sliced. */
    fromX: number | undefined;
    toX: number | undefined;
}

function captionOrigin(item: PositionedItem): CaptionOrigin {
    return {
        x: itemCaptionLeftX(item),
        lines: item.titleLines ? [...item.titleLines] : undefined,
        truncated: item.titleTruncated === true,
    };
}

/** Leaves out and clips the placed lanes' content at the window's bounds. */
class Cutter {
    /** The right cut line, when `until` cuts. */
    private readonly x: number | undefined;
    /** The left cut line (the axis origin), when `from` cuts. */
    private readonly left: number | undefined;
    private readonly captionCapX: number;
    /** On a right cut, how far a caption may spill: not past the uncut axis, so the cut view is no wider. */
    private readonly rightSpillLimitX: number;
    /**
     * Under a left cut alone, how far a sliver's spill may reach: the uncut
     * axis's end plus the overhang budget a caption gets past it. The canvas
     * grows for it; the axis doesn't (it ends where the uncut one does).
     */
    private readonly spillEndX: number;
    private readonly droppedChildren: PositionedTrackChild[];
    /** The lane being cut, its track children as placed: what a sliver's spill must clear. */
    private rowNeighbours: Array<{ child: PositionedTrackChild; box: BoundingBox }> = [];

    constructor(cut: CutPlan) {
        this.x = cut.right?.x;
        this.left = cut.left?.x;
        this.droppedChildren = cut.droppedChildren;
        this.spillEndX =
            cut.left && !cut.right
                ? cut.left.uncutEndX + CAPTION_OVERHANG_BUDGET_PX
                : Number.POSITIVE_INFINITY;
        this.rightSpillLimitX =
            cut.right !== undefined
                ? Math.min(cut.right.x + CAPTION_OVERHANG_BUDGET_PX, cut.right.uncutEndX)
                : Number.POSITIVE_INFINITY;
        this.captionCapX =
            cut.right !== undefined
                ? cut.right.x + CAPTION_OVERHANG_BUDGET_PX
                : Number.POSITIVE_INFINITY;
    }

    /** Every lane is kept, even when empty, so the lane list never changes between views. */
    lanes(
        lanes: PositionedSwimlane[],
        dropped: Set<string>,
        clipped: Set<string>,
        before: Set<string>,
    ): void {
        for (const lane of lanes) {
            this.rowNeighbours = laneNeighbours(lane);
            lane.children = this.children(lane.children, dropped, clipped, before);
            this.lanes(lane.nested, dropped, clipped, before);
            this.laneOverrun(lane);
            if (lane.utilization) {
                const r = this.x;
                const l = this.left;
                lane.utilization.segments = lane.utilization.segments
                    .filter(
                        (s) =>
                            (r === undefined || s.startX < r - CUT_EPSILON_PX) &&
                            (l === undefined || s.endX > l + CUT_EPSILON_PX),
                    )
                    .map((s) => {
                        let out = s;
                        if (r !== undefined && out.endX > r) out = { ...out, endX: r };
                        if (l !== undefined && out.startX < l) out = { ...out, startX: l };
                        return out;
                    });
            }
            if (this.x !== undefined) lane.cutRight = true;
            if (this.left !== undefined) lane.cutLeft = true;
        }
    }

    private laneOverrun(lane: PositionedSwimlane): void {
        const box = lane.overflowBox;
        if (!box) return;
        const r = this.x;
        const l = this.left;
        if (
            (r !== undefined && box.x >= r - CUT_EPSILON_PX) ||
            (l !== undefined && box.x + box.width <= l + CUT_EPSILON_PX)
        ) {
            delete lane.overflowBox;
            delete lane.overflowAnchorId;
            return;
        }
        if (l !== undefined && box.x < l) {
            box.width = box.x + box.width - l;
            box.x = l;
        }
        if (r !== undefined && box.x + box.width > r) box.width = r - box.x;
    }

    private children(
        children: PositionedTrackChild[],
        dropped: Set<string>,
        clipped: Set<string>,
        before: Set<string>,
    ): PositionedTrackChild[] {
        const r = this.x;
        const l = this.left;
        const kept: PositionedTrackChild[] = [];
        for (const child of children) {
            if (child.kind === 'item') {
                const rightEnd = Math.max(child.dateSpan.endX, child.box.x + child.box.width);
                const isBefore = l !== undefined && rightEnd <= l + CUT_EPSILON_PX;
                if ((r !== undefined && child.dateSpan.startX >= r - CUT_EPSILON_PX) || isBefore) {
                    if (child.id) dropped.add(child.id);
                    if (isBefore && child.id) before.add(child.id);
                    this.droppedChildren.push(child);
                    continue;
                }
                const uncut = uncutBar(child);
                const origin = captionOrigin(child);
                if (
                    l !== undefined &&
                    Math.min(child.dateSpan.startX, child.box.x) < l - CUT_EPSILON_PX
                ) {
                    this.clipItemLeft(child, uncut, l, {
                        spillLimitX: Math.min(this.spillLimitX(child), this.rightSpillLimitX),
                        origin,
                        fromX: l,
                        toX: r,
                    });
                }
                if (r !== undefined && rightEnd > r + CUT_EPSILON_PX) {
                    this.clipItem(child, uncut, r, {
                        spillLimitX: this.rightSpillLimitX,
                        origin,
                        fromX: l,
                        toX: r,
                    });
                    if (child.id) clipped.add(child.id);
                }
                if (r !== undefined) this.fitCaption(child);
                kept.push(child);
                continue;
            }
            const containerBefore =
                l !== undefined && child.box.x + child.box.width <= l + CUT_EPSILON_PX;
            if ((r !== undefined && child.box.x >= r - CUT_EPSILON_PX) || containerBefore) {
                dropContainer(child, dropped);
                if (containerBefore) dropContainer(child, before);
                this.droppedChildren.push(child);
                continue;
            }
            child.children = this.children(child.children, dropped, clipped, before);
            if (l !== undefined && child.box.x < l - CUT_EPSILON_PX) {
                this.clipContainerLeft(child, l);
            }
            if (r !== undefined && child.box.x + child.box.width > r + CUT_EPSILON_PX) {
                this.clipContainer(child, r);
                if (child.id) clipped.add(child.id);
            }
            kept.push(child);
        }
        return kept;
    }

    /**
     * Clip a bar that crosses the cutoff: it ends at the cut, or at its last
     * stretch before it, and what the bar placed against its right end (the
     * spill column, an outside chip row, a `before:` glyph) moves with it.
     */
    private clipItem(item: PositionedItem, uncut: CutBar, cutX: number, fit: CaptionCutFit): void {
        const oldRight = item.box.x + item.box.width;
        const oldBarWidth = (item.stretches?.[0] ?? item.box).width;
        item.cutRight = {
            width: uncut.width,
            ...(uncut.stretches ? { stretches: uncut.stretches.map((s) => ({ ...s })) } : {}),
        };
        let newRight = cutX;
        if (item.stretches) {
            const kept = item.stretches
                .filter((s) => s.x < cutX - CUT_EPSILON_PX)
                .map((s) => (s.x + s.width > cutX ? { ...s, width: cutX - s.x } : s));
            // A first stretch inset past the cut (a bar starting on the
            // cutoff's last pixel) leaves the bar empty.
            const last = kept[kept.length - 1];
            newRight = last ? Math.min(cutX, last.x + last.width) : item.box.x;
            // The cut lands inside a break's gap, or on the day a stretch ends
            // ahead of one: the last visible stretch is whole, so it keeps its
            // closed gap edge and the gap's dotted line runs on to the cut
            // (the right-hand mirror of `leadGapFromX`; specs/render-cutoff.md,
            // specs/render-from.md D9).
            if (
                last &&
                kept.length < item.stretches.length &&
                item.stretches[kept.length - 1].x + item.stretches[kept.length - 1].width <=
                    cutX + CUT_EPSILON_PX
            ) {
                item.trailGapToX = cutX;
            }
            if (kept.length >= 2) {
                item.stretches = kept;
            } else {
                // One stretch left: a plain bar, its caption in the bar or
                // spilled right of it.
                delete item.stretches;
                delete item.captionPlacement;
                delete item.pauseTooltips;
            }
        }
        newRight = Math.min(newRight, oldRight);
        item.box.width = Math.max(0, newRight - item.box.x);
        item.dateSpan.endX = Math.min(item.dateSpan.endX, cutX);
        const delta = newRight - oldRight;

        // The spill column and an outside chip row hang off the bar's end.
        if (item.iconSpillX !== null) item.iconSpillX += delta;
        if (item.dotSpillCx !== null) item.dotSpillCx += delta;
        if (item.footnoteSpillStartX !== null) item.footnoteSpillStartX += delta;
        item.decorationsRightX = Math.max(newRight, item.decorationsRightX + delta);
        if (item.chipsOutside) {
            for (const chip of item.labelChips) chip.box.x += delta;
            item.chipsRightX += delta;
        } else {
            // In-bar chips run from the left: one past the overhang budget is
            // left out whole.
            // A chip row the uncut layout kept in the bar keeps clear of the
            // bar's right inset, as it does there.
            const bar = item.stretches?.[0] ?? item.box;
            const chipLimit = Math.min(
                this.captionCapX,
                bar.x + bar.width - ITEM_CAPTION_INSET_X_PX,
            );
            item.labelChips = item.labelChips.filter(
                (chip) => chip.box.x + chip.box.width <= chipLimit + CUT_EPSILON_PX,
            );
            item.chipsRightX = Math.min(
                item.chipsRightX,
                Math.max(newRight, ...item.labelChips.map((c) => c.box.x + c.box.width)),
            );
        }
        // A `before:` glyph is right-aligned in the bar (or spilled past it).
        for (const pin of item.inlineDatePins ?? []) {
            if (pin.side === 'before')
                pin.glyphTopLeft = { ...pin.glyphTopLeft, x: pin.glyphTopLeft.x + delta };
        }
        this.itemOverrun(item, cutX);
        if (
            !item.textSpills &&
            (item.stretches?.[0] ?? item.box).width < oldBarWidth - CUT_EPSILON_PX
        ) {
            refitInBarCaption(item, fit);
        }
    }

    /** The red `before:` tail: clipped, or left out with its label when wholly past. */
    private itemOverrun(item: PositionedItem, cutX: number): void {
        const tail = item.overflowBox;
        if (!tail) return;
        if (tail.x >= cutX - CUT_EPSILON_PX) {
            delete item.overflowBox;
            delete item.overflowLabel;
            return;
        }
        const oldRight = tail.x + tail.width;
        if (oldRight <= cutX) return;
        tail.width = cutX - tail.x;
        const label = item.overflowLabel;
        if (!label) return;
        // The label is centred between its own left bound and the tail's end.
        const left = 2 * label.x - oldRight;
        if (cutX - left <= OVERFLOW_LABEL_MIN_WIDTH_PX) delete item.overflowLabel;
        else item.overflowLabel = { ...label, x: (left + cutX) / 2 };
    }

    /**
     * How far right a sliver's spill column may reach at a left cut: up to the
     * first entity placed on its row to the right of it, less a gap. Rows are
     * not repacked, so a spill past that would run under it (Q1, as decided
     * for m4.23: otherwise the caption stays in the bar, ellipsized).
     */
    private spillLimitX(item: PositionedItem): number {
        const right = item.box.x + item.box.width;
        const top = item.box.y;
        const bottom = top + item.box.height;
        let limit = this.spillEndX + ITEM_DECORATION_SPILL_GAP_PX;
        for (const { child, box } of this.rowNeighbours) {
            if (child === item || box.x < right - CUT_EPSILON_PX) continue;
            if (box.y >= bottom || box.y + box.height <= top) continue;
            limit = Math.min(limit, box.x);
        }
        return limit - ITEM_DECORATION_SPILL_GAP_PX;
    }

    /**
     * Clip a bar that crosses the start bound: it starts at the cut, or at
     * its first stretch after it, and what the bar placed against its left
     * end (the in-bar caption, link tile and `after:` glyph, an in-bar chip
     * row) moves to the visible part. `uncut` is the bar before any cut.
     */
    private clipItemLeft(
        item: PositionedItem,
        uncut: CutBar,
        cutX: number,
        fit: CaptionCutFit,
    ): void {
        this.clipItemLeftBar(item, uncut, cutX, fit);
        fitLeftClippedDecorations(item, fit.spillLimitX);
    }

    private clipItemLeftBar(
        item: PositionedItem,
        uncut: CutBar,
        cutX: number,
        fit: CaptionCutFit,
    ): void {
        const oldX = item.box.x;
        const right = item.box.x + item.box.width;
        const oldBarWidth = (item.stretches?.[0] ?? item.box).width;
        item.cutLeft = {
            x: uncut.x ?? oldX,
            width: uncut.width,
            ...(uncut.stretches ? { stretches: uncut.stretches.map((s) => ({ ...s })) } : {}),
        };
        let newLeft = cutX;
        // A caption in the first gap spills from the first stretch's end:
        // when the cut changes that stretch, its spill column is redone.
        let respill: 'plain' | 'gap' | undefined;
        if (item.stretches) {
            const oldFirst = item.stretches[0];
            const kept = item.stretches
                .filter((s) => s.x + s.width > cutX + CUT_EPSILON_PX)
                .map((s) => (s.x < cutX ? { ...s, x: cutX, width: s.x + s.width - cutX } : s));
            const first = kept[0];
            newLeft = first ? Math.max(cutX, first.x) : right;
            // The cut lands inside a break's gap: its dotted line runs on from
            // the cut to the first stretch that is visible (D9, C6).
            if (first && first.x > cutX + CUT_EPSILON_PX && oldFirst.x < cutX) {
                item.leadGapFromX = cutX;
            }
            if (kept.length >= 2) {
                item.stretches = kept;
                const firstChanged = kept[0].x !== oldFirst.x || kept[0].width !== oldFirst.width;
                if (item.captionPlacement === 'gap' && firstChanged) respill = 'gap';
            } else {
                delete item.stretches;
                delete item.captionPlacement;
                delete item.pauseTooltips;
                respill = 'plain';
            }
        }
        newLeft = Math.min(Math.max(newLeft, oldX), right);
        item.box.x = newLeft;
        item.box.width = right - newLeft;
        item.dateSpan.startX = Math.max(item.dateSpan.startX, cutX);
        const delta = newLeft - oldX;

        // An `after:` glyph sits at the bar's left: in the bar it moves with
        // it; spilled left of it, it goes with the hidden part.
        if (item.inlineDatePins) {
            const pins = item.inlineDatePins
                .filter((p) => !(p.side === 'after' && p.spilled && p.glyphTopLeft.x < cutX))
                .map((p) =>
                    p.side === 'after' && !p.spilled
                        ? { ...p, glyphTopLeft: { ...p.glyphTopLeft, x: p.glyphTopLeft.x + delta } }
                        : p,
                );
            if (pins.length > 0) item.inlineDatePins = pins;
            else delete item.inlineDatePins;
        }
        if (!item.chipsOutside && item.labelChips.length > 0) {
            // In-bar chips run from the caption inset: they move with the
            // bar's start, and one that no longer fits is left out whole.
            const bar = item.stretches?.[0] ?? item.box;
            const limit = bar.x + bar.width - ITEM_CAPTION_INSET_X_PX;
            item.labelChips = item.labelChips
                .map((chip) => ({ ...chip, box: { ...chip.box, x: chip.box.x + delta } }))
                .filter((chip) => chip.box.x + chip.box.width <= limit + CUT_EPSILON_PX);
            item.chipsRightX = Math.max(
                newLeft,
                ...item.labelChips.map((c) => c.box.x + c.box.width),
            );
        }
        this.itemOverrunLeft(item, cutX);
        const spilled =
            item.textSpills ||
            item.dotSpills ||
            item.iconSpills ||
            item.footnoteSpillStartX !== null;
        if (respill === 'plain' && spilled) {
            recaptionPlainBar(item, fit);
            return;
        }
        if (respill === 'gap' && spilled && item.stretches) {
            // The column keeps its parts and moves with the first stretch's end.
            const firstRight = item.stretches[0].x + item.stretches[0].width;
            const columnLeft = spillColumnLeftX(item);
            const delta = firstRight + ITEM_CAPTION_SPILL_GAP_PX - columnLeft;
            if (item.iconSpillX !== null) item.iconSpillX += delta;
            if (item.dotSpillCx !== null) item.dotSpillCx += delta;
            if (item.footnoteSpillStartX !== null) item.footnoteSpillStartX += delta;
            item.decorationsRightX = Math.max(
                item.box.x + item.box.width,
                item.decorationsRightX + delta,
            );
            return;
        }
        if (
            !item.textSpills &&
            (item.stretches?.[0] ?? item.box).width < oldBarWidth - CUT_EPSILON_PX
        ) {
            refitInBarCaption(item, fit);
        }
    }

    /** The red `before:` tail at the start bound: clipped, or left out when wholly before it. */
    private itemOverrunLeft(item: PositionedItem, cutX: number): void {
        const tail = item.overflowBox;
        if (!tail) return;
        const tailRight = tail.x + tail.width;
        if (tailRight <= cutX + CUT_EPSILON_PX) {
            delete item.overflowBox;
            delete item.overflowLabel;
            return;
        }
        if (tail.x >= cutX) return;
        const label = item.overflowLabel;
        // The label is centred between its own left bound and the tail's end.
        const labelLeft = label ? 2 * label.x - tailRight : tailRight;
        tail.width = tailRight - cutX;
        tail.x = cutX;
        if (!label || labelLeft >= cutX) return;
        if (tailRight - cutX <= OVERFLOW_LABEL_MIN_WIDTH_PX) delete item.overflowLabel;
        else item.overflowLabel = { ...label, x: (cutX + tailRight) / 2 };
    }

    /**
     * A group or parallel that crosses the start bound: its box starts at
     * the cut, open on the left, and its header (title, `after:` glyph)
     * starts there with it; an overrun that started before the cut is
     * clipped to it.
     */
    private clipContainerLeft(c: PositionedGroup | PositionedParallel, cutX: number): void {
        const delta = cutX - c.box.x;
        c.box.width -= delta;
        c.box.x = cutX;
        c.cutLeft = true;
        for (const pin of c.inlineDatePins ?? []) {
            if (pin.side === 'after')
                pin.glyphTopLeft = { ...pin.glyphTopLeft, x: pin.glyphTopLeft.x + delta };
        }
        if (c.overrun) {
            if (c.overrun.x < cutX) c.overrun.x = cutX;
            const caption = c.overrun.caption;
            if (caption) {
                const textWidth = estimateTextWidth(
                    caption.text,
                    CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX,
                );
                if (caption.rightX - textWidth < c.box.x) delete c.overrun.caption;
            }
        }
    }

    /**
     * A group or parallel that crosses the cutoff: its box ends at the cut,
     * open on the right, and the right-aligned slots of its header (the
     * footnote run, the `before:` glyph, the overrun caption) move left with
     * it; its overrun goes when it starts past the cut.
     */
    private clipContainer(c: PositionedGroup | PositionedParallel, cutX: number): void {
        const oldRight = c.box.x + c.box.width;
        const delta = cutX - oldRight;
        c.box.width = cutX - c.box.x;
        c.cutRight = true;
        if (c.headerFootnotes) c.headerFootnotes.rightX += delta;
        for (const pin of c.inlineDatePins ?? []) {
            if (pin.side === 'before')
                pin.glyphTopLeft = { ...pin.glyphTopLeft, x: pin.glyphTopLeft.x + delta };
        }
        if (c.overrun) {
            if (c.overrun.x >= cutX - CUT_EPSILON_PX) {
                delete c.overrun;
            } else if (c.overrun.caption) {
                const caption = { ...c.overrun.caption, rightX: c.overrun.caption.rightX + delta };
                const textWidth = estimateTextWidth(
                    caption.text,
                    CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX,
                );
                if (caption.rightX - textWidth < c.box.x) delete c.overrun.caption;
                else c.overrun.caption = caption;
            }
        }
    }

    /**
     * A spilled caption may overhang the cut by `CAPTION_OVERHANG_BUDGET_PX`
     * (the canvas grows, the axis doesn't), whole, with what trails it. One
     * that would run past that is sliced by the cut line instead
     * (`captionCut`): drawn where the uncut render draws it, clipped at the
     * cut, never ellipsized (specs/render-from.md D12).
     */
    private fitCaption(item: PositionedItem): void {
        if (!item.textSpills) return;
        if (item.decorationsRightX <= this.captionCapX + CUT_EPSILON_PX) return;
        item.captionCut = {
            ...item.captionCut,
            ...(this.left !== undefined ? { fromX: this.left } : {}),
            toX: this.x,
        };
        // What the cut slices off takes no room: the canvas stops at the cut.
        item.decorationsRightX = Math.max(
            item.box.x + item.box.width,
            Math.min(item.decorationsRightX, this.x ?? item.decorationsRightX),
        );
    }
}

/** A deep copy of plain model data (objects, arrays, dates). */
function deepCopy<T>(value: T): T {
    if (value instanceof Date) return new Date(value.getTime()) as T;
    if (Array.isArray(value)) return value.map((v) => deepCopy(v)) as T;
    if (value !== null && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) out[k] = deepCopy(v);
        return out as T;
    }
    return value;
}

/** Leave out a group or parallel past the cut, with everything in it. */
function dropContainer(c: PositionedGroup | PositionedParallel, dropped: Set<string>): void {
    if (c.id) dropped.add(c.id);
    for (const child of c.children) {
        if (child.kind === 'item') {
            if (child.id) dropped.add(child.id);
        } else {
            dropContainer(child, dropped);
        }
    }
}

/**
 * Refit the in-bar caption of a clipped bar to the bar's visible width, by
 * the same fit placement used (`measureItemCaption`: same metrics, wrap and
 * line limit). Rows are not repacked and the bar keeps its height, so a
 * refit never has more lines than the bar had. A caption that fits is shown
 * whole: in the visible part, which for a left cut starts at the cut. One
 * that does not fit leaves the bar the way a short bar's does, when the row
 * has room right of the bar (`spillCutCaption`, within `fit.spillLimitX`),
 * and otherwise stays where the uncut render draws it and is sliced by the
 * cut line (`sliceCaption`). Never an ellipsis (specs/render-from.md D12).
 * The meta line is never wrapped or truncated, as in the uncut layout, and
 * the chips are dealt with by `clipItem`.
 */
function refitInBarCaption(item: PositionedItem, fit: CaptionCutFit): void {
    const oldLines = item.titleLines ?? [item.title];
    const bar = item.stretches?.[0] ?? item.box;
    const width = bar.width;
    const lead = entityIconLeadPx(item.icon, ITEM_TITLE_ICON_SIZE_PX);
    const hasLinkIcon = !!item.linkIcon && item.linkIcon !== 'none';
    const hasAfterGlyph = item.inlineDatePins?.some((p) => p.side === 'after') ?? false;
    const hasBeforeGlyph = item.inlineDatePins?.some((p) => p.side === 'before') ?? false;
    const hasStatusDot = !item.statusHidden;
    // The run stays where placement put it: in the bar unless it spilled.
    const run = itemFootnoteRun({
        numbers: item.footnoteIndicators,
        barWidth: width,
        hasLinkIcon: hasLinkIcon && !item.iconSpills,
        hasAfterGlyph,
        hasBeforeGlyph,
        hasStatusDot,
    });
    const footnoteRun = run && { ...run, spills: item.footnoteSpillStartX !== null };
    const reserve = itemTitleFirstLineRightReservePx({
        barWidth: width,
        footnoteRun,
        hasBeforeGlyph,
        hasStatusDot,
    });
    const measured = measureItemCaption({
        title: item.title,
        visualWidth: width,
        hasLinkIcon: hasLinkIcon && !item.iconSpills,
        hasAfterGlyph,
        titleLeadPx: lead,
        titleFirstLineRightReservePx: reserve,
    });
    // The inner width the lines after the first may use; the first stays clear of the cluster.
    const inner = Math.max(0, width - measured.leftInset - TEXT_INSET_PX);
    const first = Math.max(0, width - measured.leftInset - reserve);
    const refit = resolveCaptionTitleLines(item.title, measured.fit, false);
    let lines: string[] | undefined;
    if (!measured.fit.textSpills && refit.length <= oldLines.length) {
        lines = refit;
    } else {
        // The fit says no, but a rewrap into the lines the bar had can still hold it whole.
        const explicit = titleBreakLines(item.title);
        const src =
            (explicit && explicit.length >= 2) || oldLines[0] === ''
                ? oldLines
                : wrapText(item.title, inner, ITEM_CAPTION_TITLE_FONT_SIZE_PX, first - lead);
        const holds =
            src.length <= oldLines.length &&
            src.every(
                (line, n) =>
                    ellipsizeToWidth(
                        line,
                        n === 0 ? first - lead : inner,
                        ITEM_CAPTION_TITLE_FONT_SIZE_PX,
                    ) === line,
            );
        if (holds) lines = src;
    }
    if (lines) {
        delete item.captionCut;
        if (lines.length === oldLines.length && lines.every((line, n) => line === oldLines[n])) {
            return;
        }
        item.titleLines = lines;
        return;
    }
    if (!item.stretches && spillCutCaption(item, false, fit.spillLimitX)) {
        delete item.captionCut;
        return;
    }
    sliceCaption(item, fit);
}

/**
 * A caption with no room in the visible part or beside it: it stays where
 * the uncut render draws it, whole in the file, and the cut line slices it
 * (`PositionedItem.captionCut`), as a paper cutter would.
 */
function sliceCaption(item: PositionedItem, fit: CaptionCutFit): void {
    if (fit.origin.lines) item.titleLines = [...fit.origin.lines];
    else delete item.titleLines;
    if (fit.origin.truncated) item.titleTruncated = true;
    else delete item.titleTruncated;
    item.captionCut = {
        textX: fit.origin.x,
        ...(fit.fromX !== undefined ? { fromX: fit.fromX } : {}),
        ...(fit.toX !== undefined ? { toX: fit.toX } : {}),
    };
}

/**
 * A sliver at a cut (specs/render-from.md Q1): the visible part of a clipped
 * bar is narrower than its caption needs, so the caption leaves the bar the
 * way a short bar's does, into a spill column right of the visible part,
 * with the decorations the bar can no longer hold (the link tile, the
 * footnote run, the status dot), laid out by placement's own
 * `layoutSpillCluster`. On a right cut that column runs past the cut line,
 * within the overhang budget (`spillLimitX`). The renderer draws it as any
 * spilled caption (`textSpills`).
 */
function spillCutCaption(
    item: PositionedItem,
    fresh = false,
    spillLimitX = Number.POSITIVE_INFINITY,
): boolean {
    const width = item.box.width;
    const barRightX = item.box.x + width;
    const lead = entityIconLeadPx(item.icon, ITEM_TITLE_ICON_SIZE_PX);
    const hasStatusDot = !item.statusHidden;
    const hasLinkIcon = !!item.linkIcon && item.linkIcon !== 'none';
    const iconSpills =
        hasLinkIcon && ((!fresh && item.iconSpills) || itemLinkIconSpills(width, hasStatusDot));
    const lines = resolveCaptionTitleLines(
        item.title,
        { textSpills: true, titleLines: [item.title] },
        true,
    );
    const captionWidth = Math.max(estimateItemTitleWidth(lines, lead), itemMetaWidth(item));
    const run = itemFootnoteRun({
        numbers: item.footnoteIndicators,
        barWidth: width,
        hasLinkIcon: hasLinkIcon && !iconSpills,
        hasAfterGlyph: item.inlineDatePins?.some((p) => p.side === 'after') ?? false,
        hasBeforeGlyph: item.inlineDatePins?.some((p) => p.side === 'before') ?? false,
        hasStatusDot,
    });
    const footnoteSpills =
        run !== undefined && ((!fresh && item.footnoteSpillStartX !== null) || run.spills);
    const dotSpills =
        hasStatusDot && ((!fresh && item.dotSpills) || width < MIN_BAR_WIDTH_FOR_DOT_PX);
    const spill = layoutSpillCluster({
        barRightX,
        iconSpills,
        captionWidth,
        footnoteWidth: footnoteSpills && run ? run.width : 0,
        dotSpills,
    });
    // At a left cut the column must clear the next entity on the row.
    if (spill.rightX > spillLimitX + CUT_EPSILON_PX) return false;
    item.textSpills = true;
    item.iconSpills = iconSpills;
    item.dotSpills = dotSpills;
    item.footnoteSpills = footnoteSpills;
    item.iconSpillX = spill.iconSpillX;
    item.footnoteSpillStartX = spill.footnoteSpillStartX;
    item.dotSpillCx = spill.dotSpillCx;
    item.decorationsRightX = Math.max(barRightX, spill.rightX);
    item.titleLines = lines;
    delete item.titleTruncated;
    delete item.captionCut;
    return true;
}

/**
 * A gapped bar the left cut turned into a plain one (its first stretches
 * dropped): its caption and decorations, which spilled from the first
 * stretch's end, are decided again for the visible bar, as placement decides
 * a plain bar's. The caption goes in the bar when it fits there in no more
 * lines than it had (rows are not repacked); otherwise it spills right of
 * the bar, with what the bar can't hold (`spillCutCaption`).
 */
function recaptionPlainBar(item: PositionedItem, fit: CaptionCutFit): void {
    const spillLimitX = fit.spillLimitX;
    const width = item.box.width;
    const lead = entityIconLeadPx(item.icon, ITEM_TITLE_ICON_SIZE_PX);
    const hasStatusDot = !item.statusHidden;
    const hasLinkIcon = !!item.linkIcon && item.linkIcon !== 'none';
    const iconSpills = hasLinkIcon && itemLinkIconSpills(width, hasStatusDot);
    const dotSpills = hasStatusDot && width < MIN_BAR_WIDTH_FOR_DOT_PX;
    const hasAfterGlyph = item.inlineDatePins?.some((p) => p.side === 'after') ?? false;
    const hasBeforeGlyph = item.inlineDatePins?.some((p) => p.side === 'before') ?? false;
    const run = itemFootnoteRun({
        numbers: item.footnoteIndicators,
        barWidth: width,
        hasLinkIcon: hasLinkIcon && !iconSpills,
        hasAfterGlyph,
        hasBeforeGlyph,
        hasStatusDot,
    });
    const measured = measureItemCaption({
        title: item.title,
        visualWidth: width,
        hasLinkIcon: hasLinkIcon && !iconSpills,
        hasAfterGlyph,
        titleLeadPx: lead,
        titleFirstLineRightReservePx: itemTitleFirstLineRightReservePx({
            barWidth: width,
            footnoteRun: run,
            hasBeforeGlyph,
            hasStatusDot,
        }),
    });
    const lines = resolveCaptionTitleLines(item.title, measured.fit, iconSpills);
    const oldLines = item.titleLines ?? [item.title];
    if (measured.fit.textSpills || iconSpills || lines.length > oldLines.length) {
        if (spillCutCaption(item, true, spillLimitX)) return;
        // No room on the row: everything stays in the bar, the caption
        // fitted to it or sliced by the cut.
        keepInBar(item);
        item.titleLines = oldLines;
        refitInBarCaption(item, { ...fit, spillLimitX: Number.NEGATIVE_INFINITY });
        return;
    }
    const footnoteSpills = run?.spills ?? false;
    const spill = layoutSpillCluster({
        barRightX: item.box.x + width,
        iconSpills: false,
        captionWidth: null,
        footnoteWidth: footnoteSpills && run ? run.width : 0,
        dotSpills,
    });
    if (spill.rightX > spillLimitX + CUT_EPSILON_PX) {
        // A dot or footnote run spilled from a narrow bar would run under
        // the next entity on the row: they stay in the bar.
        keepInBar(item);
        item.titleLines = lines;
        delete item.titleTruncated;
        return;
    }
    item.textSpills = false;
    item.iconSpills = false;
    item.dotSpills = dotSpills;
    item.footnoteSpills = footnoteSpills;
    item.iconSpillX = null;
    item.footnoteSpillStartX = spill.footnoteSpillStartX;
    item.dotSpillCx = spill.dotSpillCx;
    item.decorationsRightX = Math.max(item.box.x + width, spill.rightX);
    item.titleLines = lines;
    delete item.titleTruncated;
}

/**
 * The status dot and footnote run of a bar the left cut narrowed. In the
 * bar both sit at its right end, inset from it, so on
 * a visible part narrower than they need they would be drawn across the cut
 * line, or before it. They spill right of the bar, as an uncut bar that
 * narrow spills them, when the row has room (`spillLimitX`); otherwise the
 * dot is left out (`statusHidden`) and the footnote run stays in the bar.
 */
function fitLeftClippedDecorations(item: PositionedItem, spillLimitX: number): void {
    const width = item.box.width;
    const hasStatusDot = !item.statusHidden;
    const hasLinkIcon = !!item.linkIcon && item.linkIcon !== 'none';
    const dotNeeds = hasStatusDot && !item.dotSpills && width < MIN_BAR_WIDTH_FOR_DOT_PX;
    const run = itemFootnoteRun({
        numbers: item.footnoteIndicators,
        barWidth: width,
        hasLinkIcon: hasLinkIcon && !item.iconSpills,
        hasAfterGlyph: item.inlineDatePins?.some((p) => p.side === 'after') ?? false,
        hasBeforeGlyph: item.inlineDatePins?.some((p) => p.side === 'before') ?? false,
        hasStatusDot,
    });
    const footnoteNeeds = run !== undefined && item.footnoteSpillStartX === null && run.spills;
    if (!dotNeeds && !footnoteNeeds) return;
    const dotSpills = item.dotSpills || dotNeeds;
    const footnoteSpills = item.footnoteSpillStartX !== null || footnoteNeeds;
    const barRightX = item.box.x + width;
    // A caption already spilled keeps its place at the head of the column.
    const lead = entityIconLeadPx(item.icon, ITEM_TITLE_ICON_SIZE_PX);
    const captionWidth = item.textSpills
        ? Math.max(
              estimateItemTitleWidth(item.titleLines ?? [item.title], lead),
              itemMetaWidth(item),
          )
        : null;
    const spill = layoutSpillCluster({
        barRightX,
        iconSpills: item.iconSpills,
        captionWidth,
        footnoteWidth: footnoteSpills && run ? run.width : 0,
        dotSpills,
    });
    if (spill.rightX <= spillLimitX + CUT_EPSILON_PX) {
        item.dotSpills = dotSpills;
        item.footnoteSpills = footnoteSpills;
        item.iconSpillX = spill.iconSpillX;
        item.footnoteSpillStartX = spill.footnoteSpillStartX;
        item.dotSpillCx = spill.dotSpillCx;
        item.decorationsRightX = Math.max(barRightX, spill.rightX);
        return;
    }
    if (dotNeeds) item.statusHidden = true;
}

/** Every part of an item in its bar: nothing in a spill column. */
function keepInBar(item: PositionedItem): void {
    item.textSpills = false;
    item.iconSpills = false;
    item.dotSpills = false;
    item.footnoteSpills = false;
    item.iconSpillX = null;
    item.footnoteSpillStartX = null;
    item.dotSpillCx = null;
    item.decorationsRightX = item.box.x + item.box.width;
}

/** The track children of `lane` (its nested lanes' too), with their boxes as placed. */
function laneNeighbours(
    lane: PositionedSwimlane,
): Array<{ child: PositionedTrackChild; box: BoundingBox }> {
    const out: Array<{ child: PositionedTrackChild; box: BoundingBox }> = [];
    const walk = (list: PositionedTrackChild[]): void => {
        for (const child of list) {
            out.push({ child, box: { ...child.box } });
            if (child.kind !== 'item') walk(child.children);
        }
    };
    walk(lane.children);
    for (const nested of lane.nested) out.push(...laneNeighbours(nested));
    return out;
}

/** Where an item's spill column starts: its first part's left edge. */
function spillColumnLeftX(item: PositionedItem): number {
    const parts = [
        item.iconSpillX,
        item.textSpills ? itemCaptionLeftX(item) : null,
        item.footnoteSpillStartX,
        item.dotSpillCx !== null ? item.dotSpillCx - ITEM_STATUS_DOT_RADIUS_PX : null,
    ].filter((x): x is number => x !== null);
    return parts.length > 0 ? Math.min(...parts) : item.decorationsRightX;
}

/**
 * Where an item's caption starts, as the renderer places it: past the
 * bar's end (or its first stretch's, for a caption in the first gap) and a
 * spilled link tile when it spills, else at the bar's inset.
 */
function itemCaptionLeftX(item: PositionedItem): number {
    if (item.textSpills) {
        const bar =
            item.captionPlacement === 'gap' && item.stretches ? item.stretches[0] : item.box;
        let x = bar.x + bar.width + ITEM_CAPTION_SPILL_GAP_PX;
        if (item.iconSpills) x += ITEM_LINK_ICON_TILE_SIZE_PX + ITEM_DECORATION_SPILL_GAP_PX;
        return x;
    }
    const hasLink = !!item.linkIcon && item.linkIcon !== 'none' && !item.iconSpills;
    const afterPin = item.inlineDatePins?.some((p) => p.side === 'after' && !p.spilled);
    const bar = item.stretches ? item.stretches[0] : item.box;
    return (
        item.box.x +
        (afterPin
            ? itemCaptionInsetX(hasLink, { barWidth: bar.width })
            : itemCaptionInsetX(hasLink))
    );
}

/** The meta line's width as the item measure sizes it: text, capacity suffix, styled runs. */
function itemMetaWidth(item: PositionedItem): number {
    const textWidth = item.metaText
        ? estimateTextWidth(item.metaText, ITEM_CAPTION_META_FONT_SIZE_PX)
        : 0;
    let capacityWidth = 0;
    if (item.capacity) {
        const separatorPx =
            item.capacity.iconDxTerms !== undefined
                ? ITEM_CAPTION_META_FONT_SIZE_PX * META_SUFFIX_DX_EM
                : estimateTextWidth(' ', ITEM_CAPTION_META_FONT_SIZE_PX);
        capacityWidth =
            (item.metaText !== undefined ? separatorPx : 0) +
            estimateCapacitySuffixWidth(
                item.capacity.text,
                item.capacity.icon,
                ITEM_CAPTION_META_FONT_SIZE_PX,
            );
    }
    return textWidth + capacityWidth + metaRunsExtraWidth(item.metaRuns);
}

/** The rightmost x a kept lane paints: bars, spills, chips, container headers and in-bar captions. */
function lanePaintedRightX(lane: PositionedSwimlane): number {
    let rightX = 0;
    const visit = (children: PositionedTrackChild[]): void => {
        for (const child of children) {
            rightX = Math.max(rightX, trackChildPaintedRightX(child));
            if (child.kind === 'item') {
                if (child.cutRight && !child.textSpills) {
                    // An in-bar caption the clip left overhanging, and in-bar chips.
                    const lead = entityIconLeadPx(child.icon, ITEM_TITLE_ICON_SIZE_PX);
                    const width = Math.max(
                        estimateItemTitleWidth(child.titleLines ?? [child.title], lead),
                        itemMetaWidth(child),
                    );
                    rightX = Math.max(rightX, itemCaptionLeftX(child) + width);
                }
                for (const chip of child.labelChips) {
                    rightX = Math.max(rightX, chip.box.x + chip.box.width);
                }
            } else {
                visit(child.children);
            }
        }
    };
    visit(lane.children);
    for (const nested of lane.nested) rightX = Math.max(rightX, lanePaintedRightX(nested));
    return rightX;
}

/**
 * Whether to keep the dated anchor or milestone `id` of `decls`: dated on or
 * before the cutoff (a date past it can share the cut's x, a hidden weekend
 * day after a Friday cutoff, so the date decides). Records a left-out one.
 */
function keepDatedMarker(
    id: string | undefined,
    decls: ReadonlyMap<string, { properties: Parameters<typeof propValue>[0] }> | undefined,
    cut: CutPlan,
    dropped: Set<string>,
): boolean {
    if (id === undefined) return true;
    const date = parseIsoDate(propValue(decls?.get(id)?.properties ?? [], 'date'));
    if (!date) return true;
    // On the start bound's side the axis's first day decides: a hidden
    // weekend day before a Monday start has no day of its own to draw on.
    const outside =
        (cut.right !== undefined && date > cut.right.until) ||
        (cut.left !== undefined && date < cut.left.startDate);
    if (!outside) return true;
    dropped.add(id);
    return false;
}

/** Whether to keep an after-only milestone at `x`: inside the cut lines. */
function keepPoint(x: number, id: string | undefined, cut: CutPlan, dropped: Set<string>): boolean {
    if (insideX(x, cut)) return true;
    if (id !== undefined) dropped.add(id);
    return false;
}

function cutPredecessorPoints(a: PositionedAnchor, cut: CutPlan): void {
    a.predecessorPoints = a.predecessorPoints.filter((p) => insideX(p.x, cut));
}

/**
 * A region milestone kept: its slack arrows outside the window go, and a
 * slipped diamond past the right cut too, its label moving back with it to
 * the planned diamond.
 */
function cutPositionedMilestone(m: PositionedMilestone, cut: CutPlan): void {
    const cutX = cut.right?.x;
    if (cutX !== undefined && m.slip && m.slip.x > cutX + CUT_EPSILON_PX) {
        const back = m.center.x - m.slip.x;
        delete m.slip;
        m.labelBox = { ...m.labelBox, x: m.labelBox.x + back };
    }
    if (m.slackArrows) {
        const arrows = m.slackArrows.filter((a) => insideX(a.x, cut));
        if (arrows.length > 0) m.slackArrows = arrows;
        else delete m.slackArrows;
    }
}

function setOrDelete<K extends 'anchors' | 'milestones' | 'edges'>(
    target: {
        anchors?: PositionedAnchor[];
        milestones?: PositionedMilestone[];
        edges?: PositionedDependencyEdge[];
    },
    key: K,
    value: NonNullable<(typeof target)[K]>,
): void {
    if (value.length > 0) target[key] = value;
    else delete target[key];
}

// ---- Part b: what finalize built ------------------------------------------

/**
 * The cut's second step, after the footnote panel: the waves left out
 * outside the window and clipped across a bound (columns, strip boxes,
 * boundaries, crossings), the anchors dated outside it, the dependency
 * edges cut at the bounds (`cutEdges`), isolated region boxes ended at the
 * right cut and started at the left one, and the footnote entries whose
 * every host was left out (the others keep their numbers). The uncut
 * waves' insights are taken first.
 */
export function cutModel(fx: FinalizeContext): boolean {
    const cut = fx.cut;
    if (!cut) return false;
    const { draft, resolved, chart } = fx;
    const r = cut.right?.x;
    const l = cut.left?.x;
    collectWaveInsightData(
        chart.waveSolve,
        draft.waves?.waves ?? [],
        cut.insightMilestones,
        cut.insights,
    );

    const built = draft.waves;
    if (built) {
        built.waves = built.waves.filter((w) => {
            const inside =
                (r === undefined || w.startX < r - CUT_EPSILON_PX) &&
                (l === undefined || w.endX > l + CUT_EPSILON_PX);
            if (!inside) cut.dropped.main.add(w.id);
            return inside;
        });
        for (const w of built.waves) {
            if (w.empty) continue;
            if (r !== undefined && w.endX > r + CUT_EPSILON_PX) {
                w.columnBox.width = r - w.columnBox.x;
                w.strip.box.width = r - w.strip.box.x;
                w.cutRight = true;
            }
            if (l !== undefined && w.startX < l - CUT_EPSILON_PX) {
                for (const box of [w.columnBox, w.strip.box]) {
                    if (box.x >= l) continue;
                    box.width = box.x + box.width - l;
                    box.x = l;
                }
                w.cutLeft = true;
            }
        }
        built.boundaries = built.boundaries.filter(
            (b) =>
                (r === undefined || b.x < r - WAVE_EDGE_TOLERANCE_PX) &&
                (l === undefined || b.x > l + WAVE_EDGE_TOLERANCE_PX),
        );
        const crossingInside = (c: { x: number }): boolean =>
            (r === undefined || c.x < r - CUT_EPSILON_PX) &&
            (l === undefined || c.x > l + CUT_EPSILON_PX);
        built.crossings = built.crossings.filter(crossingInside);
        for (const inc of chart.includes) {
            if (!inc.waveCrossings) continue;
            const kept = inc.waveCrossings.filter(crossingInside);
            if (kept.length > 0) inc.waveCrossings = kept;
            else delete inc.waveCrossings;
        }
    }

    const anchors = draft.anchors ?? [];
    draft.anchors = anchors.filter((a) =>
        keepDatedMarker(a.id, resolved.content.anchors, cut, cut.dropped.main),
    );
    for (const a of draft.anchors) cutPredecessorPoints(a, cut);

    draft.edges = cutEdges(draft.edges ?? [], cut, cut.clipped.main, cut.droppedBefore.main);
    chart.includes.forEach((inc, i) => {
        if (inc.edges) {
            setOrDelete(
                inc,
                'edges',
                cutEdges(inc.edges, cut, cut.clipped.regions[i], cut.droppedBefore.regions[i]),
            );
        }
        if (r !== undefined && inc.box.x + inc.box.width > r + CUT_EPSILON_PX) {
            inc.box.width = Math.max(0, r - inc.box.x);
            inc.cutRight = true;
        }
        if (inc.cutRight) {
            const regionRightX = inc.box.x + inc.box.width;
            for (const lane of inc.nestedSwimlanes) lane.box.width = regionRightX - lane.box.x;
        }
    });

    cutFootnotes(fx, cut);
    return true;
}

/**
 * The edges kept at the cut. At the right bound an edge whose source is at
 * or past it, or ends past it (`clipped`, a bar or container the right cut
 * clipped), is left out; one that crosses it ends there, a stub with no
 * head. At the left bound an edge whose target the left cut left out
 * (`dropped`, `CutPlan.droppedBefore`) or that ends before it is left out; one from before it enters at the cut on its
 * uncut route, keeping its head.
 */
export function cutEdges(
    edges: PositionedDependencyEdge[],
    cut: CutPlan,
    clipped: ReadonlySet<string> = new Set(),
    dropped: ReadonlySet<string> = new Set(),
): PositionedDependencyEdge[] {
    const out: PositionedDependencyEdge[] = [];
    const leftX = cut.left?.x;
    const cutX = cut.right?.x;
    for (const edge of edges) {
        if (leftX !== undefined) {
            if (dropped.has(edge.toId)) continue;
            const pts = edge.waypoints;
            const last = pts[pts.length - 1];
            if (!last || last.x <= leftX + CUT_EPSILON_PX) continue;
            // From the last point before the cut, the edge enters at it.
            let k = -1;
            for (let i = 0; i < pts.length; i++) {
                if (pts[i].x < leftX - CUT_EPSILON_PX) k = i;
            }
            if (k >= 0) {
                const a = pts[k];
                const b = pts[k + 1];
                const t = (leftX - a.x) / (b.x - a.x);
                edge.waypoints = [{ x: leftX, y: a.y + (b.y - a.y) * t }, ...pts.slice(k + 1)];
            }
        }
        if (cutX !== undefined) {
            const pts = edge.waypoints;
            if (clipped.has(edge.fromId)) continue;
            if (pts.length === 0 || pts[0].x >= cutX - CUT_EPSILON_PX) continue;
            const kept = [pts[0]];
            let crosses = false;
            for (let i = 1; i < pts.length; i++) {
                const a = pts[i - 1];
                const b = pts[i];
                if (b.x <= cutX + CUT_EPSILON_PX) {
                    kept.push(b);
                    continue;
                }
                const t = (cutX - a.x) / (b.x - a.x);
                kept.push({ x: cutX, y: a.y + (b.y - a.y) * t });
                crosses = true;
                break;
            }
            if (crosses) {
                edge.waypoints = kept;
                edge.head = 'none';
            }
        }
        out.push(edge);
    }
    return out;
}

/**
 * Leave out the footnote entries whose every host the cut left out; the
 * others keep their numbers, so two views of one file agree. The panel is
 * rebuilt only when an entry goes.
 */
function cutFootnotes(fx: FinalizeContext, cut: CutPlan): void {
    const { resolved, chart } = fx;
    const keep = (
        footnotes: Map<string, FootnoteDeclaration>,
        dropped: Set<string> | undefined,
    ): Map<string, FootnoteDeclaration> => {
        const out = new Map<string, FootnoteDeclaration>();
        for (const [id, f] of footnotes) {
            const hosts = propValues(f.properties, 'on');
            if (dropped && hosts.length > 0 && hosts.every((h) => dropped.has(h))) continue;
            out.set(id, f);
        }
        return out;
    };
    const main = keep(resolved.content.footnotes, cut.dropped.main);
    let changed = main.size !== resolved.content.footnotes.size;
    const regions = resolved.content.isolatedRegions.flatMap((region, i) => {
        const regionCtx = chart.regionContexts[i];
        const inc = chart.includes[i];
        if (!regionCtx || !inc) return [];
        const footnotes = keep(region.content.footnotes, cut.dropped.regions[i]);
        if (footnotes.size !== region.content.footnotes.size) changed = true;
        return [{ title: inc.label, footnotes, ctx: regionCtx }];
    });
    if (!changed) return;
    fx.draft.footnotes = buildFootnotePanel(
        main,
        fx.ctx,
        fx.chartY.bottom,
        fx.canvas.final,
        regions,
    );
}

/**
 * The lanes and regions the dependency edges route around under a cut: the
 * uncut ones (`CutPlan.routing`), with the widths f4 gave the kept ones (a
 * lane band spans the canvas, a region is fitted to it), so the routes left
 * of the cut are the uncut render's. Under a left cut the lanes and regions
 * reach left by the start bound's shift, as they do in the uncut render,
 * which placement translated left by it.
 */
export function routingLanes(
    fx: FinalizeContext,
    cut: CutPlan,
): { swimlanes: PositionedSwimlane[]; includes: PositionedIncludeRegion[] } {
    const routing = cut.routing;
    if (!routing) return { swimlanes: fx.chart.swimlanes, includes: fx.chart.includes };
    const shift = cut.left ? fx.measured.axis.shiftX : 0;
    const widths = (uncut: PositionedSwimlane[], kept: PositionedSwimlane[]): void => {
        uncut.forEach((lane, i) => {
            const k = kept[i];
            if (!k) return;
            lane.box.x = k.box.x - shift;
            lane.box.width = k.box.width + shift;
            widths(lane.nested, k.nested);
        });
    };
    widths(routing.swimlanes, fx.chart.swimlanes);
    routing.includes.forEach((inc, i) => {
        const k = fx.chart.includes[i];
        if (!k) return;
        inc.box = { ...k.box, x: k.box.x - shift, width: k.box.width + shift };
        widths(inc.nestedSwimlanes, k.nestedSwimlanes);
    });
    return routing;
}

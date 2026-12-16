// The cut (specs/render-cutoff.md): a render stopped at a date. The whole
// roadmap is scheduled and placed on its natural window, so every date stays
// true and two cuts of one file line up row for row; the cut then leaves out
// what lies wholly past the cutoff and clips what crosses it, flagging each
// clipped entity `cutRight`. Rows are not repacked.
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
// falls before the end the uncut axis would have. Otherwise the model is the
// uncut one, byte for byte.

import type { FootnoteDeclaration } from '@nowline/core';
import { CAPTION_OVERHANG_BUDGET_PX } from '../axis-columns.js';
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
    ITEM_TITLE_ICON_SIZE_PX,
    itemCaptionInsetX,
    itemFootnoteRun,
    itemTitleFirstLineRightReservePx,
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
import type {
    PositionedAnchor,
    PositionedDependencyEdge,
    PositionedGroup,
    PositionedIncludeRegion,
    PositionedItem,
    PositionedMilestone,
    PositionedParallel,
    PositionedSwimlane,
    PositionedTrackChild,
} from '../types.js';
import { WAVE_EDGE_TOLERANCE_PX } from '../wave-layout.js';
import type { DateWindow } from './date-window.js';
import type { FinalizeContext } from './finalize.js';
import type { MeasuredRoadmap } from './measure.js';

/** Pixel float noise the cut ignores. */
const CUT_EPSILON_PX = 1e-6;

/** A cut the render makes, decided when finalize starts. */
export interface CutPlan {
    /** The last day drawn (UTC midnight). */
    until: Date;
    /** Where the capped axis ends (`Cutoff.endDate`). */
    endDate: Date;
    /** The x of `endDate` on the natural scale: the cut line, and the capped axis's end. */
    x: number;
    /** Where the uncut axis would end. */
    naturalEndDate: Date;
    /** Ids of the entities left out: the main chart's, then each region's. */
    dropped: { main: Set<string>; regions: Set<string>[] };
    /** Ids of the items, groups and parallels clipped at the cut, as `dropped`. */
    clipped: { main: Set<string>; regions: Set<string>[] };
    /**
     * The main lanes and the regions as placed, before the cut: the
     * dependency edges are routed around them (f11), so an edge left of the
     * cut takes the route it takes in the uncut render. f7 translates them
     * with the chart.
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
 * The cut for `window.cutoff`, or undefined when the cutoff falls on or
 * after `uncut`, the end the uncut axis would have (f2's extension
 * included): `until` only caps the axis, never extends it.
 */
export function planCut(
    window: DateWindow,
    measured: MeasuredRoadmap,
    uncut: { endDate: Date; timelineDays: number },
): CutPlan | undefined {
    const cutoff = window.cutoff;
    if (!cutoff || cutoff.timelineDays >= uncut.timelineDays) return undefined;
    return {
        until: cutoff.until,
        endDate: cutoff.endDate,
        x: measured.axis.scale.forward(cutoff.endDate),
        naturalEndDate: uncut.endDate,
        dropped: { main: new Set(), regions: [] },
        clipped: { main: new Set(), regions: [] },
        droppedChildren: [],
        insights: [],
        insightMilestones: [],
    };
}

// ---- Part a: the placement -------------------------------------------------

/**
 * The cut's first step, after placement and before f1: leave out the items,
 * groups and parallels that start past the cutoff, the milestones and
 * date-pinned markers dated past it (an after-only milestone by its x), and
 * an isolated region's own markers the same way; clip what crosses it; fit
 * the captions that would run past the overhang budget; and narrow the
 * extent f1 grows the canvas to. The insights of the uncut lanes are taken
 * first.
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
    cutter.lanes(chart.swimlanes, cut.dropped.main, cut.clipped.main);
    chart.includes.forEach((inc, i) => {
        const dropped = new Set<string>();
        const clipped = new Set<string>();
        cut.dropped.regions[i] = dropped;
        cut.clipped.regions[i] = clipped;
        cutter.lanes(inc.nestedSwimlanes, dropped, clipped);
        const content = resolved.content.isolatedRegions[i]?.content;
        if (inc.anchors) {
            const kept = inc.anchors.filter((a) =>
                keepDatedMarker(a.id, content?.anchors, cut, dropped),
            );
            for (const a of kept) cutPredecessorPoints(a, cut.x);
            setOrDelete(inc, 'anchors', kept);
        }
        if (inc.milestones) {
            const kept = inc.milestones.filter((m) =>
                m.fixed
                    ? keepDatedMarker(m.id, content?.milestones, cut, dropped)
                    : keepPoint(m.center.x, m.id, cut, dropped),
            );
            for (const m of kept) cutPositionedMilestone(m, cut.x);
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
    for (const m of chart.milestones) {
        // The slipped diamond past the cut is left out; the milestone then
        // draws at its planned date, in the overrun colour.
        if (m.slipX !== undefined && m.slipX > cut.x + CUT_EPSILON_PX) delete m.slipX;
        if (m.slackArrows) {
            const arrows = m.slackArrows.filter((a) => a.x <= cut.x + CUT_EPSILON_PX);
            m.slackArrows = arrows.length > 0 ? arrows : undefined;
        }
    }
    fx.datePinned = fx.datePinned.filter((e) =>
        keepDatedMarker(e.id, e.isMilestone ? milestones : anchors, cut, cut.dropped.main),
    );

    // f1 grows the canvas to what the kept lanes paint, overhanging captions
    // included; the canvas starts at the cut line.
    let rightX = fx.measured.axis.originX;
    for (const lane of chart.swimlanes) rightX = Math.max(rightX, lanePaintedRightX(lane));
    chart.maxRightX = rightX;
    return true;
}

/** Leaves out and clips the placed lanes' content at `cut.x`. */
class Cutter {
    private readonly x: number;
    private readonly captionCapX: number;
    private readonly droppedChildren: PositionedTrackChild[];

    constructor(cut: CutPlan) {
        this.x = cut.x;
        this.droppedChildren = cut.droppedChildren;
        this.captionCapX = cut.x + CAPTION_OVERHANG_BUDGET_PX;
    }

    /** Every lane is kept, even when empty, so the lane list never changes between views. */
    lanes(lanes: PositionedSwimlane[], dropped: Set<string>, clipped: Set<string>): void {
        for (const lane of lanes) {
            lane.children = this.children(lane.children, dropped, clipped);
            this.lanes(lane.nested, dropped, clipped);
            this.laneOverrun(lane);
            if (lane.utilization) {
                lane.utilization.segments = lane.utilization.segments
                    .filter((s) => s.startX < this.x - CUT_EPSILON_PX)
                    .map((s) => (s.endX > this.x ? { ...s, endX: this.x } : s));
            }
            lane.cutRight = true;
        }
    }

    private laneOverrun(lane: PositionedSwimlane): void {
        const box = lane.overflowBox;
        if (!box) return;
        if (box.x >= this.x - CUT_EPSILON_PX) {
            delete lane.overflowBox;
            delete lane.overflowAnchorId;
        } else if (box.x + box.width > this.x) {
            box.width = this.x - box.x;
        }
    }

    private children(
        children: PositionedTrackChild[],
        dropped: Set<string>,
        clipped: Set<string>,
    ): PositionedTrackChild[] {
        const kept: PositionedTrackChild[] = [];
        for (const child of children) {
            if (child.kind === 'item') {
                if (child.dateSpan.startX >= this.x - CUT_EPSILON_PX) {
                    if (child.id) dropped.add(child.id);
                    this.droppedChildren.push(child);
                    continue;
                }
                if (Math.max(child.dateSpan.endX, child.box.x + child.box.width) > this.x) {
                    this.clipItem(child);
                    if (child.id) clipped.add(child.id);
                }
                this.fitCaption(child);
                kept.push(child);
                continue;
            }
            if (child.box.x >= this.x - CUT_EPSILON_PX) {
                dropContainer(child, dropped);
                this.droppedChildren.push(child);
                continue;
            }
            child.children = this.children(child.children, dropped, clipped);
            if (child.box.x + child.box.width > this.x + CUT_EPSILON_PX) {
                this.clipContainer(child);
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
    private clipItem(item: PositionedItem): void {
        const cutX = this.x;
        const oldRight = item.box.x + item.box.width;
        const oldBarWidth = (item.stretches?.[0] ?? item.box).width;
        item.cutRight = {
            width: item.box.width,
            ...(item.stretches ? { stretches: item.stretches.map((s) => ({ ...s })) } : {}),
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
        this.itemOverrun(item);
        if (
            !item.textSpills &&
            (item.stretches?.[0] ?? item.box).width < oldBarWidth - CUT_EPSILON_PX
        ) {
            refitInBarCaption(item);
        }
    }

    /** The red `before:` tail: clipped, or left out with its label when wholly past. */
    private itemOverrun(item: PositionedItem): void {
        const tail = item.overflowBox;
        if (!tail) return;
        if (tail.x >= this.x - CUT_EPSILON_PX) {
            delete item.overflowBox;
            delete item.overflowLabel;
            return;
        }
        const oldRight = tail.x + tail.width;
        if (oldRight <= this.x) return;
        tail.width = this.x - tail.x;
        const label = item.overflowLabel;
        if (!label) return;
        // The label is centred between its own left bound and the tail's end.
        const left = 2 * label.x - oldRight;
        if (this.x - left <= OVERFLOW_LABEL_MIN_WIDTH_PX) delete item.overflowLabel;
        else item.overflowLabel = { ...label, x: (left + this.x) / 2 };
    }

    /**
     * A group or parallel that crosses the cutoff: its box ends at the cut,
     * open on the right, and the right-aligned slots of its header (the
     * footnote run, the `before:` glyph, the overrun caption) move left with
     * it; its overrun goes when it starts past the cut.
     */
    private clipContainer(c: PositionedGroup | PositionedParallel): void {
        const oldRight = c.box.x + c.box.width;
        const delta = this.x - oldRight;
        c.box.width = this.x - c.box.x;
        c.cutRight = true;
        if (c.headerFootnotes) c.headerFootnotes.rightX += delta;
        for (const pin of c.inlineDatePins ?? []) {
            if (pin.side === 'before')
                pin.glyphTopLeft = { ...pin.glyphTopLeft, x: pin.glyphTopLeft.x + delta };
        }
        if (c.overrun) {
            if (c.overrun.x >= this.x - CUT_EPSILON_PX) {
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
     * A kept caption may overhang the cut by `CAPTION_OVERHANG_BUDGET_PX`
     * (the canvas grows, the axis doesn't); past that its title lines are
     * ellipsized, as the caption cap at the chart's end does. The meta line
     * is never truncated. Captions were fitted during placement, so the
     * fitted `titleLines` are edited here, and what trails a spilled caption
     * (its footnote run and status dot) moves left by what it lost.
     */
    private fitCaption(item: PositionedItem): void {
        const capX = this.captionCapX;
        const lines = item.titleLines ?? [item.title];
        const lead = entityIconLeadPx(item.icon, ITEM_TITLE_ICON_SIZE_PX);
        const titleWidth = estimateItemTitleWidth(lines, lead);
        const metaWidth = itemMetaWidth(item);
        const captionWidth = Math.max(titleWidth, metaWidth);
        const captionX = itemCaptionLeftX(item);
        let room: number;
        if (item.textSpills) {
            if (item.decorationsRightX <= capX + CUT_EPSILON_PX) return;
            const trailing = item.decorationsRightX - (captionX + captionWidth);
            room = capX - captionX - trailing;
        } else {
            // An in-bar caption ends inside its bar: a clipped bar's was
            // refitted to the visible width (`refitInBarCaption`).
            return;
        }
        let truncated = false;
        const fitted = lines.map((line, n) => {
            const out = ellipsizeToWidth(
                line,
                n === 0 ? room - lead : room,
                ITEM_CAPTION_TITLE_FONT_SIZE_PX,
            );
            if (out !== line) truncated = true;
            return out;
        });
        if (!truncated) return;
        item.titleLines = fitted;
        item.titleTruncated = true;
        if (!item.textSpills) return;
        const shrink = captionWidth - Math.max(estimateItemTitleWidth(fitted, lead), metaWidth);
        if (shrink <= 0) return;
        if (item.footnoteSpillStartX !== null) item.footnoteSpillStartX -= shrink;
        if (item.dotSpillCx !== null) item.dotSpillCx -= shrink;
        item.decorationsRightX = Math.max(
            item.box.x + item.box.width,
            item.decorationsRightX - shrink,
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
 * Refit the in-bar caption of a clipped bar to the bar's visible width. Only
 * a spilled caption may overhang the cut; an in-bar one keeps clear of the
 * status dot and footnote run the cut re-anchored to the new right end, by
 * the same fit placement used (`measureItemCaption`: same metrics, wrap and
 * line limit). Rows are not repacked and the bar keeps its height, so the
 * refit never has more lines than the bar had: what does not fit ends in an
 * ellipsis on the last line. The meta line is never wrapped or truncated, as
 * in the uncut layout, and the chips are dealt with by `clipItem`.
 */
function refitInBarCaption(item: PositionedItem): void {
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
    // The first line stays clear of the cluster; the others use the inner width.
    const inner = Math.max(0, width - measured.leftInset - TEXT_INSET_PX);
    const first = Math.max(0, width - measured.leftInset - reserve);
    let lines: string[];
    let truncated = false;
    const refit = resolveCaptionTitleLines(item.title, measured.fit, false);
    if (!measured.fit.textSpills && refit.length <= oldLines.length) {
        lines = refit;
    } else {
        const explicit = titleBreakLines(item.title);
        let src: string[];
        if ((explicit && explicit.length >= 2) || oldLines[0] === '') {
            src = oldLines;
        } else {
            src = wrapText(item.title, inner, ITEM_CAPTION_TITLE_FONT_SIZE_PX, first - lead);
            if (src.length > oldLines.length) {
                // The lines past the bar's room fold into the last one, which
                // the ellipsis then cuts.
                src = [
                    ...src.slice(0, oldLines.length - 1),
                    src.slice(oldLines.length - 1).join(' '),
                ];
            }
        }
        lines = src.map((line, n) => {
            const out = ellipsizeToWidth(
                line,
                n === 0 ? first - lead : inner,
                ITEM_CAPTION_TITLE_FONT_SIZE_PX,
            );
            if (out !== line) truncated = true;
            return out;
        });
    }
    if (lines.length === oldLines.length && lines.every((line, n) => line === oldLines[n])) return;
    item.titleLines = lines;
    if (truncated) item.titleTruncated = true;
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
    if (!date || date <= cut.until) return true;
    dropped.add(id);
    return false;
}

/** Whether to keep an after-only milestone at `x`: on or before the cut line. */
function keepPoint(x: number, id: string | undefined, cut: CutPlan, dropped: Set<string>): boolean {
    if (x <= cut.x + CUT_EPSILON_PX) return true;
    if (id !== undefined) dropped.add(id);
    return false;
}

function cutPredecessorPoints(a: PositionedAnchor, cutX: number): void {
    a.predecessorPoints = a.predecessorPoints.filter((p) => p.x <= cutX + CUT_EPSILON_PX);
}

/**
 * A region milestone kept: its slack arrows past the cut go, and a slipped
 * diamond past it too, its label moving back with it to the planned diamond.
 */
function cutPositionedMilestone(m: PositionedMilestone, cutX: number): void {
    if (m.slip && m.slip.x > cutX + CUT_EPSILON_PX) {
        const back = m.center.x - m.slip.x;
        delete m.slip;
        m.labelBox = { ...m.labelBox, x: m.labelBox.x + back };
    }
    if (m.slackArrows) {
        const arrows = m.slackArrows.filter((a) => a.x <= cutX + CUT_EPSILON_PX);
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
 * The cut's second step, after the footnote panel: the waves left out past
 * the cutoff and clipped across it (columns, strip boxes, boundaries,
 * crossings), the anchors dated past it, the dependency edges whose source
 * is past it (an edge to a target past it ends at the cut as a stub with no
 * head), isolated region boxes ended at the cut, and the footnote entries
 * whose every host was left out (the others keep their numbers). The uncut
 * waves' insights are taken first.
 */
export function cutModel(fx: FinalizeContext): boolean {
    const cut = fx.cut;
    if (!cut) return false;
    const { draft, resolved, chart } = fx;
    const cutX = cut.x;
    collectWaveInsightData(
        chart.waveSolve,
        draft.waves?.waves ?? [],
        cut.insightMilestones,
        cut.insights,
    );

    const built = draft.waves;
    if (built) {
        built.waves = built.waves.filter((w) => {
            if (w.startX < cutX - CUT_EPSILON_PX) return true;
            cut.dropped.main.add(w.id);
            return false;
        });
        for (const w of built.waves) {
            if (w.empty || w.endX <= cutX + CUT_EPSILON_PX) continue;
            w.columnBox.width = cutX - w.columnBox.x;
            w.strip.box.width = cutX - w.strip.box.x;
            w.cutRight = true;
        }
        built.boundaries = built.boundaries.filter((b) => b.x < cutX - WAVE_EDGE_TOLERANCE_PX);
        built.crossings = built.crossings.filter((c) => c.x < cutX - CUT_EPSILON_PX);
        for (const inc of chart.includes) {
            if (!inc.waveCrossings) continue;
            const kept = inc.waveCrossings.filter((c) => c.x < cutX - CUT_EPSILON_PX);
            if (kept.length > 0) inc.waveCrossings = kept;
            else delete inc.waveCrossings;
        }
    }

    const anchors = draft.anchors ?? [];
    draft.anchors = anchors.filter((a) =>
        keepDatedMarker(a.id, resolved.content.anchors, cut, cut.dropped.main),
    );
    for (const a of draft.anchors) cutPredecessorPoints(a, cutX);

    draft.edges = cutEdges(draft.edges ?? [], cutX, cut.clipped.main);
    chart.includes.forEach((inc, i) => {
        if (inc.edges) {
            setOrDelete(inc, 'edges', cutEdges(inc.edges, cutX, cut.clipped.regions[i]));
        }
        if (inc.box.x + inc.box.width > cutX + CUT_EPSILON_PX) {
            inc.box.width = Math.max(0, cutX - inc.box.x);
            for (const lane of inc.nestedSwimlanes) lane.box.width = inc.box.width;
            inc.cutRight = true;
        }
    });

    cutFootnotes(fx, cut);
    return true;
}

/**
 * The edges kept at the cut: an edge whose source is at or past it, or ends
 * past it (`clipped`, a bar or container the cut clipped), is left out; one
 * that crosses it ends there, a stub with no head.
 */
export function cutEdges(
    edges: PositionedDependencyEdge[],
    cutX: number,
    clipped: ReadonlySet<string> = new Set(),
): PositionedDependencyEdge[] {
    const out: PositionedDependencyEdge[] = [];
    for (const edge of edges) {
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
 * of the cut are the uncut render's.
 */
export function routingLanes(
    fx: FinalizeContext,
    cut: CutPlan,
): { swimlanes: PositionedSwimlane[]; includes: PositionedIncludeRegion[] } {
    const routing = cut.routing;
    if (!routing) return { swimlanes: fx.chart.swimlanes, includes: fx.chart.includes };
    const widths = (uncut: PositionedSwimlane[], kept: PositionedSwimlane[]): void => {
        uncut.forEach((lane, i) => {
            const k = kept[i];
            if (!k) return;
            lane.box.width = k.box.width;
            widths(lane.nested, k.nested);
        });
    };
    widths(routing.swimlanes, fx.chart.swimlanes);
    routing.includes.forEach((inc, i) => {
        const k = fx.chart.includes[i];
        if (!k) return;
        inc.box = { ...k.box };
        widths(inc.nestedSwimlanes, k.nestedSwimlanes);
    });
    return routing;
}

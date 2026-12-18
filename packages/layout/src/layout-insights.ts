// Layout-time insights — observable reflow consequences from the positioned
// model. Informational by default; warnings only when author intent is lost
// (e.g. now-line outside the date window).

import { type I1006Args, type MessageCode, tr } from '@nowline/core';
import { MIN_BAR_WIDTH_FOR_DOT_PX } from './item-bar-geometry.js';
import type {
    PositionedItem,
    PositionedMilestone,
    PositionedRoadmap,
    PositionedSwimlane,
    PositionedTrackChild,
    PositionedWave,
} from './types.js';

export type LayoutInsightSeverity = 'info' | 'warning';

export interface LayoutInsight {
    message: string;
    severity: LayoutInsightSeverity;
    code: MessageCode;
    entityId?: string;
    /** LSP severity: 2 = warning, 3 = information */
    lspSeverity: 2 | 3;
    data: { code: MessageCode; args: Record<string, unknown> };
}

export interface LayoutInsightContext {
    today?: Date;
    locale?: string;
}

/**
 * An insight before its message is formatted: what `collectLayoutInsights`
 * turns into a `LayoutInsight` in the caller's locale. A cut model
 * (`PositionedRoadmap.cut`) carries the uncut roadmap's as `cut.insights`,
 * so insights describe the roadmap, not the view (specs/render-cutoff.md D3).
 */
export interface LayoutInsightData {
    code: MessageCode;
    severity: LayoutInsightSeverity;
    args: Record<string, unknown>;
    entityId?: string;
}

function formatIsoDate(d: Date): string {
    return d.toISOString().slice(0, 10);
}

/**
 * The name an insight echoes for an item: its id, else its title. A title
 * can carry explicit `\n` line breaks (they paint as separate lines in the
 * chart), but an insight message is one line of text, so each break run
 * collapses to a single space.
 */
function itemLabel(item: PositionedItem): string {
    return item.id ?? oneLine(item.title);
}

/** `text` with each run of explicit line breaks collapsed to one space. */
function oneLine(text: string): string {
    return /[\r\n]/.test(text) ? text.replace(/\s*[\r\n]+\s*/g, ' ').trim() : text;
}

function walkTrackChildren(
    children: PositionedTrackChild[],
    visit: (item: PositionedItem) => void,
): void {
    for (const child of children) {
        if (child.kind === 'item') {
            visit(child);
        } else {
            walkTrackChildren(child.children, visit);
        }
    }
}

/**
 * NL.I1003 for every group and parallel under `children` whose end passes
 * its `before:` cap (`overrun`), named by id, else title (on one line).
 */
function collectContainerOverruns(
    children: PositionedTrackChild[],
    out: LayoutInsightData[],
): void {
    for (const child of children) {
        if (child.kind === 'item') continue;
        if (child.overrun) {
            const name = child.id ?? (child.title ? oneLine(child.title) : child.kind);
            out.push(
                insightData(
                    'NL.I1003',
                    'info',
                    { name, anchor: child.overrun.anchorId, kind: child.kind },
                    name,
                ),
            );
        }
        collectContainerOverruns(child.children, out);
    }
}

function collectItemInsights(item: PositionedItem, out: LayoutInsightData[]): void {
    const name = itemLabel(item);

    // A caption spilled into the first gap of an item with breaks fits where
    // it is: only a spill right of the last stretch is the insight
    // (specs/break.md §6).
    if (item.textSpills && item.captionPlacement !== 'gap') {
        out.push(insightData('NL.I1000', 'info', { name }, name));
    }
    if (item.chipsOutside) {
        out.push(insightData('NL.I1001', 'info', { name }, name));
    }
    // The status dot is present unless `hide:status` drops it, so a bar
    // narrower than the dot's inset is genuinely too small to host its marker. The other cases are
    // already captured by the layout's actual spill flags — using those
    // avoids flagging "decorations spilled" on items that have no link or
    // footnote and nothing actually spilled.
    const tooNarrow =
        (!item.statusHidden &&
            (item.stretches?.[0].width ?? item.box.width) < MIN_BAR_WIDTH_FOR_DOT_PX) ||
        item.dotSpills ||
        item.iconSpills ||
        item.footnoteSpills;
    if (tooNarrow) {
        out.push(insightData('NL.I1002', 'info', { name }, name));
    }
    if (item.hasOverflow) {
        out.push(insightData('NL.I1003', 'info', { name, anchor: item.overflowAnchorId }, name));
    }
    collectNonWorkingPinInsight(item, out);
}

/** NL.I1008 (specs/working-calendar.md §6): an `after:` date on a non-working day set the start. */
function collectNonWorkingPinInsight(item: PositionedItem, out: LayoutInsightData[]): void {
    const pin = item.nonWorkingPin;
    if (!pin) return;
    const name = itemLabel(item);
    out.push(
        insightData(
            'NL.I1008',
            'info',
            { name, pin: pin.pin, key: pin.key, start: pin.start },
            name,
        ),
    );
}

function insightData(
    code: MessageCode,
    severity: LayoutInsightSeverity,
    args: Record<string, unknown>,
    entityId?: string,
): LayoutInsightData {
    return entityId === undefined ? { code, severity, args } : { code, severity, args, entityId };
}

function formatInsight(locale: string, d: LayoutInsightData): LayoutInsight {
    return {
        message: tr(locale, d.code, d.args as never),
        severity: d.severity,
        code: d.code,
        entityId: d.entityId,
        lspSeverity: d.severity === 'warning' ? 2 : 3,
        data: { code: d.code, args: d.args },
    };
}

function collectSwimlaneInsights(lane: PositionedSwimlane, out: LayoutInsightData[]): void {
    const laneName = lane.id ?? lane.title;
    const items: PositionedItem[] = [];
    walkTrackChildren(lane.children, (item) => items.push(item));

    for (const item of items) {
        collectItemInsights(item, out);
    }
    collectLaneOverrun(lane, out);
    collectContainerOverruns(lane.children, out);

    const rowYs = new Set(items.map((i) => i.box.y));
    if (rowYs.size > 1) {
        out.push(insightData('NL.I1004', 'info', { lane: laneName, rows: rowYs.size }, laneName));
    }

    const hasRed = lane.utilization?.segments.some((s) => s.classification === 'red') ?? false;
    if (hasRed) {
        out.push(insightData('NL.I1005', 'info', { lane: laneName }, laneName));
    }

    for (const nested of lane.nested) {
        collectSwimlaneInsights(nested, out);
    }
}

/**
 * NL.I1003 for a swimlane whose work runs past its own `before:` cap
 * (specs/rendering.md "Before Constraints"), named by id, else title.
 * Its groups and parallels report in `collectContainerOverruns`.
 */
function collectLaneOverrun(lane: PositionedSwimlane, out: LayoutInsightData[]): void {
    if (!lane.overflowBox) return;
    const name = lane.id ?? lane.title;
    out.push(
        insightData(
            'NL.I1003',
            'info',
            { name, anchor: lane.overflowAnchorId, kind: 'swimlane' },
            name,
        ),
    );
}

/**
 * Pin insights on the items of an isolated region's lanes. Region items
 * carry only the non-working pin (NL.I1008) here; the other item and lane
 * insights stay main-lane only.
 */
function collectRegionItemInsights(lane: PositionedSwimlane, out: LayoutInsightData[]): void {
    walkTrackChildren(lane.children, (item) => {
        collectNonWorkingPinInsight(item, out);
    });
    for (const nested of lane.nested) {
        collectRegionItemInsights(nested, out);
    }
}

/** A milestone as the wave insights read it. */
export type InsightMilestone = Pick<
    PositionedMilestone,
    'id' | 'title' | 'overrunByWave' | 'overrunDate'
>;

/**
 * Roadmap-level wave insights (specs/waves.md WV16-WV18): the barrier
 * driver's pass cap, empty waves (once per roadmap), and dated milestones a
 * wave overruns. No-ops without waves.
 */
export function collectWaveInsightData(
    waveSolve: PositionedRoadmap['waveSolve'],
    waves: readonly PositionedWave[],
    milestones: readonly InsightMilestone[],
    out: LayoutInsightData[],
): void {
    if (waveSolve?.capped) {
        out.push(insightData('NL.W1002', 'warning', { passes: waveSolve.passes }));
    }
    const empty = waves.filter((w) => w.empty).map((w) => w.id);
    if (empty.length > 0) {
        // One consolidated message: the empty waves are not drawn (§9.1).
        const args: I1006Args = { names: empty };
        out.push(insightData('NL.I1006', 'info', args, empty.length === 1 ? empty[0] : undefined));
    }
    for (const m of milestones) {
        // Only dated milestones get `overrunByWave`, and each carries its
        // own date as `overrunDate`: x cannot give it back, since a hidden
        // day shares the next working day's x.
        if (m.overrunByWave === undefined || m.overrunDate === undefined) continue;
        const wave = waves.find((w) => w.id === m.overrunByWave);
        if (!wave) continue;
        const name = m.id ?? m.title;
        out.push(
            insightData(
                'NL.I1007',
                'info',
                {
                    name,
                    date: m.overrunDate,
                    wave: wave.id,
                    end: formatIsoDate(wave.endDate),
                },
                name,
            ),
        );
    }
}

/**
 * The lane insights of the main lanes and the pin insights of every isolated
 * region's lanes, in the order `collectLayoutInsights` reports them, before
 * the wave insights.
 */
export function collectChartInsightData(
    swimlanes: readonly PositionedSwimlane[],
    includes: ReadonlyArray<{ nestedSwimlanes: PositionedSwimlane[] }>,
    out: LayoutInsightData[],
): void {
    for (const lane of swimlanes) {
        collectSwimlaneInsights(lane, out);
    }
    for (const region of includes) {
        for (const lane of region.nestedSwimlanes) {
            collectRegionItemInsights(lane, out);
        }
    }
}

/**
 * Collect layout-derived insights from a positioned roadmap. These describe
 * observable reflow consequences (caption spill, lane packing, etc.), not
 * parse/validation errors.
 *
 * A cut model (`layout.cut`, a render windowed by dates) reports the
 * insights of the whole roadmap, which the cut kept as `cut.insights`, and
 * reads NL.W1000's window as the uncut axis: a now-line a bound leaves out
 * is not out of range.
 */
export function collectLayoutInsights(
    layout: PositionedRoadmap,
    context: LayoutInsightContext = {},
): LayoutInsight[] {
    const locale = context.locale ?? 'en-US';
    let data: LayoutInsightData[];
    if (layout.cut) {
        data = [...layout.cut.insights];
    } else {
        data = [];
        collectChartInsightData(layout.swimlanes, layout.includes, data);
        collectWaveInsightData(layout.waveSolve, layout.waves ?? [], layout.milestones, data);
    }

    // The mark's fallback describes the render, not the roadmap: a cut model
    // keeps the uncut insights but draws its own mark.
    const fallback = layout.attribution?.fallback;
    if (fallback) data.push(insightData('NL.I1009', 'info', { slot: fallback.from }));

    if (context.today) {
        const today = context.today;
        // A windowed model reads the uncut axis: a now-line the window
        // leaves out is not out of range.
        const start = layout.cut?.left?.naturalStartDate ?? layout.timeline.startDate;
        const end = layout.cut?.right?.naturalEndDate ?? layout.timeline.endDate;
        if (today < start || today > end) {
            data.push(
                insightData('NL.W1000', 'warning', {
                    date: formatIsoDate(today),
                    start: formatIsoDate(start),
                    end: formatIsoDate(end),
                }),
            );
        }
    }

    return data.map((d) => formatInsight(locale, d));
}

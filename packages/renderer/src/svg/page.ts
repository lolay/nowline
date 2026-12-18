// One SVG per page of a paged export (specs/paged-export.md D6). Each page
// is `renderSvg`'s drawing of a page model: the head band as it is, the
// page's slice of the lanes moved up under it, and the foot band moved up
// under the slice. The lanes, regions, edges and crossings of the slice are
// drawn here in a `translate` group (the pptx translator and svg-to-pdfkit
// both take one; neither takes a clip path), so nothing outside the slice
// is drawn at all: every element is either kept whole, cut at a page break
// by construction (a container's body, an edge's route), or left out.
//
// A continued lane repeats its frame tab at the top of the slice, the same
// size as on its first page, so the tab never grows and never bumps a bar.
// What says "continued" is the line style instead: the lane band's edge at
// the break is dashed on both pages, and so is the repeated tab's outline. The localized "(continued)"
// goes in the tab's accessible name (a `<title>`, which pptx keeps as alt
// text), not in the drawing.

import type {
    BoundingBox,
    ContinuedHost,
    PageAttribution,
    PagePlan,
    PageSlice,
    Point,
    PositionedAnchor,
    PositionedCut,
    PositionedCutRight,
    PositionedDependencyEdge,
    PositionedFootnoteArea,
    PositionedIncludeRegion,
    PositionedMilestone,
    PositionedRoadmap,
    PositionedSwimlane,
    PositionedTrackChild,
    PositionedWaveCrossing,
    Theme,
} from '@nowline/layout';
import {
    ATTRIBUTION_BAND_EXTRA_PX,
    continuedHosts,
    FONT_STACK,
    FRAME_TAB_HEIGHT_PX,
    footnoteEntryTop,
    itemSpan,
    PAGE_TAB_GAP_PX,
    PAGE_TAB_TOP_PX,
    pageBands,
    regionContinuationBand,
} from '@nowline/layout';
import { footnoteInks } from './authored.js';
import { legPaths, renderEdge } from './edges.js';
import { renderFootnotes } from './footnotes.js';
import { renderAttributionMark } from './header.js';
import { IdGenerator } from './ids.js';
import { renderIncludeRegion } from './include-region.js';
import type { FontFamilies, PageLayers, RenderOptions } from './render.js';
import { renderSvg, renderSvgLayers } from './render.js';
import { renderOverrunTint, renderSwimlane, renderSwimlaneBg } from './swimlanes.js';
import { renderWaveCrossings, renderWaveLegend } from './waves.js';
import { escText, num, tag } from './xml.js';

/** The dash of a lane band's edge at a page break. */
export const PAGE_BREAK_DASH = '4 3';

/**
 * The cut line of a render stopped at a date (specs/render-cutoff.md D4): one
 * dashed vertical line at the cutoff, from `topY` to `bottomY`, in the
 * pattern of a page break. `renderSvgLayers` draws it for the single-page
 * path and for every page of a paged export, where `topY` and `bottomY` are
 * the page's own span, so each slice has its own segment. A render that
 * starts at a date has a second one at the axis start (`side: 'left'`,
 * `data-cut="left"`, specs/render-from.md D6), drawn by this same helper over
 * the same span, so the two can't drift.
 */
export function renderCutLine(
    cut: Pick<PositionedCutRight, 'x'>,
    topY: number,
    bottomY: number,
    palette: Theme,
    side: 'left' | 'right' = 'right',
): string {
    if (bottomY <= topY) return '';
    return tag('line', {
        x1: num(cut.x),
        y1: num(topY),
        x2: num(cut.x),
        y2: num(bottomY),
        stroke: palette.includeRegion.border,
        'stroke-width': 1,
        'stroke-dasharray': PAGE_BREAK_DASH,
        'data-layer': 'cut',
        ...(side === 'left' ? { 'data-cut': 'left' } : {}),
    });
}

const bottomOf = (b: BoundingBox): number => b.y + b.height;

/**
 * Render each page of `plan` (from layout's `paginate`). A plan of one page
 * that shows the whole roadmap gives exactly `renderSvg`'s output.
 */
export async function renderPageSvgs(
    model: PositionedRoadmap,
    plan: PagePlan,
    options: RenderOptions = {},
): Promise<string[]> {
    const only = plan.pages.length === 1 ? plan.pages[0] : undefined;
    if (only && only.y0 <= plan.laneTop && only.y1 >= plan.laneBottom && only.inset === 0) {
        return [await renderSvg(model, options)];
    }
    const out: string[] = [];
    for (const page of plan.pages) out.push(await renderPageSvg(model, plan, page, options));
    return out;
}

async function renderPageSvg(
    model: PositionedRoadmap,
    plan: PagePlan,
    page: PageSlice,
    options: RenderOptions,
): Promise<string> {
    const bands = pageBands(model, plan.footExtraPx);
    const { laneTop, laneBottom } = bands;
    const { y0, y1, inset } = page;
    // Where this page draws the mark. A plan that did not come from `paginate`
    // draws it in the band, which a `swimlane` or `header` model did not reserve.
    const mark: PageAttribution = page.attribution ?? {
        kind: 'band',
        extraPx: model.attribution.slot === 'bottom' ? 0 : ATTRIBUTION_BAND_EXTRA_PX,
    };
    const sliceHeight = y1 - y0 + inset;
    const pageLaneBottom = laneTop + sliceHeight;
    /** Model y to page y inside the slice. */
    const dy = laneTop + inset - y0;
    /** The shift of the foot band above the footnotes. */
    const footShift = pageLaneBottom - laneBottom;

    // The footnote panel, or this page's part of it, and what follows it.
    const panel = bands.footnotes;
    const footnotes = footnotePart(model.footnotes, page);
    const panelHeight = panel ? panel.y1 - panel.y0 : 0;
    const partHeight = footnotes ? footnotes.box.height : 0;
    // On a page without footnotes the gap above the panel goes too.
    const gap = footnotes ? bands.footnoteGap : 0;
    const footnoteShift = footnotes ? footShift + (panel ? panel.y0 - footnotes.box.y : 0) : 0;
    const footBShift = footShift - panelHeight - bands.footnoteGap + gap + partHeight;
    const footA = bands.footA.y1 - bands.footA.y0;
    const footB = bands.footB ? bands.footB.y1 - bands.footB.y0 : 0;
    const height =
        pageLaneBottom +
        footA +
        gap +
        partHeight +
        footB +
        (mark.kind === 'band' ? mark.extraPx : 0);

    /** A y below the head band, mapped onto the page (clamped to the slice). */
    const mapY = (y: number): number => {
        if (y <= laneTop) return y;
        if (y >= laneBottom) return y + footShift;
        return Math.min(Math.max(y + dy, laneTop), pageLaneBottom);
    };

    const ids = new IdGenerator(options.idPrefix ?? 'nl');
    const idPrefix = ids.next('root');
    const palette = model.palette;
    const fonts: FontFamilies = options.fontFamilies ?? FONT_STACK;
    const inks = footnoteInks(model);
    const moved = (shift: number, body: string): string =>
        body === '' ? '' : tag('g', { transform: `translate(0 ${num(shift)})` }, body);

    // ---- The slice's lanes and regions (none on a footnotes-only page) ----
    const empty = y1 <= y0;
    const lanes = (empty ? [] : model.swimlanes)
        .map((lane) => sliceLane(lane, y0, y1))
        .filter((lane): lane is SlicedLane => lane !== null);
    const regions = (empty ? [] : model.includes)
        .map((region) => sliceRegion(region, y0, y1, inset))
        .filter((region): region is SlicedRegion => region !== null);

    const laneBackgrounds = moved(
        dy,
        lanes
            .map((s) => laneBand(s.lane, s.openTop, s.openBottom, palette, model.cut?.left?.x))
            .join(''),
    );
    const continued = !empty && y0 > laneTop ? continuedHosts(model, y0) : [];
    // A continued region reserves a head band under its repeated chrome: the
    // lane tabs stack below it, and are drawn over the region's fill (D3).
    const regionHost = continued.find((h) => h.kind === 'region');
    const tabs = continuationTabs(
        continued,
        laneTop + (regionHost ? regionContinuationBand(regionHost.region) : 0),
        plan.continuedLabel,
        options,
        idPrefix,
        palette,
        fonts,
        inks,
    );
    const lanesLayer =
        moved(
            dy,
            lanes
                .map((s) => renderSwimlane(s.lane, options, idPrefix, palette, fonts, inks))
                .join(''),
        ) + (regionHost ? '' : tabs);
    const includes =
        moved(
            dy,
            regions
                .map((r) =>
                    renderIncludeRegion(r.region, options, idPrefix, palette, fonts, inks, model, {
                        top: r.openTop,
                        bottom: r.openBottom,
                        right: r.region.cutRight === true,
                        left: r.region.cutLeft === true,
                    }),
                )
                .join(''),
        ) + (regionHost ? tabs : '');
    const edges = moved(
        dy,
        (empty ? [] : model.edges).map((e) => pageEdge(e, y0, y1, palette, model.cut)).join(''),
    );
    const crossings = moved(
        dy,
        renderWaveCrossings(empty ? [] : sliceCrossings(model.waveCrossings, y0, y1)),
    );

    // ---- The foot band ----
    const foot =
        (footnotes
            ? moved(footnoteShift, renderFootnotes(footnotes, idPrefix, palette, fonts, options))
            : '') + moved(footShift, renderWaveLegend(model.waveLegend, idPrefix, palette, fonts));
    const attributionShift = bands.footB ? footBShift : footShift;
    const attribution =
        mark.kind === 'lane'
            ? renderAttributionMark(model, fonts, mark.box)
            : mark.kind === 'head'
              ? renderAttributionMark(model, fonts)
              : moved(
                    attributionShift,
                    renderAttributionMark(model, fonts, model.attribution.bottomBox),
                );

    const layers: PageLayers = {
        laneBackgrounds,
        edges,
        lanes: lanesLayer,
        includes,
        crossings,
        footnotes: foot,
        attribution,
    };

    // ---- The page model: the head band as it is, the full-height overlays cut to the page ----
    const t = model.timeline;
    const pageModel: PositionedRoadmap = {
        ...model,
        height,
        swimlanes: [],
        includes: [],
        edges: [],
        footnotes: { box: model.footnotes.box, entries: [] },
        chartBox: { ...model.chartBox, height: model.chartBox.height + footShift },
        timeline: {
            ...t,
            box: { ...t.box, height: mapY(t.box.y + t.box.height) - t.box.y },
            ...(t.bottomTickPanelY !== undefined
                ? { bottomTickPanelY: t.bottomTickPanelY + footShift }
                : {}),
        },
        nowline: model.nowline ? { ...model.nowline, bottomY: mapY(model.nowline.bottomY) } : null,
        anchors: model.anchors.map((a) => cutTo<PositionedAnchor>(a, mapY)),
        milestones: model.milestones.map((m) => {
            const cut = cutTo<PositionedMilestone>(m, mapY);
            if (!m.slackArrows) return cut;
            // A slack arrow starts at a bar in the lanes: it moves with the
            // slice, and leaves the page with its bar.
            const slackArrows = empty
                ? []
                : m.slackArrows
                      .filter((a) => a.y >= y0 && a.y <= y1)
                      .map((a) => ({ ...a, y: a.y + dy }));
            return { ...cut, slackArrows };
        }),
        ...(model.waves
            ? {
                  waves: model.waves.map((w) => ({
                      ...w,
                      columnBox: mapBox(w.columnBox, mapY),
                  })),
              }
            : {}),
        ...(model.waveBoundaries
            ? {
                  waveBoundaries: model.waveBoundaries.map((b) => ({
                      ...b,
                      topY: mapY(b.topY),
                      bottomY: mapY(b.bottomY),
                  })),
              }
            : {}),
        ...(model.waveCrossings ? { waveCrossings: [] } : {}),
        ...(model.waveLegend ? { waveLegend: undefined } : {}),
    };
    return renderSvgLayers(pageModel, options, layers);
}

function cutTo<T extends { cutTopY: number; cutBottomY: number }>(
    marker: T,
    mapY: (y: number) => number,
): T {
    return { ...marker, cutTopY: mapY(marker.cutTopY), cutBottomY: mapY(marker.cutBottomY) };
}

function mapBox(box: BoundingBox, mapY: (y: number) => number): BoundingBox {
    const top = mapY(box.y);
    return { ...box, y: top, height: Math.max(0, mapY(bottomOf(box)) - top) };
}

// ---- Slicing ------------------------------------------------------------

interface SlicedLane {
    lane: PositionedSwimlane;
    /** The lane continues from the page before: its band's top edge is the break. */
    openTop: boolean;
    /** The lane continues on the page after: its band's bottom edge is the break. */
    openBottom: boolean;
}

/** `box` cut to `[y0, y1]`, or null when they don't overlap. */
function clipBox(box: BoundingBox, y0: number, y1: number): BoundingBox | null {
    const top = Math.max(box.y, y0);
    const bot = Math.min(bottomOf(box), y1);
    return bot > top ? { ...box, y: top, height: bot - top } : null;
}

function sliceLane(lane: PositionedSwimlane, y0: number, y1: number): SlicedLane | null {
    const box = clipBox(lane.box, y0, y1);
    if (!box) return null;
    const openTop = lane.box.y < y0;
    const openBottom = bottomOf(lane.box) > y1;
    if (!openTop && !openBottom) return { lane, openTop, openBottom };
    const overflowBox = lane.overflowBox ? clipBox(lane.overflowBox, y0, y1) : null;
    const sliced: PositionedSwimlane = {
        ...lane,
        box,
        // The tab draws at the band's top: on a continuation it is drawn by
        // `continuationTabs` instead, above the slice's first row.
        tab: openTop ? null : lane.tab,
        ...(openTop ? { link: undefined } : {}),
        children: sliceChildren(lane.children, y0, y1),
        nested: lane.nested
            .map((n) => sliceLane(n, y0, y1)?.lane ?? null)
            .filter((n): n is PositionedSwimlane => n !== null),
        overflowBox: overflowBox ?? undefined,
    };
    return { lane: sliced, openTop, openBottom };
}

function sliceChildren(
    children: PositionedTrackChild[],
    y0: number,
    y1: number,
): PositionedTrackChild[] {
    const out: PositionedTrackChild[] = [];
    for (const c of children) {
        if (c.kind === 'item') {
            const s = itemSpan(c);
            if (s.top < y1 && s.bottom > y0) out.push(c);
            continue;
        }
        const box = clipBox(c.box, y0, y1);
        if (!box) continue;
        if (box.height === c.box.height) {
            out.push(c);
            continue;
        }
        // A container cut at a break: its body ends at the break with no
        // edge (the body is a fill), and on the page after, its header
        // (title, owner, bracket, pins, footnotes) stays behind.
        const headerCut = c.box.y < y0;
        out.push({
            ...c,
            box,
            headerHeight: headerCut ? 0 : c.headerHeight,
            ...(headerCut
                ? {
                      inlineDatePins: undefined,
                      headerFootnotes: undefined,
                      overrun: c.overrun ? { ...c.overrun, caption: undefined } : undefined,
                  }
                : {}),
            children: sliceChildren(c.children, y0, y1),
        } as PositionedTrackChild);
    }
    return out;
}

/** A region cut to a slice, and which of its edges are a page break. */
interface SlicedRegion {
    region: PositionedIncludeRegion;
    /** The region continues from the page before: its top border is open. */
    openTop: boolean;
    /** The region continues on the page after: its bottom border is open. */
    openBottom: boolean;
}

/**
 * A region cut to `[y0, y1]`. On a continuation its box starts `inset` above
 * `y0`, where the page's repeated head (chrome and marker row) sits, and its
 * anchors and milestones repeat in that row with their cut lines clipped to
 * the slice: no predecessor points and no slack arrows, which start in lanes
 * on an earlier page.
 */
function sliceRegion(
    region: PositionedIncludeRegion,
    y0: number,
    y1: number,
    inset: number,
): SlicedRegion | null {
    const box = clipBox(region.box, y0, y1);
    if (!box) return null;
    const openTop = region.box.y < y0;
    const openBottom = bottomOf(region.box) > y1;
    if (!openTop && !openBottom) return { region, openTop, openBottom };
    const shift = openTop ? y0 - inset - region.box.y : 0;
    const marker = <T extends PositionedAnchor | PositionedMilestone>(m: T): T => ({
        ...m,
        center: { ...m.center, y: m.center.y + shift },
        labelBox: { ...m.labelBox, y: m.labelBox.y + shift },
        cutTopY: Math.max(m.cutTopY, y0),
        cutBottomY: Math.min(m.cutBottomY, y1),
    });
    return {
        region: {
            ...region,
            box: openTop ? { ...box, y: y0 - inset, height: box.height + inset } : box,
            nestedSwimlanes: region.nestedSwimlanes
                .map((l) => sliceLane(l, y0, y1)?.lane ?? null)
                .filter((l): l is PositionedSwimlane => l !== null),
            edges: (region.edges ?? []).map((e) => clipEdge(e, y0, y1)).filter(isEdge),
            anchors: (region.anchors ?? []).map((a) =>
                openTop ? { ...marker(a), predecessorPoints: [] } : clampCut(a, y1),
            ),
            milestones: (region.milestones ?? []).map((m) =>
                openTop ? { ...marker(m), slackArrows: undefined } : clampCut(m, y1),
            ),
            waveCrossings: sliceCrossings(region.waveCrossings, y0, y1),
        },
        openTop,
        openBottom,
    };
}

function clampCut<T extends { cutBottomY: number }>(marker: T, y1: number): T {
    return { ...marker, cutBottomY: Math.min(marker.cutBottomY, y1) };
}

function sliceCrossings(
    crossings: PositionedWaveCrossing[] | undefined,
    y0: number,
    y1: number,
): PositionedWaveCrossing[] {
    return (crossings ?? [])
        .filter((c) => c.topY < y1 && c.bottomY > y0)
        .map((c) => ({ ...c, topY: Math.max(c.topY, y0), bottomY: Math.min(c.bottomY, y1) }));
}

// ---- Lane bands -----------------------------------------------------------

/**
 * A lane's band. Whole on the page: `renderSwimlaneBg`'s rectangle. Cut at a
 * break: the same fill, with the edge at the break dashed.
 */
function laneBand(
    s: PositionedSwimlane,
    openTop: boolean,
    openBottom: boolean,
    palette: Theme,
    cutLeftX?: number,
): string {
    const tint = s.bandIndex % 2 === 0 ? palette.swimlane.rowTintEven : palette.swimlane.rowTintOdd;
    const stroke = palette.swimlane.border;
    const { x, y, width, height } = s.box;
    // A lane of a render cut at a date has no right edge of its own.
    const cutRight = s.cutRight === true;
    if (!openTop && !openBottom) {
        return renderSwimlaneBg(s, palette, cutLeftX);
    }
    const edge = (x1: number, y1: number, x2: number, y2: number, open: boolean): string =>
        tag('line', {
            x1: num(x1),
            y1: num(y1),
            x2: num(x2),
            y2: num(y2),
            stroke,
            'stroke-width': 1,
            'stroke-dasharray': open ? PAGE_BREAK_DASH : null,
        });
    const right = x + width;
    const bot = y + height;
    return tag(
        'g',
        {
            'data-layer': 'swimlane-bg',
            'data-id': s.id ?? null,
            'data-page-break': openTop && openBottom ? 'both' : openTop ? 'top' : 'bottom',
            'data-cut': cutRight ? 'right' : null,
        },
        tag('rect', { x: num(x), y: num(y), width: num(width), height: num(height), fill: tint }) +
            edge(x, y, right, y, openTop) +
            edge(x, bot, right, bot, openBottom) +
            edge(x, y, x, bot, false) +
            (cutRight ? '' : edge(right, y, right, bot, false)) +
            renderOverrunTint(s.overflowBox, palette, cutRight, cutLeftX),
    );
}

// ---- Continuation tabs ------------------------------------------------------

/**
 * The frame tabs of the lanes continued from the page before, stacked from
 * `tabsTop` (outermost first), each outlined dashed. A region's label tab
 * needs nothing here: the region's chrome draws at its cut top, and `tabsTop`
 * is below its head band.
 */
function continuationTabs(
    hosts: ContinuedHost[],
    tabsTop: number,
    continuedLabel: string,
    options: RenderOptions,
    idPrefix: string,
    palette: Theme,
    fonts: FontFamilies,
    inks: ReturnType<typeof footnoteInks>,
): string {
    const parts: string[] = [];
    hosts
        .filter((h) => h.kind === 'lane')
        .forEach((host, k) => {
            if (host.kind !== 'lane' || !host.lane.tab) return;
            const lane = host.lane;
            const tab = lane.tab;
            if (!tab) return;
            const tabY = tabsTop + PAGE_TAB_TOP_PX + k * (FRAME_TAB_HEIGHT_PX + PAGE_TAB_GAP_PX);
            const shift = tabY - PAGE_TAB_TOP_PX - lane.box.y;
            const tabOnly: PositionedSwimlane = {
                ...lane,
                box: { ...lane.box, y: lane.box.y + shift },
                children: [],
                nested: [],
                utilization: null,
                overflowBox: undefined,
                ...(lane.link ? { link: { ...lane.link, y: lane.link.y + shift } } : {}),
            };
            parts.push(
                tag(
                    'g',
                    { 'data-layer': 'continued-tab', 'data-id': lane.id ?? null },
                    `<title>${escText(`${lane.title} ${continuedLabel}`)}</title>` +
                        renderSwimlane(
                            tabOnly,
                            options,
                            idPrefix,
                            palette,
                            fonts,
                            inks,
                            PAGE_BREAK_DASH,
                        ),
                ),
            );
        });
    return parts.join('');
}

// ---- Edges ------------------------------------------------------------------

function isEdge(e: PositionedDependencyEdge | null): e is PositionedDependencyEdge {
    return e !== null;
}

/**
 * An edge on a page: whole when both ends are on it; from the source to the
 * break on the source's page, with no head; from the break to the target, with
 * its head, on the target's page; nothing on a page it only passes through.
 */
function pageEdge(
    e: PositionedDependencyEdge,
    y0: number,
    y1: number,
    palette: Theme,
    cut?: PositionedCut,
): string {
    const pts = e.waypoints;
    if (pts.length < 2) return '';
    const inside = (p: Point): boolean => p.y >= y0 && p.y <= y1;
    const srcIn = inside(pts[0]);
    const tgtIn = inside(pts[pts.length - 1]);
    if (srcIn && tgtIn) return renderEdge(e, palette, cut);
    if (tgtIn) {
        const suffix = clipSuffix(pts, y0, y1);
        return suffix.length >= 2 ? renderEdge({ ...e, waypoints: suffix }, palette, cut) : '';
    }
    if (srcIn) {
        const prefix = clipPrefix(pts, y0, y1);
        return prefix.length >= 2
            ? tag(
                  'g',
                  { 'data-layer': 'edge-stub' },
                  legPaths(prefix, e.slack, palette.dependency.edgeStroke),
              )
            : '';
    }
    return '';
}

/** A region's edge cut the same way, as data (the region renderer draws it). */
function clipEdge(
    e: PositionedDependencyEdge,
    y0: number,
    y1: number,
): PositionedDependencyEdge | null {
    const pts = e.waypoints;
    if (pts.length < 2) return null;
    const inside = (p: Point): boolean => p.y >= y0 && p.y <= y1;
    if (inside(pts[0]) && inside(pts[pts.length - 1])) return e;
    if (inside(pts[pts.length - 1])) {
        const suffix = clipSuffix(pts, y0, y1);
        return suffix.length >= 2 ? { ...e, waypoints: suffix } : null;
    }
    return null;
}

/** Where segment a-b crosses the horizontal line `y`. */
function crossAt(a: Point, b: Point, y: number): Point {
    const t = (y - a.y) / (b.y - a.y);
    return { x: a.x + (b.x - a.x) * t, y };
}

/** The route from its start until it first leaves `[y0, y1]`. */
function clipPrefix(pts: Point[], y0: number, y1: number): Point[] {
    const out: Point[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
        const b = pts[i];
        if (b.y >= y0 && b.y <= y1) {
            out.push(b);
            continue;
        }
        out.push(crossAt(pts[i - 1], b, b.y > y1 ? y1 : y0));
        break;
    }
    return out;
}

/** The route from where it last enters `[y0, y1]` to its end. */
function clipSuffix(pts: Point[], y0: number, y1: number): Point[] {
    return clipPrefix([...pts].reverse(), y0, y1).reverse();
}

// ---- Footnotes --------------------------------------------------------------

/**
 * This page's footnote panel: the whole panel, or for a panel split across
 * pages, a panel holding just this page's entries (with the header repeated).
 */
function footnotePart(
    area: PositionedFootnoteArea,
    page: PageSlice,
): PositionedFootnoteArea | undefined {
    if (!page.footnotes || area.entries.length === 0) return undefined;
    const { from, to } = page.footnotes;
    if (from === 0 && to === area.entries.length) return area;
    const entries = area.entries;
    const header = footnoteEntryTop(entries[0]) - area.box.y;
    const top = footnoteEntryTop(entries[from]);
    const end = to < entries.length ? footnoteEntryTop(entries[to]) : bottomOf(area.box);
    const panelTop = top - header;
    return {
        box: { ...area.box, y: panelTop, height: end - panelTop },
        entries: entries.slice(from, to),
    };
}

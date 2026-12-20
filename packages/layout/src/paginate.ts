// Paged export (specs/paged-export.md D6): cut a positioned roadmap into
// page slices. Every page repeats the head band (everything above the first
// lane) and the foot band (the bottom ticks, the wave legend and the
// attribution); the slices between them are y-ranges of the lane area.
//
// This module knows nothing of PDF, pptx, points or EMU: it takes a page
// height in the model's px and returns y-ranges. The renderer draws each
// slice (`renderPageSvgs`), and export-core's `planPages` picks the scale
// whose page height this is called with.

import { tr } from '@nowline/core';
import {
    ATTRIBUTION_BAND_EXTRA_PX,
    LANE_MARK_INSET_PX,
    LANE_TAB_FOOT_PX,
    laneMarkBox,
    leafLanes,
} from './attribution-slot.js';
import { localeStrings } from './i18n.js';
import { FRAME_TAB_HEIGHT_PX } from './themes/shared.js';
import type {
    BoundingBox,
    PositionedFootnoteEntry,
    PositionedIncludeRegion,
    PositionedItem,
    PositionedRoadmap,
    PositionedSwimlane,
    PositionedTrackChild,
} from './types.js';

/** Where a lane's frame tab sits below the lane's top edge (renderer `swimlanes.ts`). */
export const PAGE_TAB_TOP_PX = 10;
/** Gap between a repeated tab and the content below it, and between stacked tabs. */
export const PAGE_TAB_GAP_PX = 4;
/**
 * A less-breaking cut (between nested lanes, then outside containers) wins
 * only when it fills at least this share of the space left on the page;
 * otherwise the lowest cut of any level does, so a cut near the top of a
 * page doesn't waste the rest of it.
 */
export const LEVEL_PREFERENCE_FILL = 0.5;

export interface PageSlice {
    /** The model y-range of the lane area this page shows. Empty (`y0 === y1`) on a footnotes-only page. */
    y0: number;
    y1: number;
    /**
     * Space added at the top of the slice for the frame tabs of the lanes and
     * regions continued from the previous page, so a repeated tab never sits
     * on a bar. Zero when nothing continues or the tabs clear the content.
     */
    inset: number;
    /** The footnote entries this page shows, `[from, to)`. Absent: none. */
    footnotes?: { from: number; to: number };
    /** Where this page draws the attribution mark; absent on a plan `paginate` did not make. */
    attribution?: PageAttribution;
}

/**
 * Where a page draws the "Powered by nowline" mark (`attribution-position`):
 * `lane`, in the page's last lane's label column at `box` (page coordinates,
 * no shift); `head`, in the header, which every page repeats unshifted;
 * `band`, in the model's bottom band, shifted with the foot band. `extraPx`
 * is the height a band page adds over the model's own foot (a footnotes-only
 * page of a `swimlane` export has no lane to hold the mark, so it takes a band).
 */
export type PageAttribution =
    | { kind: 'lane'; box: BoundingBox }
    | { kind: 'head' }
    | { kind: 'band'; extraPx: number };

export interface PagePlan {
    /** The model's lane area: the first lane's top and the last lane's (or region's) bottom. */
    laneTop: number;
    laneBottom: number;
    pages: PageSlice[];
    /** The page height in model px each slice was packed for. */
    pageHeightPx: number;
    /** The localized suffix a continued lane's accessible name gets (`(continued)`). */
    continuedLabel: string;
    /** Things the reader should know: a row cut at the page edge, a footnote panel split. */
    notices: string[];
    /**
     * Height every page's foot band adds to the model's: the attribution band,
     * when a `swimlane` mark had no room on some lane page and every page
     * draws it at the bottom instead. Zero otherwise; `pageBands` takes it.
     */
    footExtraPx: number;
}

export interface PaginateOptions {
    /** The page's drawable height in model px (the printable height divided by the scale). */
    pageHeightPx: number;
    /** BCP-47 locale for the continuation label. Default `en-US`. */
    locale?: string;
    /**
     * How the footnote panel is placed (m4.20 D7). `flow` (default): entry by
     * entry, from the last lane page on. `block`: the panel counts as one
     * block (whole on the last lane page, else on pages of its own); the page
     * planner counts with it so footnotes never move the scale.
     */
    footnotes?: 'flow' | 'block';
    /**
     * The ids of the swimlanes that each start a new page (`--page-break`, D6
     * "Forced breaks"): a top-level lane, or a lane inside an isolated include
     * region. The first lane on the roadmap does nothing (no empty first page),
     * and a lane taller than a page still breaks inside itself. A set of lane
     * ids, not a flag, so a later swimlane filter can pass the lanes it keeps
     * through the same planner.
     */
    forcedBreaks?: ReadonlySet<string> | readonly string[];
}

/** The vertical bands a page repeats, from the model. */
export interface PageBands {
    laneTop: number;
    laneBottom: number;
    /**
     * The foot band above the footnotes: `[laneBottom, y1)`, where `y1` is the
     * end of what it draws (the bottom ticks, the wave legend). Without
     * footnotes it runs to the canvas bottom and holds the attribution too.
     */
    footA: { y0: number; y1: number };
    /** The gap above the footnote panel, drawn only on a page that shows footnotes. */
    footnoteGap: number;
    /** The footnote panel's y-range, when the roadmap has footnotes. */
    footnotes?: { y0: number; y1: number };
    /** The foot band below the footnotes (the attribution), when the roadmap has footnotes. */
    footB?: { y0: number; y1: number };
}

export type ContinuedHost =
    | { kind: 'lane'; lane: PositionedSwimlane }
    | { kind: 'region'; region: PositionedIncludeRegion };

/** A top-level packing block: a swimlane or an include region. */
type Block =
    | { kind: 'lane'; box: BoundingBox; lane: PositionedSwimlane }
    | { kind: 'region'; box: BoundingBox; region: PositionedIncludeRegion };

/** A place a slice may end inside a block, and how much it breaks. */
interface Cut {
    y: number;
    /** 0: straddles no nested lane or container; 1: inside a nested lane; 2: through a container (drawn open). */
    level: 0 | 1 | 2;
}

/** A vertical extent. */
interface Span {
    top: number;
    bottom: number;
}

/** What a cut must respect inside one block. */
interface BlockShape {
    /** Leaves (bars with their chips and pins), frame tabs and container headers: never cut. */
    solid: Span[];
    /** Containers (groups, parallels): cut only when nothing better fits. */
    containers: Span[];
    /** Nested lanes: cut inside one only when nothing better fits. */
    lanes: Span[];
}

const bottomOf = (b: BoundingBox): number => b.y + b.height;

/**
 * The bands a page repeats. `footExtraPx` (`PagePlan.footExtraPx`) is height
 * the last foot segment adds over the model's, for the attribution band.
 */
export function pageBands(model: PositionedRoadmap, footExtraPx = 0): PageBands {
    const blocks = topLevelBlocks(model);
    const laneTop = blocks.length > 0 ? Math.min(...blocks.map((b) => b.box.y)) : model.chartBox.y;
    const laneBottom =
        blocks.length > 0 ? Math.max(...blocks.map((b) => bottomOf(b.box))) : model.chartBox.y;
    const fn = model.footnotes;
    if (fn.entries.length === 0) {
        return {
            laneTop,
            laneBottom,
            footA: { y0: laneBottom, y1: model.height + footExtraPx },
            footnoteGap: 0,
        };
    }
    const t = model.timeline;
    const contentEnd = Math.min(
        fn.box.y,
        Math.max(
            laneBottom,
            t.bottomTickPanelY !== undefined
                ? t.bottomTickPanelY + (t.bottomTickPanelHeight ?? 0)
                : laneBottom,
            model.waveLegend ? bottomOf(model.waveLegend.box) : laneBottom,
        ),
    );
    return {
        laneTop,
        laneBottom,
        footA: { y0: laneBottom, y1: contentEnd },
        footnoteGap: fn.box.y - contentEnd,
        footnotes: { y0: fn.box.y, y1: bottomOf(fn.box) },
        footB: { y0: bottomOf(fn.box), y1: model.height + footExtraPx },
    };
}

function topLevelBlocks(model: PositionedRoadmap): Block[] {
    const blocks: Block[] = [
        ...model.swimlanes.map((lane): Block => ({ kind: 'lane', box: lane.box, lane })),
        ...model.includes.map((region): Block => ({ kind: 'region', box: region.box, region })),
    ];
    return blocks.sort((a, b) => a.box.y - b.box.y);
}

/**
 * Pack the lane area into slices for pages `pageHeightPx` tall (D6): whole
 * top-level lanes and include regions in document order; a block that doesn't
 * fit starts the next page; a block alone taller than a page breaks inside,
 * between nested lanes first, then between rows, then through a container.
 * Each lane in `forcedBreaks` starts a page too, fit or not (a lane taller
 * than a page still breaks inside itself).
 * Footnotes flow entry by entry from the last lane page on (or, with
 * `footnotes: 'block'`, go on the last page when they fit as one block, else on
 * pages of their own).
 */
export function paginate(model: PositionedRoadmap, options: PaginateOptions): PagePlan {
    const slot = model.attribution.slot;
    if (slot === 'header') return paginateWith(model, options, 'head').plan;
    if (slot === 'bottom') return paginateWith(model, options, 'band').plan;
    // `swimlane`: the mark sits in each lane page's last lane. A lane page with
    // no room for it (its last lane shows only its tab, or the repeated tabs
    // fill it) sends the whole export to the band, so every page agrees and
    // the page count does too; an explicit slot says so.
    const lanes = paginateWith(model, options, 'lane');
    if (lanes.noRoom.length === 0) return lanes.plan;
    const band = paginateWith(model, options, 'band');
    if (model.attribution.requested === 'swimlane') {
        band.plan.notices.push(
            tr(options.locale ?? 'en-US', 'NL.I1009', {
                slot: 'swimlane',
                pages: drawnPages(lanes.plan.pages, lanes.noRoom, band.plan.pages),
            }),
        );
    }
    return band.plan;
}

/**
 * The page numbers (1-based, ascending) the user sees for the lane pass's
 * `noRoom` pages. The band pass that draws is packed against a shorter body
 * (it holds the band's extra height), so its cuts, and the page count, can
 * differ from the lane pass's: a lane pass index names the wrong slide. Each
 * page with no room is named by the drawn page that now holds the bottom of
 * its last lane.
 */
function drawnPages(
    lanePages: readonly PageSlice[],
    noRoom: readonly number[],
    drawn: readonly PageSlice[],
): number[] {
    const numbers = noRoom.map((i) => {
        const y = lanePages[i].y1;
        const at = drawn.findIndex((p) => p.y0 < y && y <= p.y1);
        return at >= 0 ? at + 1 : drawn.length;
    });
    return [...new Set(numbers)].sort((a, b) => a - b);
}

/** How the pages of one pass draw the attribution mark. */
type AttributionMode = 'lane' | 'head' | 'band';

function paginateWith(
    model: PositionedRoadmap,
    options: PaginateOptions,
    mode: AttributionMode,
): { plan: PagePlan; noRoom: number[] } {
    // The band the model did not reserve: a `swimlane` export that fell back to it.
    const footExtraPx =
        mode === 'band' && model.attribution.slot !== 'bottom' ? ATTRIBUTION_BAND_EXTRA_PX : 0;
    // A footnotes-only page has no lane to hold a lane mark: it takes a band of its own.
    const footnotePageExtraPx = mode === 'lane' ? ATTRIBUTION_BAND_EXTRA_PX : 0;
    const bands = pageBands(model, footExtraPx);
    const { laneTop, laneBottom } = bands;
    const body = pageBody(bands, options.pageHeightPx);
    const notices: string[] = [];
    const noRoom: number[] = [];
    const plan = (pages: PageSlice[]): { plan: PagePlan; noRoom: number[] } => {
        assignAttribution(model, pages, mode, laneTop, noRoom);
        return {
            plan: {
                laneTop,
                laneBottom,
                pages,
                pageHeightPx: options.pageHeightPx,
                continuedLabel: localeStrings(options.locale ?? 'en-US').pageContinued,
                notices,
                footExtraPx,
            },
            noRoom,
        };
    };
    if (body <= 0) {
        // Not even the head and foot bands fit: one page, drawn as it is.
        return plan([{ y0: laneTop, y1: laneBottom, inset: 0, ...allFootnotes(model) }]);
    }

    const blocks = topLevelBlocks(model);
    const forced: ReadonlySet<string> = new Set(options.forcedBreaks ?? []);
    const pages: PageSlice[] = [];
    let y0 = laneTop;
    let inset = 0;
    let i = 0;
    while (i < blocks.length) {
        const block = blocks[i];
        const blockEnd = i + 1 < blocks.length ? blocks[i + 1].box.y : laneBottom;
        if (y0 < block.box.y && startsPage(block, forced)) {
            // A listed lane starts its page even when it would fit on this one.
            pages.push({ y0, y1: block.box.y, inset });
            y0 = block.box.y;
            inset = 0;
            continue;
        }
        // A listed lane inside a region ends the page just above it.
        const forcedCut = innerForcedCuts(block, forced).find((y) => y > y0);
        const end = forcedCut ?? blockEnd;
        const avail = body - inset;
        if (end - y0 <= avail) {
            if (forcedCut === undefined) {
                i++;
                continue;
            }
            pages.push({ y0, y1: forcedCut, inset });
            y0 = forcedCut;
            inset = continuationInsetFor(model, y0, body);
            continue;
        }
        if (y0 < block.box.y) {
            // The page holds earlier blocks: this one starts the next page.
            pages.push({ y0, y1: block.box.y, inset });
            y0 = block.box.y;
            inset = 0;
            continue;
        }
        // The block, or what is left of it, is taller than a page: cut inside.
        const limit = y0 + avail;
        let cut = chooseCut(blockCuts(block), y0, limit);
        if (cut === undefined) {
            cut = limit;
            notices.push(
                `a row in "${blockTitle(block)}" is taller than a page; it is cut at the page edge`,
            );
        }
        pages.push({ y0, y1: cut, inset });
        y0 = cut;
        inset = continuationInsetFor(model, cut, body);
    }
    pages.push({ y0, y1: laneBottom, inset });

    const bodies = { lane: body, footnoteOnly: body - footnotePageExtraPx };
    if (options.footnotes === 'block') {
        placeFootnotesAsBlock(model, bands, bodies, pages, notices);
    } else {
        placeFootnotes(model, bands, bodies, pages, notices);
    }
    return plan(pages);
}

/**
 * True when `block` must start a page: a listed top-level lane, or an include
 * region whose first lane is listed (the region's chrome sits above that lane,
 * so the region itself starts the page).
 */
function startsPage(block: Block, forced: ReadonlySet<string>): boolean {
    if (forced.size === 0) return false;
    if (block.kind === 'lane') return block.lane.id !== undefined && forced.has(block.lane.id);
    const first = firstNestedLane(block.region);
    return first?.id !== undefined && forced.has(first.id);
}

function firstNestedLane(region: PositionedIncludeRegion): PositionedSwimlane | undefined {
    return region.nestedSwimlanes.reduce<PositionedSwimlane | undefined>(
        (top, lane) => (top === undefined || lane.box.y < top.box.y ? lane : top),
        undefined,
    );
}

/**
 * The tops, in order, of the listed lanes inside an include region after its
 * first lane: each is a forced cut (a page starts there), with the region's
 * continuation as at any cut between its lanes. The first lane is
 * {@link startsPage}'s.
 */
function innerForcedCuts(block: Block, forced: ReadonlySet<string>): number[] {
    if (forced.size === 0 || block.kind !== 'region') return [];
    const first = firstNestedLane(block.region);
    return block.region.nestedSwimlanes
        .filter((lane) => lane !== first && lane.id !== undefined && forced.has(lane.id))
        .map((lane) => lane.box.y)
        .sort((a, b) => a - b);
}

/** The lane space on a page: its height less the head band and the foot band without footnotes. */
export function pageBody(bands: PageBands, pageHeightPx: number): number {
    const footA = bands.footA.y1 - bands.footA.y0;
    const footB = bands.footB ? bands.footB.y1 - bands.footB.y0 : 0;
    return pageHeightPx - bands.laneTop - footA - footB;
}

function allFootnotes(model: PositionedRoadmap): Pick<PageSlice, 'footnotes'> {
    const n = model.footnotes.entries.length;
    return n > 0 ? { footnotes: { from: 0, to: n } } : {};
}

function blockTitle(block: Block): string {
    return block.kind === 'lane' ? block.lane.title : block.region.label;
}

/**
 * Where the slice from `y0` ends, by `limit`: the lowest cut of the
 * least-breaking level that fills {@link LEVEL_PREFERENCE_FILL} of the space,
 * else the lowest cut of any level.
 */
function chooseCut(cuts: Cut[], y0: number, limit: number): number | undefined {
    const fits = cuts.filter((c) => c.y > y0 && c.y <= limit);
    if (fits.length === 0) return undefined;
    const lowest = (cs: Cut[]): number => Math.max(...cs.map((c) => c.y));
    for (const level of [0, 1] as const) {
        const at = fits.filter((c) => c.level <= level);
        if (at.length > 0 && lowest(at) - y0 >= LEVEL_PREFERENCE_FILL * (limit - y0)) {
            return lowest(at);
        }
    }
    return lowest(fits);
}

// ---- Cut candidates ------------------------------------------------------

function blockCuts(block: Block): Cut[] {
    const shape: BlockShape = { solid: [], containers: [], lanes: [] };
    if (block.kind === 'lane') {
        collectLane(block.lane, shape, true);
    } else {
        // The region's chrome and marker row sit above its first lane.
        const lanes = block.region.nestedSwimlanes;
        const first = lanes.length > 0 ? Math.min(...lanes.map((l) => l.box.y)) : block.box.y;
        shape.solid.push({ top: block.box.y, bottom: first });
        for (const lane of lanes) collectLane(lane, shape, false);
    }
    return cutsBetween(shape, block.box);
}

function collectLane(lane: PositionedSwimlane, shape: BlockShape, top: boolean): void {
    if (!top) shape.lanes.push({ top: lane.box.y, bottom: bottomOf(lane.box) });
    if (lane.tab) {
        shape.solid.push({
            top: lane.box.y,
            bottom: lane.box.y + PAGE_TAB_TOP_PX + FRAME_TAB_HEIGHT_PX + PAGE_TAB_GAP_PX,
        });
    }
    for (const c of lane.children) collectChild(c, shape);
    for (const n of lane.nested) collectLane(n, shape, false);
}

function collectChild(c: PositionedTrackChild, shape: BlockShape): void {
    if (c.kind === 'item') {
        shape.solid.push(itemSpan(c));
        return;
    }
    shape.containers.push({ top: c.box.y, bottom: bottomOf(c.box) });
    // A container's header row (its title, owner, bracket, footnotes) stays
    // with its first row of children.
    shape.solid.push({
        top: c.box.y,
        bottom: Math.max(c.box.y + Math.max(c.headerHeight, 1), firstRowBottom(c.children)),
    });
    for (const child of c.children) collectChild(child, shape);
}

/** The bottom of the first row of `children`, through nested containers' own first rows. */
function firstRowBottom(children: PositionedTrackChild[]): number {
    if (children.length === 0) return Number.NEGATIVE_INFINITY;
    const top = (c: PositionedTrackChild): number =>
        c.kind === 'item' ? itemSpan(c).top : c.box.y;
    const first = Math.min(...children.map(top));
    let bottom = Number.NEGATIVE_INFINITY;
    for (const c of children) {
        if (top(c) > first + 1) continue;
        bottom = Math.max(
            bottom,
            c.kind === 'item'
                ? itemSpan(c).bottom
                : Math.max(c.box.y + c.headerHeight, firstRowBottom(c.children)),
        );
    }
    return bottom;
}

/** An item's whole vertical footprint: its bar, chips outside it, inline-date pins, its overrun tail. */
export function itemSpan(item: PositionedItem): Span {
    let top = item.box.y;
    let bot = bottomOf(item.box);
    const take = (t: number, b: number): void => {
        top = Math.min(top, t);
        bot = Math.max(bot, b);
    };
    for (const chip of item.labelChips) take(chip.box.y, bottomOf(chip.box));
    for (const pin of item.inlineDatePins ?? []) {
        take(pin.glyphTopLeft.y, pin.glyphTopLeft.y + pin.glyphSize);
    }
    if (item.overflowBox) take(item.overflowBox.y, bottomOf(item.overflowBox));
    return { top, bottom: bot };
}

/** The middle of every gap between solid spans, ranked by what a cut there passes through. */
function cutsBetween(shape: BlockShape, box: BoundingBox): Cut[] {
    const spans = [...shape.solid].sort((a, b) => a.top - b.top);
    const cuts: Cut[] = [];
    let reach = box.y;
    for (const s of spans) {
        if (s.top > reach) cuts.push(rank((reach + s.top) / 2, shape));
        reach = Math.max(reach, s.bottom);
    }
    return cuts.filter((c) => c.y > box.y && c.y < bottomOf(box));
}

function rank(y: number, shape: BlockShape): Cut {
    const straddles = (s: Span): boolean => s.top < y && y < s.bottom;
    if (shape.containers.some(straddles)) return { y, level: 2 };
    if (shape.lanes.some(straddles)) return { y, level: 1 };
    return { y, level: 0 };
}

// ---- Continuations --------------------------------------------------------

/**
 * The lanes (with a tab) and regions a cut at `y` passes through, outermost
 * first. A lane inside a region with nothing left below the cut (the cut fell
 * in its bottom padding) is no host: its tab would sit over nothing (m4.20 D4).
 */
export function continuedHosts(model: PositionedRoadmap, y: number): ContinuedHost[] {
    const inside = (b: BoundingBox): boolean => b.y < y && y < bottomOf(b);
    const hosts: ContinuedHost[] = [];
    const walk = (lanes: PositionedSwimlane[], inRegion: boolean): void => {
        for (const lane of lanes) {
            if (!inside(lane.box)) continue;
            if (lane.tab && !(inRegion && !hasContentBelow(lane, y))) {
                hosts.push({ kind: 'lane', lane });
            }
            walk(lane.nested, inRegion);
        }
    };
    walk(model.swimlanes, false);
    for (const region of model.includes) {
        if (!inside(region.box)) continue;
        hosts.push({ kind: 'region', region });
        walk(region.nestedSwimlanes, true);
    }
    return hosts;
}

/** True when a lane, or a lane nested in it, has an item or container reaching below `y`. */
function hasContentBelow(lane: PositionedSwimlane, y: number): boolean {
    const below = (c: PositionedTrackChild): boolean =>
        c.kind === 'item' ? itemSpan(c).bottom > y : bottomOf(c.box) > y;
    return lane.children.some(below) || lane.nested.some((n) => hasContentBelow(n, y));
}

/**
 * The height of a region's repeated head on a continuation: its chrome and
 * marker row, down to the first nested lane's top (m4.20 D2).
 */
export function regionContinuationBand(region: PositionedIncludeRegion): number {
    const lanes = region.nestedSwimlanes;
    if (lanes.length === 0) return 0;
    return Math.max(0, Math.min(...lanes.map((l) => l.box.y)) - region.box.y);
}

/** The model x-range of a continued host's repeated tab. */
export function hostTabSpan(host: ContinuedHost): { x0: number; x1: number } {
    if (host.kind === 'lane') {
        const tab = host.lane.tab;
        return tab ? { x0: tab.tabX, x1: tab.tabX + tab.tabW } : { x0: 0, x1: 0 };
    }
    // The region's chrome tab starts near its left edge; its width follows the label.
    const x0 = host.region.box.x;
    return { x0, x1: x0 + Math.max(120, host.region.label.length * 7 + 24) };
}

/**
 * {@link continuationInset} for a slice of a page `body` tall. A repeated head
 * that takes more than half the body leaves too little to advance by (none at
 * all when it is the whole body, and the loop would never end): such a page is
 * drawn without it.
 */
function continuationInsetFor(model: PositionedRoadmap, cut: number, body: number): number {
    const inset = continuationInset(model, cut);
    return inset > body / 2 ? 0 : inset;
}

/**
 * How far the slice starting at `cut` moves down. A continued region reserves
 * its head band (chrome and marker row, `regionContinuationBand`), and the
 * repeated lane tabs (stacked, outermost first, below the band) clear the
 * first content under them. The region's own tab is part of the band, so it
 * is not counted among the lane tabs.
 */
function continuationInset(model: PositionedRoadmap, cut: number): number {
    const hosts = continuedHosts(model, cut);
    if (hosts.length === 0) return 0;
    const region = hosts.find((h) => h.kind === 'region');
    const band = region ? regionContinuationBand(region.region) : 0;
    const laneHosts = hosts.filter((h) => h.kind === 'lane');
    if (laneHosts.length === 0) return Math.ceil(band);
    const need = PAGE_TAB_TOP_PX + laneHosts.length * (FRAME_TAB_HEIGHT_PX + PAGE_TAB_GAP_PX);
    const x0 = Math.min(...laneHosts.map((h) => hostTabSpan(h).x0));
    const x1 = Math.max(...laneHosts.map((h) => hostTabSpan(h).x1));
    let firstTop = Number.POSITIVE_INFINITY;
    const visit = (c: PositionedTrackChild): void => {
        if (c.kind === 'item') {
            const s = itemSpan(c);
            const right = Math.max(c.box.x + c.box.width, c.decorationsRightX);
            if (s.top >= cut && c.box.x < x1 && right > x0) firstTop = Math.min(firstTop, s.top);
            return;
        }
        if (c.box.y >= cut && c.box.x < x1 && c.box.x + c.box.width > x0) {
            firstTop = Math.min(firstTop, c.box.y);
        }
        for (const child of c.children) visit(child);
    };
    const lanes = (ls: PositionedSwimlane[]): void => {
        for (const l of ls) {
            for (const c of l.children) visit(c);
            lanes(l.nested);
        }
    };
    lanes(model.swimlanes);
    for (const r of model.includes) lanes(r.nestedSwimlanes);
    return Math.ceil(band + Math.max(0, need - (firstTop - cut)));
}

// ---- Attribution ------------------------------------------------------------

/** The space a page offers lane content, and a footnotes-only page (less: it holds a band). */
interface PageBodies {
    lane: number;
    footnoteOnly: number;
}

/**
 * Say where each page draws the attribution mark. `head` repeats with the
 * head band; `band` is the model's bottom band. `lane` puts it in the page's
 * last lane (`lanePageMark`); a footnotes-only page has no lane and takes a
 * band, and a lane page with no room is recorded in `noRoom` (the caller
 * re-packs the export in band mode).
 */
function assignAttribution(
    model: PositionedRoadmap,
    pages: PageSlice[],
    mode: AttributionMode,
    laneTop: number,
    noRoom: number[],
): void {
    pages.forEach((page, i) => {
        if (mode === 'head') {
            page.attribution = { kind: 'head' };
        } else if (mode === 'band') {
            page.attribution = { kind: 'band', extraPx: 0 };
        } else if (page.y1 <= page.y0) {
            page.attribution = { kind: 'band', extraPx: ATTRIBUTION_BAND_EXTRA_PX };
        } else {
            const box = lanePageMark(model, page, laneTop);
            if (box) page.attribution = { kind: 'lane', box };
            else noRoom.push(i);
        }
    });
}

/**
 * The `swimlane` mark's box on a lane page, in page coordinates, or undefined
 * when it has no room. The last lane is the leaf with the greatest visible
 * bottom (the later on a tie); the mark sits at its bottom-left, aligned with
 * its tab, and must clear the tab: the lane's own when it starts on this page,
 * its repeated tab when it continues from the one before.
 */
export function lanePageMark(
    model: PositionedRoadmap,
    page: Pick<PageSlice, 'y0' | 'y1' | 'inset'>,
    laneTop: number,
): BoundingBox | undefined {
    const { y0, y1, inset } = page;
    const dy = laneTop + inset - y0;
    let last: PositionedSwimlane | undefined;
    let lastBottom = Number.NEGATIVE_INFINITY;
    for (const lane of leafLanes(model.swimlanes, model.includes)) {
        const visibleBottom = Math.min(bottomOf(lane.box), y1);
        if (visibleBottom <= Math.max(lane.box.y, y0)) continue;
        if (visibleBottom >= lastBottom) {
            last = lane;
            lastBottom = visibleBottom;
        }
    }
    if (!last) return undefined;
    const box = laneMarkBox(last.box, lastBottom + dy);
    let clearOf: number;
    if (last.box.y >= y0) {
        clearOf = last.box.y + dy + (last.tab ? LANE_TAB_FOOT_PX : LANE_MARK_INSET_PX);
    } else {
        const hosts = continuedHosts(model, y0);
        const region = hosts.find((h) => h.kind === 'region');
        const laneHosts = hosts.filter((h) => h.kind === 'lane');
        const k = laneHosts.findIndex((h) => h.lane === last);
        const head = laneTop + (region ? regionContinuationBand(region.region) : 0);
        clearOf =
            k >= 0
                ? head +
                  PAGE_TAB_TOP_PX +
                  k * (FRAME_TAB_HEIGHT_PX + PAGE_TAB_GAP_PX) +
                  FRAME_TAB_HEIGHT_PX +
                  6
                : laneTop + inset + LANE_MARK_INSET_PX;
    }
    return box.y + 1e-9 >= clearOf ? box : undefined;
}

// ---- Footnotes ------------------------------------------------------------

/** The top of an entry's rows: its region heading, else its first line, less the row's ascent. */
export function footnoteEntryTop(e: PositionedFootnoteEntry): number {
    return (e.regionHeadingY ?? e.titleLines[0]?.y ?? e.y) - 12;
}

/**
 * Flow the footnote entries from the last lane page on (m4.20 D7, the final
 * plan; `block` counts instead). Each page takes entries while its lane slice,
 * inset, the panel's gap and header, and the entries so far fit the body; the
 * rest continue on the next page, which repeats the header. An entry taller
 * than a page goes alone, with a notice. A region's heading stays with its
 * first entry (`footnoteEntryTop` starts at the heading).
 */
function placeFootnotes(
    model: PositionedRoadmap,
    bands: PageBands,
    bodies: PageBodies,
    pages: PageSlice[],
    notices: string[],
): void {
    const entries = model.footnotes.entries;
    if (!bands.footnotes || entries.length === 0) return;
    const tops = entries.map(footnoteEntryTop);
    const header = bands.footnoteGap + tops[0] - bands.footnotes.y0;
    const panelBottom = bands.footnotes.y1;
    /** The height of the part `[from, to)`: the gap and header, then the entries to the next one's top (or the panel's bottom). */
    const partHeight = (from: number, to: number): number =>
        header + (to < entries.length ? tops[to] : panelBottom) - tops[from];
    const take = (from: number, room: number): number => {
        let to = from;
        while (to < entries.length && partHeight(from, to + 1) <= room) to++;
        return to;
    };

    const last = pages[pages.length - 1];
    let from = take(0, bodies.lane - (last.y1 - last.y0 + last.inset));
    if (from > 0) last.footnotes = { from: 0, to: from };
    const at = last.y1;
    while (from < entries.length) {
        let to = take(from, bodies.footnoteOnly);
        if (to === from) {
            to = from + 1;
            notices.push(
                `footnote ${entries[from].number} is taller than a page; it goes alone on a page of its own`,
            );
        }
        pages.push({ y0: at, y1: at, inset: 0, footnotes: { from, to } });
        from = to;
    }
}

/**
 * The counting mode (`footnotes: 'block'`): the panel is one block, whole on
 * the last lane page when it fits, else on a page of its own, or in parts when
 * taller than a page. This is the page count the scale search has always used.
 */
function placeFootnotesAsBlock(
    model: PositionedRoadmap,
    bands: PageBands,
    bodies: PageBodies,
    pages: PageSlice[],
    notices: string[],
): void {
    const entries = model.footnotes.entries;
    if (!bands.footnotes || entries.length === 0) return;
    const panel = bands.footnoteGap + bands.footnotes.y1 - bands.footnotes.y0;
    const last = pages[pages.length - 1];
    if (last.y1 - last.y0 + last.inset + panel <= bodies.lane) {
        last.footnotes = { from: 0, to: entries.length };
        return;
    }
    const at = last.y1;
    if (panel <= bodies.footnoteOnly) {
        pages.push({ y0: at, y1: at, inset: 0, footnotes: { from: 0, to: entries.length } });
        return;
    }
    // A panel taller than a page breaks between entries; each part repeats the panel's header.
    const tops = entries.map(footnoteEntryTop);
    const header = bands.footnoteGap + tops[0] - bands.footnotes.y0;
    let from = 0;
    let parts = 0;
    while (from < entries.length) {
        let to = from + 1;
        while (to < entries.length) {
            const partBottom = to + 1 < entries.length ? tops[to + 1] : bands.footnotes.y1;
            if (header + (partBottom - tops[from]) > bodies.footnoteOnly) break;
            to++;
        }
        pages.push({ y0: at, y1: at, inset: 0, footnotes: { from, to } });
        parts++;
        from = to;
    }
    notices.push(`the footnotes are taller than a page; they continue over ${parts} pages`);
}

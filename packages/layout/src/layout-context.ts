// Layout context — shared internal types used by the layout phases
// (`phases/`) and the node files under `nodes/`. Extracted so per-entity
// nodes (e.g. `swimlane-node.ts`) can type their inputs without importing
// the phases that drive them.

import {
    type EntityProperty,
    type GroupBlock,
    type ItemDeclaration,
    isTeamDeclaration,
    type LabelDeclaration,
    type ParallelBlock,
    type ResolvedConfig,
    type ResolvedContent,
    type SymbolDeclaration,
    type TeamDeclaration,
} from '@nowline/core';
import type { AxisColumns } from './axis-columns.js';
import type { BandScale } from './band-scale.js';
import { type BreakRefLookup, breakRefLookup } from './break-inputs.js';
import { type resolveCalendar, resolveSizes } from './calendar.js';
import { DEFAULT_LOCALE, localeStrings } from './i18n.js';
import { JournaledMap } from './journaled-map.js';
import type { FootnoteIndex } from './nodes/footnote-node.js';
import type { RoadmapSchedule, ScheduledSpan } from './schedule.js';
import {
    isAuthoredStyleEmpty,
    resolveAuthoredStyle,
    type StyleContext,
} from './style-resolution.js';
import type { Theme } from './themes/shape.js';
import type { TimeScale } from './time-scale.js';
import type {
    AuthoredStyle,
    MarkerRowPlacement,
    Point,
    PositionedItem,
    PositionedTimelineScale,
    PositionedTrackChild,
    ResolvedSize,
    SlackCorridor,
} from './types.js';
import type { WaveLayoutState } from './wave-layout.js';
import type { WorkingCalendar } from './working-calendar.js';

/** Slim accumulator used while sequencing items into a track. */
export interface TrackCursor {
    /**
     * Where the next item begins, in time: the last child's duration end
     * (a block's latest track end), never a caption spill. A bar spans
     * exactly its dates, so this is also its painted end
     * (specs/true-width-layout.md §3.1).
     */
    x: number;
    /**
     * Where the child placed last begins, in time: an item's start date, a
     * block's earliest child start. A container's bracket and body open
     * here (specs/true-width-layout.md §3.3).
     */
    startX: number;
    /** Top edge of the current row. */
    y: number;
    /** Accumulated height of the track. */
    height: number;
}

export function newCursor(x: number, y: number): TrackCursor {
    return { x, startX: x, y, height: 0 };
}

/**
 * The working-day duration the day schedule gave `item`. Every item engine A
 * lays out is in `schedule.byNode` (the main lanes and the first-level
 * isolated regions it draws), so a miss is an invariant violation, a
 * schedule built for another roadmap or a walker that skipped a node, and
 * throws instead of falling back to a second derivation that could drift.
 */
export function scheduledItemDays(ctx: LayoutContext, item: ItemDeclaration): number {
    const scheduled = ctx.schedule.byNode.get(item);
    if (!scheduled) {
        throw new Error(
            `layout: item "${item.name ?? item.title ?? '(unnamed)'}" is not in the day schedule`,
        );
    }
    return scheduled.days;
}

/**
 * Footnotes whose `on:` names `id`, as 1-based numbers, ascending. Empty
 * for an entity with no id. Footnotes attach only through `on:` on the
 * footnote (specs/dsl.md), so every host that draws superscripts (item,
 * swimlane, wave, group, parallel, anchor, milestone) reads them here.
 */
export function footnoteNumbersOn(
    id: string | undefined,
    ctx: Pick<LayoutContext, 'footnoteIndex' | 'footnoteHosts'>,
): number[] {
    if (!id) return [];
    const numbers = new Set<number>();
    for (const [fid, hosts] of ctx.footnoteHosts.entries()) {
        if (!hosts.includes(id)) continue;
        const n = ctx.footnoteIndex.get(fid);
        if (n !== undefined) numbers.add(n);
    }
    return [...numbers].sort((a, b) => a - b);
}

/**
 * Shared layout state passed through the per-entity sequencers and
 * Renderable nodes. Owns the resolved calendar/timeline/style scope plus
 * the running entity-edge maps that `after:` / `before:` references read.
 */
export interface LayoutContext {
    cal: ReturnType<typeof resolveCalendar>;
    /**
     * The roadmap's day schedule (engine C), shared by the main lanes and
     * every isolated region's context. Item durations in working days come
     * from `schedule.byNode` (`scheduledItemDays`), never from re-deriving
     * them against the sizes (specs/scheduler-unification.md §3.4).
     */
    schedule: RoadmapSchedule;
    /**
     * The locale's `Paused {start} to {end}` line template, for the hover
     * tooltip of an item with breaks (specs/break.md §7).
     */
    breakPaused: string;
    styleCtx: StyleContext;
    sizes: Map<string, ResolvedSize>;
    labels: Map<string, LabelDeclaration>;
    /** Every team by id, the ones nested in another team included. */
    teams: Map<string, TeamDeclaration>;
    persons: Map<string, import('@nowline/core').PersonDeclaration>;
    /**
     * Custom `symbol` declarations from `ResolvedConfig.symbols`. Used by
     * `resolveCapacityIcon` (in `capacity.ts`) to dereference custom symbol
     * ids like `capacity-icon:budget` to the symbol's `unicode:` payload.
     * Empty when the file declares no symbols.
     */
    symbols: Map<string, SymbolDeclaration>;
    /** The styled vocabulary: each entry's authored style (`VocabularyStyles`). */
    vocabularyStyles: VocabularyStyles;
    footnoteIndex: Map<string, number>;
    /** For each footnote id, the list of `on:` host ids it references. */
    footnoteHosts: Map<string, string[]>;
    timeline: PositionedTimelineScale;
    scale: TimeScale;
    calendar: WorkingCalendar;
    /**
     * The natural axis as tick columns, for the caption cap at the chart's
     * end (`measureItem`). Shared by the main lanes and every isolated
     * region; omitted by contexts built outside the place phase, which then
     * cap no caption.
     */
    axisColumns?: AxisColumns;
    /**
     * How far left of the uncut render placement lays everything out: the
     * start bound's shift (`MeasuredRoadmap.axis.shiftX`, specs/render-from.md
     * D4 (a)), 0 without one. The few placement rules that compare a
     * time-axis x with chrome fixed to the canvas (a lane's title tab) add
     * it back, so the layout stays the uncut one translated.
     */
    axisShiftX: number;
    bandScale: BandScale;
    entityLeftEdges: JournaledMap<string, number>;
    entityRightEdges: JournaledMap<string, number>;
    /**
     * Engine C's span of every named item, group and parallel in this
     * context's scope. An `after:` or `before:` naming work not placed yet
     * (a later swimlane, a later parallel track) reads it, since the edge
     * maps hold only what is placed (`aheadEdgeX`).
     */
    aheadSpans: ReadonlyMap<string, ScheduledSpan>;
    /**
     * Resolves a break's anchor, milestone and wave references to their
     * declarations, so engine A marks the same breaks errored (BK7) as
     * engine C (`breakStatusOf`).
     */
    breakRefs: BreakRefLookup;
    /**
     * Midpoint per MARKER (anchor or milestone), on the marker row.
     * Dependency arrows from a marker start on its cut line at this `x`.
     * Items are not in this map: their attach geometry is derived from
     * `placedItems`.
     */
    entityMidpoints: Map<string, Point>;
    /**
     * The ids of the anchors and milestones this context's file declares.
     * A milestone's slack or overrun arrow from one of them starts on its
     * row in the marker band, which only the final pack knows, so
     * placement records the marker instead of a y.
     */
    markerIds: ReadonlySet<string>;
    /**
     * Every placed item, keyed by its draw key (the explicit id, or the
     * synthetic handle of an id-less item; see `syntheticItemKey`). The
     * value is the same `PositionedItem` object the positioned model
     * carries, so it always holds the item's FINAL box, however many
     * times a retroactive row growth or a marker-band growth moved it
     * down after placement. Dependency-arrow ports and slack-arrow attach
     * points are derived from that box when the arrows are built (see
     * `item-port-geometry.ts`), never captured as absolute coordinates
     * while the item is placed.
     */
    placedItems: JournaledMap<string, PositionedItem>;
    /**
     * Flow key for each item, used to dedupe milestone slack arrows.
     * A "flow" is the deepest enclosing single-track container —
     * swimlane root, sequential group, or one parallel sub-track.
     * Two items share a flowKey iff they share that container path
     * (file order already encodes their ordering, so only the
     * latest predecessor in each flow contributes a slack arrow).
     */
    itemFlowKey: JournaledMap<string, string>;
    /**
     * The flow key currently being built by the swimlane walk.
     * Container nodes (`SwimlaneNode`, `GroupNode`, `ParallelNode`)
     * push their own segment onto this string before recursing into
     * children and restore it afterward. `sequenceItem` reads this
     * value to populate `itemFlowKey`.
     */
    currentFlowKey: string;
    /**
     * Horizontal arrow corridors that the swimlane row-packer must avoid.
     * Empty during the first layout pass; populated from the first
     * pass's milestones and consulted on the second pass so the binding
     * predecessor (and any unrelated overlapping item) drops to a row
     * whose Y does not match the corridor.
     */
    slackCorridors: SlackCorridor[];
    /**
     * Marker-row placement (row index + label box + side). While lanes
     * are placed it holds a copy of the measure phase's pre-pack of every
     * date-pinned anchor and milestone; finalize then replaces it with the
     * final pack (f5), which adds after-only milestones and the calendar
     * runs, before milestones are positioned (f6) and anchors built (f10).
     */
    markerRowPlacements: Map<string, MarkerRowPlacement>;
    /**
     * The chart's top. Placement lays the chart out in local coordinates,
     * with the top at 0; finalize translates every placed y once, by the
     * final top, when the header rows above it stop growing (f7), and
     * sets this to that top. A region's context keeps its local value.
     */
    chartTopY: number;
    chartBottomY: number;
    /**
     * Y coordinate at the bottom of the last swimlane / include region.
     * Distinct from `chartBottomY`, which extends through any mirrored
     * bottom timeline tick panel. Marker cut-lines (anchors, milestones)
     * stop here so they never invade the bottom date strip; the now-line
     * uses the wider `chartBottomY` (or the bottom panel's bottom edge)
     * to thread the entire timeline strip.
     */
    swimlaneBottomY: number;
    /**
     * Monotonic counters for id-less `parallel` / `group` blocks. Each
     * swimlane-loop pass resets both to zero; blocks without an explicit
     * `name` receive internal flow-key handles (`parallel-1`, `group-1`, …).
     * These handles are not referenceable from `after:` / `before:` / `on:`.
     */
    nextParallelId: number;
    nextGroupId: number;
    /**
     * Wave barrier state (specs/waves.md §8.4), shared by the main lanes
     * and every isolated region's context. Undefined when the roadmap
     * declares no waves.
     */
    waves?: WaveLayoutState;
}

/**
 * `teams` plus every team nested in one of them, so an `owner:` naming a
 * nested team resolves to its title. The resolved content keys only the
 * file's top-level declarations. A top-level id wins over a nested one.
 */
export function withNestedTeams(teams: Map<string, TeamDeclaration>): Map<string, TeamDeclaration> {
    const out = new Map(teams);
    const visit = (team: TeamDeclaration): void => {
        for (const member of team.content) {
            if (!isTeamDeclaration(member)) continue;
            if (member.name && !out.has(member.name)) out.set(member.name, member);
            visit(member);
        }
    };
    for (const team of teams.values()) visit(team);
    return out;
}

/**
 * The authored style (`resolveAuthoredStyle`) of each size, person, team and
 * status that has one, by id: an owner name and a size token in an item's
 * meta line, a lane tab's owner, and a status's bar tint, border colour, dot
 * and caption colour draw it. An unstyled entry is absent.
 */
export interface VocabularyStyles {
    sizes: ReadonlyMap<string, AuthoredStyle>;
    persons: ReadonlyMap<string, AuthoredStyle>;
    teams: ReadonlyMap<string, AuthoredStyle>;
    statuses: ReadonlyMap<string, AuthoredStyle>;
}

export function vocabularyStyles(
    content: Pick<ResolvedContent, 'sizes' | 'persons' | 'statuses'>,
    teams: ReadonlyMap<string, TeamDeclaration>,
    styleCtx: StyleContext,
): VocabularyStyles {
    const styled = (
        entityType: string,
        decls: ReadonlyMap<string, { properties: EntityProperty[] }>,
    ): Map<string, AuthoredStyle> => {
        const out = new Map<string, AuthoredStyle>();
        for (const [id, decl] of decls) {
            const style = resolveAuthoredStyle(entityType, decl.properties, styleCtx);
            if (!isAuthoredStyleEmpty(style)) out.set(id, style);
        }
        return out;
    };
    return {
        sizes: styled('size', content.sizes),
        persons: styled('person', content.persons),
        teams: styled('team', teams),
        statuses: styled('status', content.statuses),
    };
}

/** The per-file half of a context: the root file, or an isolated region. */
export interface ContextSource {
    config: Pick<ResolvedConfig, 'styles' | 'defaults' | 'symbols' | 'colors'>;
    content: Pick<
        ResolvedContent,
        | 'sizes'
        | 'labels'
        | 'teams'
        | 'persons'
        | 'statuses'
        | 'anchors'
        | 'milestones'
        | 'swimlanes'
        | 'waves'
    >;
}

/**
 * Build a `LayoutContext` for the root file or for an isolated region.
 * `chart` passes the chart extents through unchanged: the root sets
 * `chartTopY` to the local top 0 with both bottoms at 0, a region sets all
 * three y fields to its inner start. The canvas width is not part of a
 * context: placement never reads it (finalize owns the `CanvasExtent`).
 * A region passes its own footnote index, numbered on after the host's,
 * and no marker placements. The caller seeds
 * the wave edges.
 */
export function createLayoutContext(
    source: ContextSource,
    shared: {
        theme: Theme;
        cal: ReturnType<typeof resolveCalendar>;
        schedule: RoadmapSchedule;
        timeline: PositionedTimelineScale;
        scale: TimeScale;
        calendar: WorkingCalendar;
        axisColumns?: AxisColumns;
        axisShiftX?: number;
        bandScale: BandScale;
        waves?: WaveLayoutState;
        breakPaused?: string;
    },
    chart: Pick<LayoutContext, 'chartTopY' | 'chartBottomY' | 'swimlaneBottomY'>,
    init: {
        footnotes?: FootnoteIndex;
        markerRowPlacements?: Map<string, MarkerRowPlacement>;
    },
): LayoutContext {
    const styleCtx: StyleContext = {
        theme: shared.theme,
        styles: source.config.styles,
        defaults: source.config.defaults,
        labels: source.content.labels,
        colors: source.config.colors,
    };
    const teams = withNestedTeams(source.content.teams);
    return {
        cal: shared.cal,
        schedule: shared.schedule,
        breakPaused: shared.breakPaused ?? localeStrings(DEFAULT_LOCALE).breakPaused,
        styleCtx,
        // Each file declares its own sizes, resolved under the host's
        // calendar so a region's sized items render at the host's
        // pixels-per-day scale.
        sizes: resolveSizes(source.content.sizes, shared.cal),
        labels: source.content.labels,
        teams,
        persons: source.content.persons,
        symbols: source.config.symbols,
        vocabularyStyles: vocabularyStyles(source.content, teams, styleCtx),
        footnoteIndex: init.footnotes?.index ?? new Map(),
        footnoteHosts: init.footnotes?.hosts ?? new Map(),
        timeline: shared.timeline,
        scale: shared.scale,
        calendar: shared.calendar,
        ...(shared.axisColumns ? { axisColumns: shared.axisColumns } : {}),
        axisShiftX: shared.axisShiftX ?? 0,
        bandScale: shared.bandScale,
        entityLeftEdges: new JournaledMap(),
        entityRightEdges: new JournaledMap(),
        aheadSpans: shared.schedule.spansByContent.get(source.content) ?? new Map(),
        breakRefs: breakRefLookup(source.content, shared.schedule.plan),
        entityMidpoints: new Map(),
        markerIds: new Set([...source.content.anchors.keys(), ...source.content.milestones.keys()]),
        placedItems: new JournaledMap(),
        itemFlowKey: new JournaledMap(),
        currentFlowKey: '',
        slackCorridors: [],
        markerRowPlacements: init.markerRowPlacements ?? new Map(),
        chartTopY: chart.chartTopY,
        chartBottomY: chart.chartBottomY,
        swimlaneBottomY: chart.swimlaneBottomY,
        nextParallelId: 0,
        nextGroupId: 0,
        // Wave floors are dates projected with the unclamped scale
        // (specs/waves.md §5.1); a region shares the host's wave state
        // (§8.4) so its lanes are floored and accumulate into the same pass.
        ...(shared.waves ? { waves: shared.waves } : {}),
    };
}

/**
 * The helpers the place phase injects into the nodes. Everything else a
 * node needs it imports; `sequenceOne` (`nodes/sequence-one.ts`) stays
 * injected because it dispatches to `GroupNode` and `ParallelNode`, which
 * call it for their nested blocks: importing it there would form a cycle
 * (specs/layout-phases.md §3.8, §8 decision 4).
 */
export interface LayoutHelpers {
    sequenceOne: (
        child: ItemDeclaration | GroupBlock | ParallelBlock,
        cursor: TrackCursor,
        ctx: LayoutContext,
        /** Minimum height of every bar on the child's first row (`row-equalize.ts`). */
        firstRowBarFloor?: number,
    ) => PositionedTrackChild;
}

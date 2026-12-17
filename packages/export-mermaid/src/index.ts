// Markdown+Mermaid exporter.
//
// Spec: specs/handoffs/m2c.md § 6 "Markdown+Mermaid".
// Decisions:
//   - Resolution 4 (Mermaid loss discipline): drops are silent in the gantt
//     block; a trailing `%%` comment enumerates dropped features with stable
//     counts; `--strict` does NOT escalate.
//   - Lossy export policy: succeeds on any valid AST regardless of `--strict`.
//
// Output shape:
//   # <Roadmap title>
//
//   <description paragraph if any>
//
//   ```mermaid
//   gantt
//       title <title>
//       dateFormat YYYY-MM-DD
//       excludes saturday, sunday     (only when the open week has days off)
//       section <swimlane>
//       <Task name>: <status>, <id>, <after-or-date>, <duration>
//   ```
//
//   <%% lossy comment %%>
//
// Calendar (specs/working-calendar.md §8): the file's calendar comes from
// engine C (`scheduleRoadmap`, built once per export). `excludes` lists the
// open week's non-working days, Monday first, so Mermaid counts `Nd` in
// working days; every duration is engine C's `days` written as `Nd` (a
// full-calendar `4w` is `28d`). Mermaid never checks a task's explicit start
// against `excludes`, so the dates this exporter derives are working days:
// the roadmap start is snapped to its first working day, and a wave-end
// milestone is the first working day at or after the wave's exclusive end.
// Declared anchor and milestone dates are written as given.
//
// Every emitted task carries an explicit start token (`after <id>` or an
// absolute `YYYY-MM-DD` date). Mermaid's positional task parser strips a
// leading status keyword (`done`/`active`/`crit`/`milestone`) and then reads
// the remaining comma fields as `[start, duration]` (2 fields) or
// `[id, start, duration]` (3 fields). A task that named an id but omitted the
// start (`:done, my-id, 2w`) collapses to two fields after the status strip,
// so Mermaid mis-reads the id as a start date and throws `Invalid date: my-id`
// at render time. To keep an explicit id we therefore MUST emit a start token:
//   - `after <ids>`: the declared `after:` deps (a group or parallel id
//     expanded to the tasks that end it; neither is a Mermaid task), then the
//     lane chain: the previous item in the lane, or every track end when it
//     follows a parallel; a first child also gets its group's or parallel's
//     own `after:`. Engine C starts an item at `max(prevEnd, ...after)`.
//   - with none of those, a lane/track leader -> the roadmap start date
//   - a member of wave k >= 2 also gets `after <wave k-1 id>`: appended to
//     its `after` token, or replacing a lane/track leader's start date
//     (specs/waves.md §10)
// This mirrors Nowline's default "each item starts after the preceding item in
// its lane" semantics (specs/rendering.md § Item Bars).
//
// An item with a break that opens a gap (specs/break.md §8) is one task per
// stretch, `{id}-1` to `{id}-N`, titled `{title} (k/N)`: a Gantt task has no
// gap. The first part starts as the item would; later parts start on engine
// C's date and last their stretch's days. The item's id, for `after` tokens and
// lane chaining, is its last part. Each pause counts once as `break-fixed`.
//
// Task ids are unique per export (`assignTaskIds`): Mermaid keeps the last
// task per id, so two title-only `Design` items must not both be `design`.

import type {
    AnchorDeclaration,
    GroupBlock,
    GroupContent,
    ItemDeclaration,
    MilestoneDeclaration,
    ParallelBlock,
    SwimlaneContent,
    SwimlaneDeclaration,
    WavePlan,
} from '@nowline/core';
import { isGroupBlock, isParallelBlock } from '@nowline/core';
import {
    floatingMilestoneIds,
    ignoredMilestoneAfterIds,
    nonTargetIds,
    parseIsoDate,
    type TrackNode,
    trackChildren,
    trackNodes,
} from '@nowline/core/internal';
import type { DefaultLines, ExportInputs, PropertyHost } from '@nowline/export-core';
import {
    displayLabel,
    getProp,
    getProps,
    hasProp,
    roadmapTitle,
    withDefaults,
} from '@nowline/export-core';
import {
    type CalendarException,
    calendarExceptions,
    type RoadmapSchedule,
    scheduleRoadmap,
    type WorkingCalendar,
} from '@nowline/layout';

import { daysToMermaid } from './duration.js';

export interface MermaidOptions {
    /** Append the trailing `%%` lossy comment. Defaults to true. */
    lossyComment?: boolean;
}

interface DropCounts {
    labels: number;
    footnote: number;
    remaining: number;
    owner: number;
    before: number;
    parallel: number;
    group: number;
    nestedSwimlanes: number;
    description: number;
    style: number;
    /** Wave start floors (a wave's `after:`); Mermaid has no "no earlier than". */
    waveFloor: number;
    /** Days a `working` exception opens inside a closed week; Mermaid has no `includes`. */
    workingDay: number;
    /**
     * Pauses of an item split by `break`: each later part is fixed to engine
     * C's date, so a pause that followed a wave or an anchor no longer does.
     */
    breakFixed: number;
    /** `after:` terms naming a floating milestone, which layout reads nothing from (NL.W1101). */
    afterFloating: number;
}

function emptyCounts(): DropCounts {
    return {
        labels: 0,
        footnote: 0,
        remaining: 0,
        owner: 0,
        before: 0,
        parallel: 0,
        group: 0,
        nestedSwimlanes: 0,
        description: 0,
        style: 0,
        waveFloor: 0,
        workingDay: 0,
        breakFixed: 0,
        afterFloating: 0,
    };
}

/**
 * Mutable per-lane chaining cursor. `prevIds` are the ids the NEXT sequential
 * task should start after: one item, or every track end after a parallel.
 * Empty means "anchor at the roadmap start date" (lane / parallel-track leader).
 */
interface Chain {
    prevIds: string[];
}

/**
 * Wave barrier context (specs/waves.md §10): the plan, for membership, and
 * each wave's end milestone id by 1-based index. Undefined without waves.
 */
interface WaveCtx {
    plan: WavePlan;
    /** `names[k - 1]` is wave k's declared id, as the schedule keys it. */
    names: readonly string[];
    /** `ids[k - 1]` is wave k's end milestone task id: its id, aliased when a tag word. */
    ids: readonly string[];
}

/** What every item line reads besides its own lane chain. */
interface EmitCtx {
    /** The roadmap start, on a working day (`YYYY-MM-DD`). */
    startDate: string;
    schedule: RoadmapSchedule;
    waves: WaveCtx | undefined;
    /** Each named group and parallel, which `after:` expands to its end tasks. */
    containers: ReadonlyMap<string, GroupBlock | ParallelBlock>;
    /** Each named swimlane, which `after:` expands to its end tasks like a group's. */
    lanes: ReadonlyMap<string, SwimlaneDeclaration>;
    /**
     * Declared ids no schedule reads (a person, team, label, size, status,
     * footnote or the roadmap): `after:` drops them, as layout does, rather
     * than pass them on as task ids.
     */
    nonTargets: ReadonlySet<string>;
    /**
     * Milestones with no `date:`. Layout places them after all work, so the
     * `after:` of an item, group, parallel or swimlane that names one reads
     * nothing and is dropped; a milestone's own `after:` is read.
     */
    floating: ReadonlySet<string>;
    /**
     * By milestone, the floating milestones in its own `after:` that are
     * declared after it: layout has no day for them yet, so the term is dropped.
     */
    ignoredAfter: ReadonlyMap<MilestoneDeclaration, ReadonlySet<string>>;
    /** Every task's Mermaid id, unique within the export. */
    ids: TaskIds;
    /**
     * The task id a reference by explicit id resolves to, where it differs from
     * the id itself: the last part of an item split by a break, or the alias of
     * an id that is a gantt tag word. `after:` and the lane chain read it; any
     * other entity has no entry.
     */
    lastParts: ReadonlyMap<string, string>;
    /** The part ids of each item split by a break, in order; see `assignTaskIds`. */
    parts: PartIds;
    /** The `default <entity>` lines; `default item status:` reaches a task. */
    defaults: DefaultLines;
}

/** A declaration emitted as a Mermaid task (a wave end milestone aside). */
type TaskEntity = AnchorDeclaration | ItemDeclaration | MilestoneDeclaration;

/** Each task entity's Mermaid id; see `assignTaskIds`. */
type TaskIds = ReadonlyMap<TaskEntity, string>;

/** The ids of an item's parts, by item; an item with no gap has no entry. */
type PartIds = ReadonlyMap<TaskEntity, readonly string[]>;

export function exportMermaid(inputs: ExportInputs, options: MermaidOptions = {}): string {
    const ast = inputs.ast;
    const title = roadmapTitle(ast.roadmapDecl ?? undefined);
    const schedule =
        inputs.schedule ?? scheduleRoadmap(ast, inputs.resolved, { today: inputs.today });
    const { working } = schedule.calendar;
    const startDate = formatIsoDate(working.dateAtWorkingIndex(resolveStartDate(inputs), 0));
    const drops = emptyCounts();

    const out: string[] = [];
    out.push(`# ${title}`);
    out.push('');
    out.push('```mermaid');
    out.push('gantt');
    out.push(`    title ${escapeMermaidText(title)}`);
    out.push('    dateFormat YYYY-MM-DD');
    const exceptions = calendarExceptions(
        working,
        inputs.model.timeline.startDate,
        inputs.model.timeline.endDate,
    );
    const excludes = [...excludedWeekdays(working), ...excludedDates(exceptions)];
    if (excludes.length > 0) out.push(`    excludes ${excludes.join(', ')}`);
    drops.workingDay += workingDayCount(exceptions);

    // Footnotes are file-level; counted once.
    drops.footnote += ast.roadmapEntries.filter((e) => e.$type === 'FootnoteDeclaration').length;

    // Anchors → milestone entries (Mermaid doesn't support standalone anchors).
    const anchors = ast.roadmapEntries.filter(
        (e): e is AnchorDeclaration => e.$type === 'AnchorDeclaration',
    );
    const swimlanes = ast.roadmapEntries.filter(
        (e): e is SwimlaneDeclaration => e.$type === 'SwimlaneDeclaration',
    );
    const milestones = ast.roadmapEntries.filter(
        (e): e is MilestoneDeclaration => e.$type === 'MilestoneDeclaration',
    );
    const items = laneItems(swimlanes);
    const partCount = (entity: TaskEntity): number =>
        entity.$type === 'ItemDeclaration' ? partsOf(schedule, entity) : 1;
    const waveNames = schedule.plan?.waves.map((w) => w.name as string) ?? [];
    const waveIds = waveTaskIds(
        waveNames,
        [...anchors, ...items, ...milestones].flatMap((e) => (e.name ? [e.name] : [])),
    );
    const { ids, parts } = assignTaskIds([...anchors, ...items, ...milestones], waveIds, partCount);
    const lastParts = new Map<string, string>();
    // By explicit id, the task id a reference resolves to: the last part of a
    // split item, or the alias of an id that is a gantt tag word.
    for (const entity of [...anchors, ...items, ...milestones]) {
        if (!entity.name) continue;
        const own = parts.get(entity);
        const id = own ? own[own.length - 1] : taskIdOf(entity, ids);
        if (id !== entity.name) lastParts.set(entity.name, id);
    }
    waveNames.forEach((name, i) => {
        if (waveIds[i] !== name) lastParts.set(name, waveIds[i]!);
    });
    if (anchors.length > 0) {
        out.push('    section Anchors');
        for (const anchor of anchors) {
            // Anchors are date markers; fall back to the roadmap start when an
            // anchor omits `date:` so Mermaid always sees a valid start token.
            const date = getProp(anchor, 'date') ?? startDate;
            const id = taskIdOf(anchor, ids);
            out.push(`    ${escapeTaskName(displayLabel(anchor))} :milestone, ${id}, ${date}, 0d`);
        }
    }

    // Waves → one end milestone per wave, dated from the day schedule.
    const waves = emitWaves(schedule, drops, out, startDate, waveIds);

    // Swimlanes → sections; their items become tasks.
    const ctx: EmitCtx = {
        startDate,
        schedule,
        waves,
        containers: namedContainers(swimlanes),
        lanes: new Map(
            swimlanes.flatMap((lane) => (lane.name ? [[lane.name, lane] as const] : [])),
        ),
        nonTargets: nonTargetIds(ast),
        floating: floatingMilestoneIds(ast),
        ignoredAfter: ignoredMilestoneAfterIds(ast),
        ids,
        parts,
        lastParts,
        defaults: inputs.resolved.config.defaults,
    };
    // Each written term counts once, however the lane chain carries it.
    for (const node of [...swimlanes, ...trackNodes(swimlanes)]) {
        for (const ref of getProps(node, 'after')) {
            if (ctx.floating.has(ref)) drops.afterFloating += 1;
        }
    }
    // A milestone's own `after:` is read, except a floating milestone declared
    // after it (layout resolves milestones in declaration order).
    for (const [milestone, ignored] of ctx.ignoredAfter) {
        drops.afterFloating += getProps(milestone, 'after').filter((ref) =>
            ignored.has(ref),
        ).length;
    }
    for (const lane of swimlanes) {
        emitSwimlane(lane, [lane.name ?? slugify(displayLabel(lane))], drops, out, ctx);
    }

    // Top-level milestones.
    if (milestones.length > 0) {
        out.push('    section Milestones');
        for (const m of milestones) {
            emitMilestone(m, drops, out, ctx);
        }
    }

    out.push('```');

    if (options.lossyComment !== false) {
        const summary = formatDrops(drops);
        if (summary) {
            out.push('');
            out.push(summary);
        }
    }

    return out.join('\n');
}

/**
 * `section Waves` (specs/waves.md §10): `{title} (wave end) :milestone, {id},
 * {date}, 0d` per wave, in declaration order. The date is the first working
 * day at or after `E_k`, the wave's exclusive end from the day schedule: the
 * instant Mermaid starts a task `after` the milestone, so `after:build` and
 * the barrier tokens both open on the barrier, and on a working day, since
 * Mermaid never moves an explicit date off an excluded day. Start floors
 * cannot be expressed and are counted as drops. Returns undefined, emitting
 * nothing, when the roadmap has no waves.
 */
function emitWaves(
    schedule: RoadmapSchedule,
    drops: DropCounts,
    out: string[],
    startDate: string,
    ids: readonly string[],
): WaveCtx | undefined {
    const plan = schedule.plan;
    if (!plan) return undefined;
    const { working } = schedule.calendar;
    const names = plan.waves.map((w) => w.name as string);
    out.push('    section Waves');
    plan.waves.forEach((w, i) => {
        const end = schedule.waves?.get(names[i]!)?.end;
        const date = end ? formatIsoDate(working.dateAtWorkingIndex(end, 0)) : startDate;
        out.push(
            `    ${escapeTaskName(displayLabel(w))} (wave end) :milestone, ${ids[i]}, ${date}, 0d`,
        );
        if (getProps(w, 'after').length > 0) drops.waveFloor += 1;
    });
    return { plan, names, ids };
}

function emitSwimlane(
    lane: SwimlaneDeclaration,
    breadcrumb: readonly string[],
    drops: DropCounts,
    out: string[],
    ctx: EmitCtx,
): void {
    const sectionLabel = breadcrumb.join('.');
    out.push(`    section ${escapeMermaidText(sectionLabel)}`);
    // Each lane starts its own sequential chain; the first non-`after` item
    // anchors at the roadmap start date.
    const chain: Chain = { prevIds: [] };
    // A lane's own `after:` joins its first child, as a group's does.
    joinContainerAfter(lane, chain, ctx);
    if (getProps(lane, 'before').length > 0) drops.before += 1;
    for (const child of lane.content) {
        emitSwimlaneChild(child, breadcrumb, drops, out, chain, ctx);
    }
    // Nested swimlanes — count for the lossy report.
    // SwimlaneContent doesn't include nested swimlanes per the grammar, so
    // there's nothing to recurse into here. If `nested` lives on the
    // roadmap-level layout model, that's a separate count tracked elsewhere.
}

function emitSwimlaneChild(
    child: SwimlaneContent,
    breadcrumb: readonly string[],
    drops: DropCounts,
    out: string[],
    chain: Chain,
    ctx: EmitCtx,
): void {
    if (child.$type === 'ItemDeclaration') {
        emitItem(child, drops, out, chain, ctx);
        return;
    }
    if (child.$type === 'GroupBlock') {
        drops.group += 1;
        emitGroup(child, breadcrumb, drops, out, chain, ctx);
        return;
    }
    if (child.$type === 'ParallelBlock') {
        drops.parallel += 1;
        emitParallel(child, breadcrumb, drops, out, chain, ctx);
        return;
    }
    if (child.$type === 'DescriptionDirective') {
        drops.description += 1;
        return;
    }
}

function emitGroup(
    group: GroupBlock,
    breadcrumb: readonly string[],
    drops: DropCounts,
    out: string[],
    chain: Chain,
    ctx: EmitCtx,
): void {
    // A group is a visual container within a lane — its items continue the
    // lane's sequential chain, which its own `after:` joins for the first child.
    joinContainerAfter(group, chain, ctx);
    if (getProps(group, 'before').length > 0) drops.before += 1;
    for (const child of group.content as GroupContent[]) {
        if (child.$type === 'ItemDeclaration') {
            emitItem(child, drops, out, chain, ctx);
        } else if (child.$type === 'GroupBlock') {
            drops.group += 1;
            emitGroup(child, breadcrumb, drops, out, chain, ctx);
        } else if (child.$type === 'ParallelBlock') {
            drops.parallel += 1;
            emitParallel(child, breadcrumb, drops, out, chain, ctx);
        } else if (child.$type === 'DescriptionDirective') {
            drops.description += 1;
        }
    }
}

function emitParallel(
    parallel: ParallelBlock,
    breadcrumb: readonly string[],
    drops: DropCounts,
    out: string[],
    chain: Chain,
    ctx: EmitCtx,
): void {
    // Tracks run concurrently: each starts from the parallel's entry point
    // (the lane cursor as it was on entry, joined by the parallel's own
    // `after:`), not after the previous track.
    joinContainerAfter(parallel, chain, ctx);
    if (getProps(parallel, 'before').length > 0) drops.before += 1;
    const entryIds = chain.prevIds;
    for (const child of parallel.content) {
        if (child.$type === 'ItemDeclaration') {
            emitItem(child, drops, out, { prevIds: entryIds }, ctx);
        } else if (child.$type === 'GroupBlock') {
            drops.group += 1;
            emitGroup(child, breadcrumb, drops, out, { prevIds: entryIds }, ctx);
        } else if (child.$type === 'ParallelBlock') {
            drops.parallel += 1;
            emitParallel(child, breadcrumb, drops, out, { prevIds: entryIds }, ctx);
        } else if (child.$type === 'DescriptionDirective') {
            drops.description += 1;
        }
    }
    // After the block, the lane continues after every track's end: Mermaid's
    // `after a b` starts at the latest of them, where engine C ends a parallel.
    chain.prevIds = endTaskIds(parallel, ctx);
}

/**
 * Adds a group's or parallel's own `after:` ids to the chain its first children
 * start from. Engine C starts a container at `max(prevEnd, ...after)`, and
 * neither container is a Mermaid task, so its first children carry both. An
 * inline date stays dropped: as an id it would name no task, and a leader with
 * no other id would start on the day the chart renders.
 */
function joinContainerAfter(
    container: SwimlaneDeclaration | GroupBlock | ParallelBlock,
    chain: Chain,
    ctx: EmitCtx,
): void {
    const refs = getProps(container, 'after').filter((raw) => !parseIsoDate(raw));
    chain.prevIds = union(chain.prevIds, expandAfter(refs, ctx));
}

/** An entity's `after:` terms, less an inline date before the roadmap start (NL.E0413 drops it). */
function liveAfterTerms(host: PropertyHost, ctx: EmitCtx): string[] {
    const start = parseIsoDate(ctx.startDate);
    return getProps(host, 'after').filter((raw) => {
        const date = parseIsoDate(raw);
        return !date || !start || date >= start;
    });
}

function emitItem(
    item: ItemDeclaration,
    drops: DropCounts,
    out: string[],
    chain: Chain,
    ctx: EmitCtx,
): void {
    // `default item` may supply `status:` and `labels:` (specs/dsl.md § Defaults).
    const applied = withDefaults('item', item, ctx.defaults);
    countDrops(item, applied, drops);
    const id = taskIdOf(item, ctx.ids);
    const status = mapStatus(getProp(applied, 'status'));
    const after = expandAfter(liveAfterTerms(item, ctx), ctx);
    const scheduled = ctx.schedule.byNode.get(item);
    const natural = startTokenFor(
        after,
        chain,
        ctx.startDate,
        previousWaveOf(item, ctx.waves, scheduled?.waves),
    );
    // A pause that covers the item's start delays it, and Mermaid's `after`
    // cannot follow a break: the first task takes engine C's date instead.
    const startPauses = scheduled?.breakWindows?.filter((w) => w?.overStart).length ?? 0;
    drops.breakFixed += startPauses;
    const start = scheduled && startPauses > 0 ? formatIsoDate(scheduled.start) : natural;
    const stretches = scheduled?.stretches;

    if (!stretches) {
        const duration = daysToMermaid(scheduled?.days) ?? '1d';
        const meta = [status, id, start, duration].filter((s) => s !== '').join(', ');
        out.push(`    ${escapeTaskName(displayLabel(item))} :${meta}`);
        // Advance the lane cursor so the next sequential item chains after this one.
        chain.prevIds = [id];
        return;
    }

    // A Gantt task has no gap, so each stretch is a task of its own (specs/
    // break.md §8). The first starts as the item would (or, after a pause over
    // the start, on engine C's date); each later one on engine C's date, since
    // Mermaid cannot follow the wave or anchor that ended the pause. The item's
    // id, for `after` and the lane, is the last part.
    drops.breakFixed += stretches.length - 1;
    const name = escapeTaskName(displayLabel(item));
    stretches.forEach((stretch, k) => {
        const partTaskId = partIdsOf(item, ctx.parts)[k];
        const startToken = k === 0 ? start : formatIsoDate(stretch.start);
        const meta = [status, partTaskId, startToken, daysToMermaid(stretch.days) ?? '1d']
            .filter((s) => s !== '')
            .join(', ');
        out.push(`    ${name} (${k + 1}/${stretches.length}) :${meta}`);
    });
    chain.prevIds = [partIdsOf(item, ctx.parts)[stretches.length - 1]];
}

/** The number of tasks an item exports as: its stretches, or 1 without a gap. */
function partsOf(schedule: RoadmapSchedule, item: ItemDeclaration): number {
    return schedule.byNode.get(item)?.stretches?.length ?? 1;
}

/** The ids of an item's parts, as `assignTaskIds` allocated them. */
function partIdsOf(item: ItemDeclaration, parts: PartIds): readonly string[] {
    const ids = parts.get(item);
    if (!ids) throw new Error(`no part ids for ${displayLabel(item)}`);
    return ids;
}

function emitMilestone(
    milestone: MilestoneDeclaration,
    drops: DropCounts,
    out: string[],
    ctx: EmitCtx,
): void {
    const id = taskIdOf(milestone, ctx.ids);
    const date = getProp(milestone, 'date');
    const ignored = ctx.ignoredAfter.get(milestone);
    const terms = liveAfterTerms(milestone, ctx).filter((ref) => !ignored?.has(ref));
    const after = expandAfter(terms, ctx, new Set(), true);
    const placed = ctx.schedule.milestoneByNode.get(milestone);
    let start: string;
    if (date) {
        start = date;
    } else if (after.length > 0) {
        start = `after ${after.join(' ')}`;
    } else if (ignored && placed) {
        // Every term was dropped: write the day the chart gives it, since
        // Mermaid would start a task with no start where the line above ends.
        start = formatIsoDate(placed);
    } else {
        // A milestone with neither a date nor predecessors still needs a start
        // token; anchor it at the roadmap start so Mermaid renders it.
        start = ctx.startDate;
    }
    out.push(`    ${escapeTaskName(displayLabel(milestone))} :milestone, ${id}, ${start}, 0d`);
    if (hasProp(milestone, 'style')) drops.style += 1;
}

/**
 * Start token for a task: `after` its declared `after:` deps and the lane chain
 * (the previous item, every track end after a parallel), deduplicated, as
 * engine C starts it at `max(prevEnd, ...after)`. A member of wave k >= 2 also
 * waits for wave k-1's end milestone (`barrier`). Mermaid's `after a b` starts
 * at the latest of them. With none, a lane or track leader anchors at the
 * roadmap start date. Always non-empty so Mermaid never mis-reads the task id
 * as a start date; a leader's start date gives way to the barrier, which is
 * never earlier.
 */
function startTokenFor(
    after: readonly string[],
    chain: Chain,
    startDate: string,
    barrier?: string,
): string {
    const deps = union(union(after, chain.prevIds), barrier ? [barrier] : []);
    return deps.length > 0 ? `after ${deps.join(' ')}` : startDate;
}

/** `a` then the ids of `b` it lacks, in order. */
function union(a: readonly string[], b: readonly string[]): string[] {
    return [...a, ...b.filter((id) => !a.includes(id))];
}

/** Words Mermaid's gantt lexer reads as task tags (case-sensitively), so never as a task id. */
const GANTT_TAG_WORDS: ReadonlySet<string> = new Set([
    'active',
    'done',
    'crit',
    'milestone',
    'vert',
]);

/**
 * Task ids for the wave end milestones: a wave's own id, or the first free
 * `{id}-2`, `{id}-3`, ... when its id is a gantt tag word, which the
 * lexer would read as a tag. Index k - 1 is wave k's.
 */
function waveTaskIds(waveNames: readonly string[], entityNames: readonly string[]): string[] {
    const taken = new Set<string>([...waveNames, ...entityNames, ...GANTT_TAG_WORDS]);
    return waveNames.map((name) => {
        if (!GANTT_TAG_WORDS.has(name)) return name;
        let id = name;
        for (let n = 2; taken.has(id); n++) id = `${name}-${n}`;
        taken.add(id);
        return id;
    });
}

/**
 * A Mermaid id for every task entity, unique within the export: Mermaid keeps
 * one task per id, so a repeated id sends `after` to whichever task came last.
 * An explicit id is its own. A title-only entity takes its title's slug, or the
 * first free `-2`, `-3`, ... suffix of it, in emission order, never taking an
 * explicit id or a wave id wherever that is declared (as core keys title-only
 * declarations, specs/dsl.md § Identifiers). Mermaid shares one id space
 * across anchors, waves, items and milestones, so one map covers them all.
 *
 * An item split by a break also needs one id per part. Explicit ids stay as
 * written, so it is the parts that move: `{id}-1` to `{id}-N` when all are
 * free, else `{id}-part1` to `{id}-partN`, else a longer `{id}-part_` base,
 * until none collides with an explicit id, a wave id, or another allocation
 * (specs/break.md decision 49). All of an item's parts share one base.
 */
function assignTaskIds(
    entities: readonly TaskEntity[],
    waveIds: readonly string[],
    partCount: (entity: TaskEntity) => number = () => 1,
): { ids: TaskIds; parts: PartIds } {
    const taken = new Set<string>([...waveIds, ...GANTT_TAG_WORDS]);
    for (const entity of entities) if (entity.name) taken.add(entity.name);

    // An explicit id that is a gantt tag word would be read as a
    // tag, not an id: give it a free alias, used everywhere the id is written.
    const explicitId = new Map<TaskEntity, string>();
    for (const entity of entities) {
        if (!entity.name) continue;
        let id = entity.name;
        if (GANTT_TAG_WORDS.has(id)) {
            for (let n = 2; taken.has(id) || id === entity.name; n++) id = `${entity.name}-${n}`;
            taken.add(id);
        }
        explicitId.set(entity, id);
    }

    const parts = new Map<TaskEntity, string[]>();
    const allocateParts = (entity: TaskEntity, id: string): void => {
        const count = partCount(entity);
        if (count <= 1) return;
        for (let n = 0; ; n++) {
            const base = n === 0 ? `${id}-` : `${id}-part${'_'.repeat(n - 1)}`;
            const ids = Array.from({ length: count }, (_, k) => `${base}${k + 1}`);
            if (ids.some((p) => taken.has(p))) continue;
            for (const p of ids) taken.add(p);
            parts.set(entity, ids);
            return;
        }
    };
    for (const entity of entities) {
        if (entity.name) allocateParts(entity, explicitId.get(entity) as string);
    }

    const ids = new Map<TaskEntity, string>();
    for (const entity of entities) {
        if (entity.name) {
            ids.set(entity, explicitId.get(entity) as string);
            continue;
        }
        const base = slugify(displayLabel(entity));
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        taken.add(id);
        allocateParts(entity, id);
        ids.set(entity, id);
    }
    return { ids, parts };
}

/** Every item under `lanes`, in emission order. */
function laneItems(lanes: readonly SwimlaneDeclaration[]): ItemDeclaration[] {
    return [...trackNodes(lanes)].filter(
        (node): node is ItemDeclaration => !isGroupBlock(node) && !isParallelBlock(node),
    );
}

/** A task entity's Mermaid id, as `assignTaskIds` gave it. */
function taskIdOf(entity: TaskEntity, ids: TaskIds): string {
    const id = ids.get(entity);
    if (id === undefined) throw new Error(`no Mermaid id for ${displayLabel(entity)}`);
    return id;
}

/** Every named group and parallel under `lanes`, by id. */
function namedContainers(
    lanes: readonly SwimlaneDeclaration[],
): Map<string, GroupBlock | ParallelBlock> {
    const out = new Map<string, GroupBlock | ParallelBlock>();
    for (const node of trackNodes(lanes)) {
        if ((isGroupBlock(node) || isParallelBlock(node)) && node.name) out.set(node.name, node);
    }
    return out;
}

/**
 * `after:` ids with each group and parallel replaced by the tasks that end it,
 * without duplicates. Neither container is a Mermaid task, and Mermaid starts
 * a task with an unknown `after` id on the day it renders. Engine C ends a
 * group at its last child's end and a parallel at its latest track end;
 * Mermaid's `after a b` starts at the latest end of the tasks it names, so the
 * expansion lands on the same day. A floating milestone is dropped as a
 * non-target is (layout reads no `after:` on it), except in a milestone's own
 * `after:` (`keepFloating`), which layout resolves in declaration order.
 */
function expandAfter(
    after: readonly string[],
    ctx: EmitCtx,
    seen: ReadonlySet<string> = new Set(),
    keepFloating = false,
): string[] {
    const out: string[] = [];
    for (const ref of after) {
        if (seen.has(ref)) continue; // a loop is rule 25's error; do not chase it
        // A swimlane ends where its last child does, as a group does.
        const container = ctx.containers.get(ref) ?? ctx.lanes.get(ref);
        // A declared id nothing schedules against is no task: drop it.
        if (!container && ctx.nonTargets.has(ref)) continue;
        if (!keepFloating && ctx.floating.has(ref)) continue;
        let ids = container ? endTaskIds(container, ctx) : [ctx.lastParts.get(ref) ?? ref];
        // A container with no work ends where it starts, at its own `after:` ids.
        if (container && ids.length === 0) {
            const own = getProps(container, 'after').filter((raw) => !parseIsoDate(raw));
            ids = expandAfter(own, ctx, new Set([...seen, ref]));
        }
        for (const id of ids) {
            if (!out.includes(id)) out.push(id);
        }
    }
    return out;
}

/** The task ids that end a track node: an item, a group's or swimlane's last child, or every parallel track. */
function endTaskIds(
    node: TrackNode | SwimlaneDeclaration,
    ctx: Pick<EmitCtx, 'ids' | 'parts'>,
): string[] {
    if (isGroupBlock(node) || node.$type === 'SwimlaneDeclaration') {
        const last = trackChildren(node).at(-1);
        return last ? endTaskIds(last, ctx) : [];
    }
    if (isParallelBlock(node)) return trackChildren(node).flatMap((n) => endTaskIds(n, ctx));
    // An item split by a break ends with its last part.
    const own = ctx.parts.get(node);
    return [own ? own[own.length - 1] : taskIdOf(node, ctx.ids)];
}

/**
 * The previous wave's id for a member of wave k >= 2; undefined otherwise. An
 * item with breaks is a member of the wave its work starts in
 * (`ScheduledItem.waves[0]`): a break can move all of it into a later wave than
 * the static `memberWave` (specs/break.md §4.2).
 */
function previousWaveOf(
    item: ItemDeclaration,
    waves: WaveCtx | undefined,
    scheduledWaves?: readonly string[],
): string | undefined {
    if (!waves) return undefined;
    const k = scheduledWaves
        ? scheduledWaves.length > 0
            ? waves.names.indexOf(scheduledWaves[0]) + 1 || undefined
            : undefined
        : waves.plan.memberWave(item);
    return k !== undefined && k >= 2 ? waves.ids[k - 2] : undefined;
}

/**
 * Absolute anchor date for lane leaders. Prefers the roadmap's declared
 * `start:`, falling back to the layout-computed timeline start (always
 * present) so the export renders even when the source omits `start:`. An
 * impossible `start:` (`2026-02-30`, NL.E0405) falls back the same way,
 * as layout treats it, rather than rolling over to March 2.
 */
function resolveStartDate(inputs: ExportInputs): Date {
    const decl = inputs.ast.roadmapDecl;
    const declared = decl ? getProp(decl, 'start') : undefined;
    return parseIsoDate(declared?.trim()) ?? inputs.model.timeline.startDate;
}

/** Monday first, as Mermaid's docs write `excludes`. */
const WEEKDAY_NAMES_MONDAY_FIRST: ReadonlyArray<[number, string]> = [
    [1, 'monday'],
    [2, 'tuesday'],
    [3, 'wednesday'],
    [4, 'thursday'],
    [5, 'friday'],
    [6, 'saturday'],
    [0, 'sunday'],
];

/** The open week's non-working days, as Mermaid `excludes` names. */
function excludedWeekdays(working: WorkingCalendar): string[] {
    return WEEKDAY_NAMES_MONDAY_FIRST.filter(
        ([weekday]) => !working.workingWeekdays.has(weekday),
    ).map(([, name]) => name);
}

const DAY_MS = 86_400_000;

/** The ISO date of every day in every non-working exception, ascending. */
function excludedDates(exceptions: readonly CalendarException[]): string[] {
    const dates: string[] = [];
    for (const exception of exceptions) {
        if (exception.working) continue;
        for (let t = exception.from.getTime(); t <= exception.through.getTime(); t += DAY_MS) {
            dates.push(formatIsoDate(new Date(t)));
        }
    }
    return dates;
}

/** Days across the working exceptions. */
function workingDayCount(exceptions: readonly CalendarException[]): number {
    let days = 0;
    for (const exception of exceptions) {
        if (!exception.working) continue;
        days += Math.round((exception.through.getTime() - exception.from.getTime()) / DAY_MS) + 1;
    }
    return days;
}

function formatIsoDate(d: Date): string {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function countDrops(item: ItemDeclaration, applied: PropertyHost, drops: DropCounts): void {
    if (getProps(applied, 'labels').length > 0) drops.labels += 1;
    if (hasProp(item, 'remaining')) drops.remaining += 1;
    if (hasProp(applied, 'owner')) drops.owner += 1;
    if (getProps(item, 'before').length > 0) drops.before += 1;
    if (hasProp(item, 'style')) drops.style += 1;
    if (item.description) drops.description += 1;
}

function mapStatus(status: string | undefined): string {
    switch (status) {
        case 'done':
            return 'done';
        case 'in-progress':
            return 'active';
        case 'blocked':
        case 'at-risk':
            return 'crit';
        default:
            return '';
    }
}

function slugify(s: string): string {
    return (
        s
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'item'
    );
}

function escapeMermaidText(s: string): string {
    return s.replace(/[\r\n]+/g, ' ').replace(/"/g, '\u201c');
}

function escapeTaskName(s: string): string {
    const name = s.replace(/[\r\n]+/g, ' ').trim();
    // Mermaid decodes `#NN;` entity codes after parsing, so a character the
    // lexer would act on is written as one instead of being dropped. `#` goes
    // first so the `#` of the entities below is never escaped itself:
    //  - `#` opens the lexer's comment rule and drops the rest of the line.
    //  - `:` ends the task text and starts the `id, start, duration` data.
    //  - `,` separates the fields of that data. The task text rule would keep
    //    it, but dropping it changed the name, so it is an entity too.
    //  - `%%` opens a directive (`%%{`) anywhere on the line, which Mermaid
    //    strips before lexing, or a comment at the start.
    const text = name
        .replace(/#/g, '#35;')
        .replace(/:/g, '#58;')
        .replace(/,/g, '#44;')
        .replace(/%{2,}/g, (run) => '#37;'.repeat(run.length));
    // gantt.jison is case-insensitive and tries its section, title, includes,
    // excludes, call, click, date and `%` comment rules before task text, so a
    // name that opens like one is read as that statement. A leading entity for
    // the first character defeats every rule and renders the same.
    return GANTT_STATEMENT_START.test(text) ? `#${text.charCodeAt(0)};${text.slice(1)}` : text;
}

/** A name start the gantt lexer would take for a statement, a date or a comment. */
const GANTT_STATEMENT_START =
    /^(?:.?%|\d{4}-\d{2}-\d{2}|href\s+"|(?:section|title|includes|excludes|call|click|todaymarker|axisformat|dateformat|tickinterval|weekday|weekend|inclusiveenddates|topaxis|accdescr|accdescription|acctitle|gantt)(?![a-z0-9_]))/i;

function formatDrops(drops: DropCounts): string | null {
    const order: (keyof DropCounts)[] = [
        'labels',
        'footnote',
        'remaining',
        'owner',
        'before',
        'parallel',
        'group',
        'nestedSwimlanes',
        'description',
        'style',
        'waveFloor',
        'workingDay',
        'breakFixed',
        'afterFloating',
    ];
    const parts = order
        .filter((key) => drops[key] > 0)
        .map((key) => `${formatDropKey(key)} (${drops[key]})`);
    if (parts.length === 0) return null;
    const lines: string[] = [];
    lines.push('%% Mermaid lossy export — Nowline features dropped:');
    lines.push(`%% ${parts.join(', ')}`);
    return lines.join('\n');
}

function formatDropKey(key: keyof DropCounts): string {
    if (key === 'nestedSwimlanes') return 'nested-swimlanes';
    if (key === 'waveFloor') return 'wave-floor';
    if (key === 'workingDay') return 'working-day';
    if (key === 'breakFixed') return 'break-fixed';
    if (key === 'afterFloating') return 'after-floating-milestone';
    return key;
}

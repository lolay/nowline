// MS Project XML exporter — lossy projection of the Nowline AST onto
// Microsoft Project's import schema.
//
// Spec: specs/handoffs/m2c.md § 8.
// Decisions:
//   - Resolution 6: Standard calendar block (8h days, fixed UIDs 1/2). Its
//     working weekdays and every task Duration come from engine C
//     (`scheduleRoadmap`) under the file's calendar, so they match the chart
//     (specs/working-calendar.md §8).
//   - Resolution 9: single stderr summary line on lossy drops; never an error.
//   - Lossy export policy: `--strict` does not escalate.
//   - Waves (specs/waves.md §10): one wave-end milestone task per wave,
//     appended after every other task so existing UIDs never renumber.
//   - Breaks (specs/break.md §8): an item with a gap is one task per stretch
//     at the item's outline level, `{title} (part k of N)`, each with its
//     stretch's duration; part k+1 links to part k with the pause as lag.
//   - Lane sequencing: each node links finish-to-start to the node before
//     it in its lane or group, so MS Project's forward pass starts every
//     task on engine C's day (specs/rendering.md § MS Project XML Export).
//
// Determinism: no `new Date()`. Anchoring date comes from `options.startDate`
// or the schedule's start (the roadmap's `start:`, else `inputs.today`);
// calendar UIDs are fixed; Tasks numbered sequentially.

import type {
    AnchorDeclaration,
    GroupBlock,
    GroupContent,
    ItemDeclaration,
    MilestoneDeclaration,
    NowlineFile,
    ParallelBlock,
    ParallelContent,
    PersonDeclaration,
    SwimlaneContent,
    SwimlaneDeclaration,
    TeamDeclaration,
    WavePlan,
} from '@nowline/core';
import { breaksOf, isAllowedLink } from '@nowline/core';
import {
    declarations,
    floatingMilestoneIds,
    ISO_DATE_RE,
    ignoredMilestoneAfterIds,
    nonTargetIds,
} from '@nowline/core/internal';
import type { DefaultLines, ExportInputs, PropertyHost } from '@nowline/export-core';
import {
    descriptionText,
    displayLabel,
    getProp,
    getProps,
    hasProp,
    roadmapTitle,
    withDefaults,
} from '@nowline/export-core';
import { calendarExceptions, type RoadmapSchedule, scheduleRoadmap } from '@nowline/layout';

import { buildCalendarsBlock, STANDARD_RESOURCE_CALENDAR_UID } from './calendar.js';
import { minutesToMsProjDuration, workingDaysToMinutes } from './duration.js';
import { escapeXml, singleLine, tag } from './xml.js';

export interface MsProjOptions {
    /** Project name attribute. Defaults to roadmap title. */
    projectName?: string;
    /**
     * Project start date (YYYY-MM-DD) written to `<StartDate>`. Defaults to
     * the schedule's start, the same anchor every task date uses: the
     * roadmap's `start:`, else `inputs.today` (UTC midnight).
     *
     * Documented as not round-trippable.
     */
    startDate?: string;
    /** Receives the lossy summary instead of stderr (the console where there is no `process`). */
    onLossy?: (message: string) => void;
}

interface DropCounts {
    labels: number;
    footnote: number;
    bracket: number;
    style: number;
    progress: number;
    before: number;
    description: number;
    /** A `link:` with nowhere to go (a parallel, the roadmap) or not a web link. */
    link: number;
    /** A parallel's or the roadmap's `owner:`: nothing to assign. */
    owner: number;
    /** Wave members without an id: no link to their wave-end task. */
    waveNoId: number;
    /** Inline-date wave floors: MS Project links tasks, not dates. */
    waveFloor: number;
    /**
     * Pauses of an item split by `break`: the link between two parts carries a
     * fixed lag, so a pause that followed a wave or an anchor no longer does.
     */
    breakFixed: number;
    /** An `after:` naming a declared id nothing schedules against: no task to link to. */
    afterNonTarget: number;
    /** `after:` terms naming a floating milestone, which layout reads nothing from (NL.W1101). */
    afterFloating: number;
}

interface TaskRow {
    uid: number;
    id: number;
    name: string;
    outlineLevel: number;
    isSummary: boolean;
    isMilestone: boolean;
    durationMinutes: number;
    predecessors: string[];
    nowlineId?: string;
    ownerRefs: string[];
    startsAt?: string;
    /**
     * A date (`YYYY-MM-DD`) the task starts no earlier than, written as a Start
     * No Earlier Than constraint: an item a break's pause over its start delays.
     */
    notBefore?: string;
    /** `link:`, written as the task's Hyperlink and HyperlinkAddress. */
    link?: string;
    /** The `description` directive, written as the task's Notes. */
    notes?: string;
    /** The source item, for wave membership. */
    node?: ItemDeclaration;
    /** The previous node in the lane or group: its task, or every track end of a parallel. */
    chainUids: number[];
    /** Links by UID, added after `chainUids`, skipping UIDs already linked. */
    extraPredecessorUids?: number[];
    /** Set on each task of an item split by a break (specs/break.md §8). */
    part?: TaskPart;
    /**
     * Set on the plain task of an item with breaks: the wave its scheduled work
     * is in (`ScheduledItem.waves[0]`), undefined for background work. It
     * replaces the static `WavePlan.memberWave`, which a break can contradict.
     */
    scheduledWave?: { id?: string };
}

/** One stretch of an item with a gap, exported as a task of its own. */
interface TaskPart {
    /** 1-based, of `count`. */
    k: number;
    count: number;
    /** The wave id of the stretch's first piece, when waved. */
    wave?: string;
    /** The previous part and the pause since it, in working days (undefined on the first part). */
    after?: { uid: number; lagDays: number };
}

interface ResourceRow {
    uid: number;
    id: number;
    name: string;
    nowlineId?: string;
    link?: string;
    notes?: string;
}

/**
 * UID and ID counters for the task walk, plus each named parallel's track
 * ends: the UID of every track's task (an item, or a group's summary task),
 * which `after:<parallel>` links to.
 */
interface WalkCtx {
    uid: number;
    id: number;
    parallelEnds: Map<string, number[]>;
    /**
     * The `default <entity>` lines: a lane, group, milestone or anchor
     * without its own `owner:` takes its default's (specs/dsl.md § Defaults).
     */
    defaults: DefaultLines;
}

const PROJECT_XMLNS = 'http://schemas.microsoft.com/project';

export function exportMsProjXml(inputs: ExportInputs, options: MsProjOptions = {}): string {
    const ast = inputs.ast;
    const drops: DropCounts = {
        labels: 0,
        footnote: ast.roadmapEntries.filter((e) => e.$type === 'FootnoteDeclaration').length,
        bracket: 0,
        style: 0,
        progress: 0,
        before: 0,
        description: 0,
        link: 0,
        owner: 0,
        waveNoId: 0,
        waveFloor: 0,
        breakFixed: 0,
        afterNonTarget: 0,
        afterFloating: 0,
    };

    const projectName = escapeXml(
        options.projectName ?? roadmapTitle(ast.roadmapDecl ?? undefined),
    );
    const schedule =
        inputs.schedule ?? scheduleRoadmap(ast, inputs.resolved, { today: inputs.today });
    const startDate = resolveStartDate(options.startDate, schedule.startDate);

    // The project carries no hyperlink, notes or owner of its own here, so
    // the roadmap line's are dropped. Footnotes are counted whole, and label,
    // size and status declarations have no MS Project counterpart at all.
    const roadmap = ast.roadmapDecl;
    if (roadmap) {
        if (hasProp(roadmap, 'link')) drops.link += 1;
        if (descriptionText(roadmap) !== undefined) drops.description += 1;
        // `owner:none` unsets it, so `withDefaults` drops it first.
        if (hasProp(withDefaults('roadmap', roadmap, undefined), 'owner')) drops.owner += 1;
    }

    // Resources
    const resources = collectResources(ast, drops);

    // Tasks (walk roadmap entries in source order)
    const { tasks, parallelEnds } = collectTasks(
        ast,
        drops,
        schedule,
        inputs.resolved.config.defaults,
    );

    // Predecessor lookup uses Nowline ids → task UIDs. A swimlane's summary task
    // is a target like a group's: MS Project finishes it with its last child, the
    // lane's end in the chart.
    const idToUid = new Map<string, number>();
    for (const t of tasks) {
        if (t.nowlineId) idToUid.set(t.nowlineId, t.uid);
    }
    // Undefined when the roadmap declares no waves: nothing below changes.
    const wavePlan = schedule.plan;
    if (wavePlan) {
        addWaveTasks(ast, wavePlan, tasks, idToUid, drops);
    }
    const idToUidResource = new Map<string, number>();
    for (const r of resources) {
        if (r.nowlineId) idToUidResource.set(r.nowlineId, r.uid);
    }

    // Emit XML
    const lines: string[] = [];
    lines.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    lines.push(`<Project xmlns="${PROJECT_XMLNS}">`);
    lines.push(`  <Name>${projectName}</Name>`);
    lines.push(`  <Title>${projectName}</Title>`);
    lines.push(`  <StartDate>${startDate}T08:00:00</StartDate>`);
    lines.push('  <ScheduleFromStart>1</ScheduleFromStart>');
    lines.push('  <CalendarUID>1</CalendarUID>');
    const { working } = schedule.calendar;
    const { startDate: windowStart, endDate: windowEnd } = inputs.model.timeline;
    lines.push(
        buildCalendarsBlock(
            working.workingWeekdays,
            calendarExceptions(working, windowStart, windowEnd),
        ),
    );

    // Tasks block
    lines.push('  <Tasks>');
    // A person, team, label, size, status, footnote or the roadmap in an
    // `after:` is a declared id with no task: the link is left out. Each
    // written element is counted once, however many tracks inherit it.
    // A floating milestone is dropped the same way from an item, group,
    // parallel or swimlane: layout places it after all work and reads nothing
    // from such an `after:`. A milestone's own `after:` is read (layout
    // resolves milestones in declaration order) and keeps its link, except to a
    // floating milestone declared after it, which has no day yet and is dropped
    // too (`ignoredMilestoneAfterIds`).
    const nonTargets = nonTargetIds(ast);
    const floating = floatingMilestoneIds(ast);
    const ignoredAfter = ignoredMilestoneAfterIds(ast);
    for (const node of declarations(ast)) {
        if (
            node.$type !== 'ItemDeclaration' &&
            node.$type !== 'GroupBlock' &&
            node.$type !== 'ParallelBlock' &&
            node.$type !== 'SwimlaneDeclaration' &&
            node.$type !== 'MilestoneDeclaration'
        ) {
            continue;
        }
        for (const ref of getProps(node as PropertyHost, 'after')) {
            if (nonTargets.has(ref)) drops.afterNonTarget += 1;
            if (node.$type !== 'MilestoneDeclaration' && floating.has(ref))
                drops.afterFloating += 1;
            if (ignoredAfter.get(node as MilestoneDeclaration)?.has(ref)) drops.afterFloating += 1;
        }
    }
    for (const t of tasks) {
        emitTask(t, idToUid, parallelEnds, lines, floating);
    }
    lines.push('  </Tasks>');

    // Resources block
    if (resources.length > 0) {
        lines.push('  <Resources>');
        for (const r of resources) {
            emitResource(r, lines);
        }
        lines.push('  </Resources>');

        // Assignments — owners on items.
        const assignments = collectAssignments(tasks, idToUidResource);
        if (assignments.length > 0) {
            lines.push('  <Assignments>');
            for (const a of assignments) {
                emitAssignment(a, lines);
            }
            lines.push('  </Assignments>');
        }
    }

    lines.push('</Project>');

    // Lossy summary
    const summary = formatDrops(drops);
    if (summary) {
        (options.onLossy ?? defaultLossySink)(summary);
    }

    return lines.join('\n');
}

/**
 * Where the lossy-export summary goes when the caller passes no `onLossy`:
 * stderr under Node, the console where there is no `process` (a browser).
 */
function defaultLossySink(message: string): void {
    if (typeof process !== 'undefined' && typeof process.stderr?.write === 'function') {
        process.stderr.write(`${message}\n`);
    } else {
        console.warn(message);
    }
}

// ---------- Tasks ----------

function collectTasks(
    ast: NowlineFile,
    drops: DropCounts,
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): { tasks: TaskRow[]; parallelEnds: Map<string, number[]> } {
    const tasks: TaskRow[] = [];
    const ctx: WalkCtx = { uid: 1, id: 1, parallelEnds: new Map(), defaults };
    const ignoredAfter = ignoredMilestoneAfterIds(ast);

    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'SwimlaneDeclaration') {
            const lane = entry as SwimlaneDeclaration;
            const summaryUid = ctx.uid;
            if (getProps(lane, 'before').length > 0) drops.before += 1;
            tasks.push({
                uid: ctx.uid++,
                id: ctx.id++,
                name: displayLabel(lane),
                outlineLevel: 1,
                isSummary: true,
                isMilestone: false,
                durationMinutes: 0,
                // MS Project starts no subtask before its summary task's
                // predecessors finish, so the lane's `after:` delays its
                // first node, as engine C does.
                predecessors: getProps(lane, 'after') as string[],
                chainUids: [],
                nowlineId: lane.name,
                ownerRefs: ownerRefsOf('swimlane', lane, ctx),
                ...linkAndNotes(lane, drops),
            });
            // A lane's first node links to nothing: it starts on the project
            // start, or after the lane summary's predecessors.
            walkSequence(lane.content, [], 2, ctx, drops, tasks, schedule);
            // Summary spans all child rows — implicit in MSProject by id ranges,
            // but we don't bother computing FinishDate / actuals.
            void summaryUid;
        } else if (entry.$type === 'MilestoneDeclaration') {
            const m = entry as MilestoneDeclaration;
            // A floating milestone declared after this one has no day yet, so
            // layout reads nothing from the term: drop it. With nothing left to
            // link, write the day the chart gives the milestone; MS Project
            // would otherwise start it on its own default.
            const ignored = ignoredAfter.get(m);
            const predecessors = (getProps(m, 'after') as string[]).filter(
                (ref) => !ignored?.has(ref),
            );
            const placed = schedule.milestoneByNode.get(m);
            tasks.push({
                uid: ctx.uid++,
                id: ctx.id++,
                name: displayLabel(m),
                outlineLevel: 1,
                isSummary: false,
                isMilestone: true,
                durationMinutes: 0,
                predecessors,
                chainUids: [],
                nowlineId: m.name,
                ownerRefs: ownerRefsOf('milestone', m, ctx),
                startsAt:
                    getProp(m, 'date') ??
                    (ignored && placed && predecessors.length === 0 ? isoDate(placed) : undefined),
                ...linkAndNotes(m, drops),
            });
            if (hasProp(m, 'style')) drops.style += 1;
        } else if (entry.$type === 'AnchorDeclaration') {
            const a = entry as AnchorDeclaration;
            tasks.push({
                uid: ctx.uid++,
                id: ctx.id++,
                name: displayLabel(a),
                outlineLevel: 1,
                isSummary: false,
                isMilestone: true, // Anchors → milestones in MS Project
                durationMinutes: 0,
                predecessors: [],
                chainUids: [],
                nowlineId: a.name,
                ownerRefs: ownerRefsOf('anchor', a, ctx),
                startsAt: getProp(a, 'date'),
                ...linkAndNotes(a, drops),
            });
        }
    }
    return { tasks, parallelEnds: ctx.parallelEnds };
}

/**
 * Engine C's sequential rule (`walkLane` in schedule.ts): each node starts
 * after the one before it. `entry` is what the first node links to; each
 * node's ends become the next node's entry. Returns the last node's ends.
 */
function walkSequence(
    children: readonly (SwimlaneContent | GroupContent)[],
    entry: number[],
    outline: number,
    ctx: WalkCtx,
    drops: DropCounts,
    tasks: TaskRow[],
    schedule: RoadmapSchedule,
): number[] {
    let prev = entry;
    for (const child of children) {
        prev = walkNode(child, prev, [], outline, ctx, drops, tasks, schedule);
    }
    return prev;
}

/**
 * Writes one lane, group or parallel child and returns the UIDs that end it.
 * `entry` links to the previous node; `inheritedAfter` is the enclosing
 * parallels' `after:`, which each of their tracks carries since a parallel
 * has no task.
 */
function walkNode(
    child: SwimlaneContent | GroupContent | ParallelContent,
    entry: number[],
    inheritedAfter: string[],
    outline: number,
    ctx: WalkCtx,
    drops: DropCounts,
    tasks: TaskRow[],
    schedule: RoadmapSchedule,
): number[] {
    if (child.$type === 'ItemDeclaration') {
        return [emitTaskRow(child, entry, inheritedAfter, outline, ctx, drops, tasks, schedule)];
    }
    if (child.$type === 'GroupBlock') {
        return [emitGroup(child, entry, inheritedAfter, outline, ctx, drops, tasks, schedule)];
    }
    if (child.$type === 'ParallelBlock') {
        return walkParallel(child, entry, inheritedAfter, outline, ctx, drops, tasks, schedule);
    }
    // A lane's or group's description is its summary task's Notes.
    return entry;
}

/**
 * A group is a summary task over its children, one outline level down. Its
 * entry link and its `after:` go on the summary task: MS Project starts no
 * subtask before its summary task's predecessors finish, so the first child
 * needs no link of its own. Returns the summary task's UID, which MS Project
 * finishes with the group's last child.
 */
function emitGroup(
    group: GroupBlock,
    entry: number[],
    inheritedAfter: string[],
    outline: number,
    ctx: WalkCtx,
    drops: DropCounts,
    tasks: TaskRow[],
    schedule: RoadmapSchedule,
): number {
    if (getProps(group, 'before').length > 0) drops.before += 1;
    const uid = ctx.uid++;
    tasks.push({
        uid,
        id: ctx.id++,
        name: displayLabel(group),
        outlineLevel: outline,
        isSummary: true,
        isMilestone: false,
        durationMinutes: 0,
        predecessors: [...(getProps(group, 'after') as string[]), ...inheritedAfter],
        chainUids: entry,
        nowlineId: group.name,
        ownerRefs: ownerRefsOf('group', group, ctx),
        ...linkAndNotes(group, drops),
    });
    walkSequence(group.content, [], outline + 1, ctx, drops, tasks, schedule);
    return uid;
}

/**
 * A parallel has no task: its tracks sit at its own outline level, and each
 * track's task (an item, or a group's summary task) takes the links the
 * parallel would have had, its entry and its `after:`. Engine C ends a
 * parallel at its latest track end, so the next node in the lane and
 * `after:<parallel>` link to every track's task and MS Project starts the
 * successor at the latest of them. Returns those track ends.
 */
/** The entity's `owner:` list, or its default line's when it sets none. */
function ownerRefsOf(keyword: string, host: PropertyHost, ctx: WalkCtx): string[] {
    return [...getProps(withDefaults(keyword, host, ctx.defaults), 'owner')];
}

function walkParallel(
    parallel: ParallelBlock,
    entry: number[],
    inheritedAfter: string[],
    outline: number,
    ctx: WalkCtx,
    drops: DropCounts,
    tasks: TaskRow[],
    schedule: RoadmapSchedule,
): number[] {
    // A parallel nested in a parallel has no task either, so its tracks
    // carry the outer block's `after:` as well as its own.
    const after = [...inheritedAfter, ...(getProps(parallel, 'after') as string[])];
    if (getProps(parallel, 'before').length > 0) drops.before += 1;
    // A parallel has no task to carry its description, link or owner.
    if (descriptionText(parallel) !== undefined) drops.description += 1;
    if (hasProp(parallel, 'link')) drops.link += 1;
    if (hasProp(withDefaults('parallel', parallel, ctx.defaults), 'owner')) drops.owner += 1;
    const ends: number[] = [];
    for (const track of parallel.content) {
        if (track.$type !== 'DescriptionDirective') {
            ends.push(...walkNode(track, entry, after, outline, ctx, drops, tasks, schedule));
        }
    }
    if (parallel.name) ctx.parallelEnds.set(parallel.name, ends);
    return ends.length > 0 ? ends : entry;
}

function emitTaskRow(
    item: ItemDeclaration,
    entry: number[],
    inheritedAfter: string[],
    outline: number,
    ctx: WalkCtx,
    drops: DropCounts,
    tasks: TaskRow[],
    schedule: RoadmapSchedule,
): number {
    // `default item` may supply `labels:`, counted as a drop (specs/dsl.md § Defaults).
    countDrops(item, withDefaults('item', item, ctx.defaults), drops);
    const scheduled = schedule.byNode.get(item);
    const stretches = scheduled?.stretches;
    // Link and notes are read once so a dropped link counts once; every part
    // carries them, as every part carries the owner.
    const linkNotes = linkAndNotes(item, drops);
    // A stretch that runs through a wave boundary is cut where each wave it
    // enters opens (specs/break.md §8, decision 41), so every wave's end task
    // waits only for the work in that wave.
    const base: PartSpan[] = stretches
        ? stretches.map((s) => ({ start: s.start, days: s.days, wave: s.wave }))
        : scheduled
          ? [{ start: scheduled.start, days: scheduled.days, wave: scheduled.waves?.[0] }]
          : [];
    // A pause that covers the item's start delays it, and MS Project's links
    // cannot follow a break: the first task starts no earlier than engine C's
    // date, counted as a fixed pause (specs/break.md §8).
    const startPauses = scheduled?.breakWindows?.filter((w) => w?.overStart).length ?? 0;
    drops.breakFixed += startPauses;
    const notBefore = scheduled && startPauses > 0 ? scheduled.start : undefined;
    const parts = splitAtWaves(item, base, schedule, scheduled?.waves);
    if (notBefore && parts.length > 0) parts[0] = { ...parts[0], notBefore };
    if (parts.length <= 1) {
        const uid = ctx.uid++;
        tasks.push({
            uid,
            id: ctx.id++,
            name: displayLabel(item),
            outlineLevel: outline,
            isSummary: false,
            isMilestone: false,
            durationMinutes: workingDaysToMinutes(scheduled?.days),
            predecessors: [...(getProps(item, 'after') as string[]), ...inheritedAfter],
            chainUids: entry,
            nowlineId: item.name,
            ownerRefs: ownerRefsOf('item', item, ctx),
            node: item,
            ...(notBefore ? { notBefore: isoDate(notBefore) } : {}),
            // The one task is a member of the wave its work is in, which a
            // break can move away from the item's declared wave.
            ...(scheduled?.waves ? { scheduledWave: { id: parts[0]?.wave } } : {}),
            ...linkNotes,
        });
        return uid;
    }

    // MSPDI has no split task, so each stretch is a task at the item's outline
    // level (specs/break.md §8). The item's own predecessors and the lane link
    // go on the first part; part k+1 follows part k with the pause as lag (none
    // inside a stretch); the item's id, so every link to the item, names the
    // last part. Only the pauses are counted as fixed.
    if (stretches) drops.breakFixed += stretches.length - 1;
    emitParts(item, parts, entry, inheritedAfter, outline, ctx, tasks, schedule, linkNotes);
    return tasks[tasks.length - 1].uid;
}

/** A run of an item's work exported as a task: its first day, days of work and wave id. */
interface PartSpan {
    start: Date;
    days: number;
    wave?: string;
    /** Set on the first part of an item a pause over its start delays: its start. */
    notBefore?: Date;
}

/**
 * One task per part, in order: the first carries the lane link and the item's
 * `after:`, each later one follows the one before with the pause as lag, and
 * the last carries the item's id.
 */
function emitParts(
    item: ItemDeclaration,
    spans: readonly PartSpan[],
    entry: number[],
    inheritedAfter: string[],
    outline: number,
    ctx: WalkCtx,
    tasks: TaskRow[],
    schedule: RoadmapSchedule,
    linkNotes: { link?: string; notes?: string },
): void {
    const { working } = schedule.calendar;
    const dayOf = (date: Date): number => working.workingIndexOf(schedule.startDate, date);
    let previous: { uid: number; start: number; days: number } | undefined;
    spans.forEach((span, i) => {
        const uid = ctx.uid++;
        const k = i + 1;
        const start = dayOf(span.start);
        tasks.push({
            uid,
            id: ctx.id++,
            name: `${displayLabel(item)} (part ${k} of ${spans.length})`,
            outlineLevel: outline,
            isSummary: false,
            isMilestone: false,
            durationMinutes: workingDaysToMinutes(span.days),
            predecessors:
                k === 1 ? [...(getProps(item, 'after') as string[]), ...inheritedAfter] : [],
            chainUids: k === 1 ? entry : [],
            nowlineId: k === spans.length ? item.name : undefined,
            ownerRefs: ownerRefsOf('item', item, ctx),
            node: item,
            ...(span.notBefore ? { notBefore: isoDate(span.notBefore) } : {}),
            part: {
                k,
                count: spans.length,
                ...(span.wave !== undefined ? { wave: span.wave } : {}),
                ...(previous
                    ? {
                          after: {
                              uid: previous.uid,
                              lagDays: start - (previous.start + previous.days),
                          },
                      }
                    : {}),
            },
            ...linkNotes,
        });
        previous = { uid, start, days: span.days };
    });
}

function isoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * Cut each span at the start of every wave the item's scheduled work is in
 * (`ScheduledItem.waves`, never the static `WavePlan.pieceWaves`, which also
 * lists a wave a break names after all the work: the schedule never entered
 * it, so no part may be assigned to it) that opens inside it. A collapsed
 * break can move the work after it into a later wave while the stretch runs on (specs/break.md §4.2, Example 2), and a stretch
 * after a real gap can do the same. One task would hold the earlier wave's end
 * task, and so every later wave, until the whole stretch finished. The parts
 * inside a stretch touch (no lag); the pauses between stretches stay lag. The
 * spans come back unchanged for an item with no breaks or no waves.
 */
function splitAtWaves(
    item: ItemDeclaration,
    spans: readonly PartSpan[],
    schedule: RoadmapSchedule,
    scheduledWaves: readonly string[] | undefined,
): PartSpan[] {
    const plan = schedule.plan;
    if (!plan || !scheduledWaves || breaksOf(item).length === 0) return [...spans];
    const { working } = schedule.calendar;
    const dayOf = (date: Date): number => working.workingIndexOf(schedule.startDate, date);
    // Where each wave the scheduled work enters opens, by working-day index.
    const opens = new Map<number, string>();
    for (const id of scheduledWaves) {
        const wave = schedule.waves?.get(id);
        if (wave) opens.set(dayOf(wave.start), id);
    }
    return spans.flatMap((span) => {
        const from = dayOf(span.start);
        const to = from + span.days;
        const cuts = [...opens.entries()]
            .filter(([at]) => at > from && at < to)
            .sort((x, y) => x[0] - y[0]);
        if (cuts.length === 0) return [span];
        const bounds = [from, ...cuts.map(([at]) => at), to];
        const waves = [span.wave, ...cuts.map(([, id]) => id)];
        return waves.map((wave, i) => ({
            start: working.dateAtWorkingIndex(schedule.startDate, bounds[i]),
            days: bounds[i + 1] - bounds[i],
            ...(wave !== undefined ? { wave } : {}),
        }));
    });
}

// `applied` is the item with its `default item` keys (`withDefaults`), so
// a default `labels:` counts as a drop too.
function countDrops(item: ItemDeclaration, applied: PropertyHost, drops: DropCounts): void {
    if (getProps(applied, 'labels').length > 0) drops.labels += 1;
    if (hasProp(item, 'style')) drops.style += 1;
    if (hasProp(item, 'remaining')) drops.progress += 1;
    if (getProps(item, 'before').length > 0) drops.before += 1;
}

// A Hyperlink is live in MS Project, so only a web or mailto link is written,
// the same filter the layout and renderer apply for callers that skip
// validation (specs/dsl.md rule 16a); any other is counted as dropped.
function linkAndNotes(
    host: Parameters<typeof descriptionText>[0] & PropertyHost,
    drops: DropCounts,
): {
    link?: string;
    notes?: string;
} {
    const out: { link?: string; notes?: string } = {};
    const link = getProp(host, 'link');
    if (link !== undefined) {
        if (isAllowedLink(link)) out.link = link;
        else drops.link += 1;
    }
    const notes = descriptionText(host);
    if (notes !== undefined) out.notes = notes;
    return out;
}

/** Hyperlink and Notes, in MSPDI's order (both precede PredecessorLink). */
function emitLinkAndNotes(row: { link?: string; notes?: string }, lines: string[]): void {
    if (row.link !== undefined) {
        lines.push(`      ${tag('Hyperlink', row.link)}`);
        lines.push(`      ${tag('HyperlinkAddress', row.link)}`);
    }
    if (row.notes !== undefined) lines.push(`      ${tag('Notes', row.notes)}`);
}

function emitTask(
    t: TaskRow,
    idToUid: Map<string, number>,
    parallelEnds: Map<string, number[]>,
    lines: string[],
    floating: ReadonlySet<string>,
): void {
    lines.push('    <Task>');
    lines.push(`      ${tag('UID', t.uid)}`);
    lines.push(`      ${tag('ID', t.id)}`);
    lines.push(`      ${tag('Name', singleLine(t.name))}`);
    if (t.isSummary) lines.push(`      <Summary>1</Summary>`);
    if (t.isMilestone) {
        lines.push('      <Milestone>1</Milestone>');
        lines.push('      <Duration>PT0H0M0S</Duration>');
    } else {
        lines.push(`      <Duration>${minutesToMsProjDuration(t.durationMinutes)}</Duration>`);
    }
    lines.push(`      <OutlineLevel>${t.outlineLevel}</OutlineLevel>`);
    if (t.startsAt) {
        lines.push(`      <Start>${t.startsAt}T08:00:00</Start>`);
    }
    if (t.notBefore) {
        // ConstraintType 4: Start No Earlier Than.
        lines.push(`      <Start>${t.notBefore}T08:00:00</Start>`);
        lines.push('      <ConstraintType>4</ConstraintType>');
        lines.push(`      <ConstraintDate>${t.notBefore}T08:00:00</ConstraintDate>`);
    }
    emitLinkAndNotes(t, lines);
    const linked = new Set<number>();
    for (const pred of t.predecessors) {
        // A milestone's own `after:` is the one place layout reads a floating one.
        if (!t.isMilestone && floating.has(pred)) continue;
        const uid = idToUid.get(pred);
        // A parallel has no task of its own: link to each track's end.
        for (const end of uid !== undefined ? [uid] : (parallelEnds.get(pred) ?? [])) {
            if (linked.has(end)) continue;
            emitPredecessorLink(end, lines);
            linked.add(end);
        }
    }
    // Part k+1 of a split item follows part k, the pause as a fixed lag.
    if (t.part?.after) {
        emitPredecessorLink(t.part.after.uid, lines, t.part.after.lagDays);
        linked.add(t.part.after.uid);
    }
    for (const uid of [...t.chainUids, ...(t.extraPredecessorUids ?? [])]) {
        if (linked.has(uid)) continue;
        emitPredecessorLink(uid, lines);
        linked.add(uid);
    }
    lines.push('    </Task>');
}

/** MSPDI writes a link's lag in tenths of a minute, with a format code (7: days). */
const LAG_TENTHS_PER_WORKING_DAY = 8 * 60 * 10;
const LAG_FORMAT_DAYS = 7;

function emitPredecessorLink(uid: number, lines: string[], lagDays = 0): void {
    lines.push('      <PredecessorLink>');
    lines.push(`        ${tag('PredecessorUID', uid)}`);
    lines.push('        <Type>1</Type>'); // FS
    if (lagDays > 0) {
        lines.push(`        ${tag('LinkLag', Math.round(lagDays * LAG_TENTHS_PER_WORKING_DAY))}`);
        lines.push(`        ${tag('LagFormat', LAG_FORMAT_DAYS)}`);
    }
    lines.push('      </PredecessorLink>');
}

// ---------- Waves ----------

/**
 * Waves (specs/waves.md §10). Appends one zero-duration milestone task per
 * wave, `{title} (wave end)`, after every other task (so existing UIDs and
 * IDs never renumber), and wires the barrier as FS links:
 *   - wave-end task k <- every member of wave k with an id, and wave k-1's end;
 *   - every member of wave k >= 2 <- wave k-1's end task;
 *   - a floor (`after:` on the wave naming an anchor or a dated milestone)
 *     <- every member of wave k and wave k's end task (the end task covers an
 *     empty wave); an inline-date floor is dropped and counted.
 * Wave ids join `idToUid`, so `after:<wave>` links to the wave-end task.
 * Background work gets nothing.
 */
function addWaveTasks(
    ast: NowlineFile,
    plan: WavePlan,
    tasks: TaskRow[],
    idToUid: Map<string, number>,
    drops: DropCounts,
): void {
    const datedTargets = new Set<string>();
    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'AnchorDeclaration') {
            const a = entry as AnchorDeclaration;
            if (a.name) datedTargets.add(a.name);
        } else if (entry.$type === 'MilestoneDeclaration') {
            const m = entry as MilestoneDeclaration;
            if (m.name && getProp(m, 'date') !== undefined) datedTargets.add(m.name);
        }
    }

    const last = tasks[tasks.length - 1];
    let uid = (last?.uid ?? 0) + 1;
    let id = (last?.id ?? 0) + 1;
    const endUids = plan.waves.map(() => uid++);

    const floorUids = plan.waves.map((wave) => {
        const out: number[] = [];
        for (const ref of getProps(wave, 'after') as string[]) {
            if (ISO_DATE_RE.test(ref)) {
                drops.waveFloor += 1;
                continue;
            }
            const target = datedTargets.has(ref) ? idToUid.get(ref) : undefined;
            if (target !== undefined) out.push(target);
        }
        return out;
    });

    const memberUids: number[][] = plan.waves.map(() => []);
    for (const t of tasks) {
        // A part of a split item is a member of its stretch's wave; each part
        // is held by that wave's barrier and holds its end.
        const k = t.part
            ? waveIndexOf(plan, t.part.wave)
            : t.scheduledWave
              ? waveIndexOf(plan, t.scheduledWave.id)
              : t.node
                ? plan.memberWave(t.node)
                : undefined;
        if (k === undefined) continue;
        const extra = [...floorUids[k - 1]];
        if (k >= 2) extra.unshift(endUids[k - 2]);
        if (extra.length > 0) t.extraPredecessorUids = extra;
        // Only the last part carries the item's id, but every part is a member.
        if (t.node?.name) memberUids[k - 1].push(t.uid);
        else if (!t.part || t.part.k === 1) drops.waveNoId += 1;
    }

    plan.waves.forEach((wave, i) => {
        const preds = [...memberUids[i], ...floorUids[i]];
        if (i > 0) preds.push(endUids[i - 1]);
        tasks.push({
            uid: endUids[i],
            id: id++,
            name: `${displayLabel(wave)} (wave end)`,
            outlineLevel: 1,
            isSummary: false,
            isMilestone: true,
            durationMinutes: 0,
            predecessors: [],
            chainUids: [],
            ownerRefs: getProps(withDefaults('wave', wave, undefined), 'owner') as string[],
            extraPredecessorUids: preds,
            ...linkAndNotes(wave, drops),
        });
        if (wave.name && !idToUid.has(wave.name)) idToUid.set(wave.name, endUids[i]);
    });
}

/** The 1-based index of the wave with this id, or undefined. */
function waveIndexOf(plan: WavePlan, id: string | undefined): number | undefined {
    if (id === undefined) return undefined;
    const i = plan.waves.findIndex((w) => w.name === id);
    return i < 0 ? undefined : i + 1;
}

// ---------- Resources ----------

function collectResources(ast: NowlineFile, drops: DropCounts): ResourceRow[] {
    const out: ResourceRow[] = [];
    const ctx = { uid: 1, id: 1 };
    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'PersonDeclaration') {
            const p = entry as PersonDeclaration;
            out.push({
                uid: ctx.uid++,
                id: ctx.id++,
                name: displayLabel(p),
                nowlineId: p.name,
                ...linkAndNotes(p, drops),
            });
        } else if (entry.$type === 'TeamDeclaration') {
            collectTeam(entry as TeamDeclaration, out, ctx, drops);
        }
    }
    return out;
}

function collectTeam(
    team: TeamDeclaration,
    out: ResourceRow[],
    ctx: { uid: number; id: number },
    drops: DropCounts,
): void {
    out.push({
        uid: ctx.uid++,
        id: ctx.id++,
        name: displayLabel(team),
        nowlineId: team.name,
        ...linkAndNotes(team, drops),
    });
    for (const child of team.content) {
        if (child.$type === 'TeamDeclaration') {
            collectTeam(child as TeamDeclaration, out, ctx, drops);
        }
    }
}

function emitResource(r: ResourceRow, lines: string[]): void {
    lines.push('    <Resource>');
    lines.push(`      ${tag('UID', r.uid)}`);
    lines.push(`      ${tag('ID', r.id)}`);
    lines.push(`      ${tag('Name', singleLine(r.name))}`);
    // MSPDI order: Hyperlink and HyperlinkAddress after Name, Notes after CalendarUID.
    if (r.link !== undefined) {
        lines.push(`      ${tag('Hyperlink', r.link)}`);
        lines.push(`      ${tag('HyperlinkAddress', r.link)}`);
    }
    lines.push(`      <CalendarUID>${STANDARD_RESOURCE_CALENDAR_UID}</CalendarUID>`);
    if (r.notes !== undefined) lines.push(`      ${tag('Notes', r.notes)}`);
    lines.push('    </Resource>');
}

// ---------- Assignments ----------

interface AssignmentRow {
    taskUid: number;
    resourceUid: number;
}

function collectAssignments(tasks: TaskRow[], idToUid: Map<string, number>): AssignmentRow[] {
    const out: AssignmentRow[] = [];
    const assignmentUid = 1;
    void assignmentUid;
    for (const t of tasks) {
        for (const owner of t.ownerRefs) {
            const uid = idToUid.get(owner);
            if (uid !== undefined) {
                out.push({ taskUid: t.uid, resourceUid: uid });
            }
        }
    }
    return out;
}

function emitAssignment(a: AssignmentRow, lines: string[]): void {
    lines.push('    <Assignment>');
    lines.push(`      ${tag('TaskUID', a.taskUid)}`);
    lines.push(`      ${tag('ResourceUID', a.resourceUid)}`);
    lines.push('      <Units>1</Units>');
    lines.push('    </Assignment>');
}

// ---------- Lossy summary ----------

function formatDrops(drops: DropCounts): string | null {
    const order: (keyof DropCounts)[] = [
        'labels',
        'footnote',
        'bracket',
        'style',
        'progress',
        'before',
        'description',
        'link',
        'owner',
        'waveNoId',
        'waveFloor',
        'breakFixed',
        'afterNonTarget',
        'afterFloating',
    ];
    const parts = order.filter((k) => drops[k] > 0).map((k) => `${formatDropKey(k)} (${drops[k]})`);
    if (parts.length === 0) return null;
    return `nowline: msproj export dropped ${parts.length} feature kinds: ${parts.join(', ')}`;
}

function formatDropKey(key: keyof DropCounts): string {
    if (key === 'waveNoId') return 'wave-member-no-id';
    if (key === 'waveFloor') return 'wave-floor';
    if (key === 'breakFixed') return 'break-fixed';
    if (key === 'afterNonTarget') return 'after-non-target';
    if (key === 'afterFloating') return 'after-floating-milestone';
    return key;
}

// ---------- helpers ----------

function resolveStartDate(option: string | undefined, scheduleStart: Date): string {
    if (option) {
        if (!ISO_DATE_RE.test(option)) {
            throw new Error(`invalid msproj startDate "${option}": expected YYYY-MM-DD`);
        }
        return option;
    }
    return scheduleStart.toISOString().slice(0, 10);
}

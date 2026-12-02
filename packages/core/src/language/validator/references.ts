// Forward reference, reference resolution, inline date pin and cycle checks
// (specs/core-ast-utilities.md §3.6). Moved out of nowline-validator.ts as-is; the class
// forwards one method per check.

import type { AstNode, ValidationAcceptor } from 'langium';
import type { EntityProperty, NowlineFile } from '../../generated/ast.js';
import { isParallelBlock, isWaveDeclaration } from '../../generated/ast.js';
import { singleLine } from '../../util/single-line.js';
import { visitProperties } from '../ast-walk.js';
import {
    buildDependencyGraph,
    type DependencyGraph,
    findCycles,
    type GraphNode,
    type ImplicitEdge,
} from '../dependency-graph.js';
import { inlineDatePins } from '../inline-date-pins.js';
import {
    crowdedFootnoteTargets,
    FOOTNOTE_NUMBERS_SHOWN_MAX,
    nonTargetReferences,
    undrawableFootnoteTargets,
    unresolvedReferences,
} from '../references.js';
import { type SizeProblem, sizeProblems } from '../size-references.js';
import { type StatusProblem, statusProblems } from '../status-references.js';
import { entityTypeLabel, lineOf } from '../validator-utils.js';
import { acceptTr, type DiagnosticInfo, resolveLocalStart } from './support.js';

// --- Rule 15: size:/status: references resolve to earlier declarations ---
// The checks are `statusProblems` (../status-references.ts) and `sizeProblems`
// (../size-references.ts), shared with the include resolver, which reports
// them for included files (NL.E0303, NL.E0304).
export function checkForwardReferences(file: NowlineFile, accept: ValidationAcceptor): void {
    // Entry problems are reported as the walk below meets their property, so
    // size and status errors stay in source order; the roadmap and default
    // lines come before every entry.
    const statusAt = new Map<EntityProperty, StatusProblem[]>();
    const reportStatus = ({ prop, property, value, kind }: StatusProblem): void =>
        acceptTr(accept, 'error', { node: prop, property }, 'NL.E0303', { value, kind });
    for (const problem of statusProblems(file)) {
        if (problem.kind === 'section') reportStatus(problem);
        else statusAt.set(problem.prop, [...(statusAt.get(problem.prop) ?? []), problem]);
    }
    const sizeAt = new Map<EntityProperty, SizeProblem>(
        sizeProblems(file).map((problem) => [problem.prop, problem]),
    );

    for (const entry of file.roadmapEntries) {
        visitProperties(entry, (prop) => {
            for (const problem of statusAt.get(prop) ?? []) reportStatus(problem);
            const size = sizeAt.get(prop);
            if (size) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0304', {
                    value: size.value,
                    kind: size.kind,
                });
            }
        });
    }
}

// --- Rules 24/1 (reference): after/before/on must resolve to declared ids ---
// `owner:` is intentionally NOT checked here. Per specs/dsl.md ("Declarations
// are optional"), `owner:sam` is valid even if no `person sam` declaration
// exists — it renders as the bare id. Sequencing properties (`after`,
// `before`, `on`) stay strict because a phantom dependency silently breaks
// the timeline / footnote target.
//
// Inline date literals in `after:` / `before:` (e.g. `after:2026-03-15`)
// are intentionally NOT id references — they pin the entity directly to a
// calendar date without a named anchor. `unresolvedReferences` (../references.ts,
// shared with the include resolver) skips them; their own validation
// (entity-type allowlist, multi-date-per-direction, roadmap-start:
// requirements) lives in `checkInlineDatePins` below.
export function checkReferenceResolution(file: NowlineFile, accept: ValidationAcceptor): void {
    for (const { prop, key, value } of unresolvedReferences(file)) {
        acceptTr(accept, 'error', { node: prop }, 'NL.E0302', { key, value });
    }
}

// --- Rule 24c: after:/before: names a declared id nothing schedules against ---
// The check is `nonTargetReferences` (../references.ts), shared with the
// include resolver, which reports it for included files.
export function checkScheduleTargets(file: NowlineFile, accept: ValidationAcceptor): void {
    for (const { prop, key, value, owner, type } of nonTargetReferences(file)) {
        acceptTr(accept, 'warning', { node: prop }, 'NL.W0709', { key, value, owner, type });
    }
}

// --- Rule 13a: a footnote's `on:` names an entity that shows its number ---
// The check itself is `undrawableFootnoteTargets` (../references.ts), shared
// with the include resolver, which reports it for included files.
export function checkFootnoteTargets(file: NowlineFile, accept: ValidationAcceptor): void {
    for (const { prop, value, index, type, othersRemain } of undrawableFootnoteTargets(file)) {
        const where: DiagnosticInfo =
            index === undefined
                ? { node: prop, property: 'value' }
                : { node: prop, property: 'values', index };
        // A bad target among good ones is dropped (NL.W0710); with none left the
        // footnote has nowhere to attach (NL.E0506).
        if (othersRemain) acceptTr(accept, 'warning', where, 'NL.W0710', { value, type });
        else acceptTr(accept, 'error', where, 'NL.E0506', { value, type });
    }
    // Rule 13b (NL.W0707): more footnotes on one entity than the chart shows.
    for (const { prop, value, index, count } of crowdedFootnoteTargets(file)) {
        acceptTr(
            accept,
            'warning',
            index === undefined
                ? { node: prop, property: 'value' }
                : { node: prop, property: 'values', index },
            'NL.W0707',
            { value, count, max: FOOTNOTE_NUMBERS_SHOWN_MAX },
        );
    }
}

// --- Rules 24a/24b/27/28 (inline-date pins on after:/before:) ---
// The check is `inlineDatePins` (../inline-date-pins.ts), shared with the
// include resolver, which runs its start-independent half on included files.
export function checkInlineDatePins(file: NowlineFile, accept: ValidationAcceptor): void {
    inlineDatePins(file, accept, resolveLocalStart(file));
}

// --- Rule 25: circular dependencies in the schedule graph ---
// The graph (../dependency-graph.ts) holds the explicit after:/before: edges
// and the order layout schedules in: a swimlane's or group's children run in
// sequence, a child starts with its container, and a container ends with its
// content. A loop that closes through that order is an error the same as an
// explicit after: cycle; the message names each implicit edge on the loop.
export function checkCircularDependencies(file: NowlineFile, accept: ValidationAcceptor): void {
    // A wave's after: names constants (anchors, dated milestones, a date)
    // and its before: is NL.E1105, so neither is a schedule edge. Skipping
    // them keeps the wave-deadline idiom (`wave w2 after:gate` +
    // `milestone gate date:... after:w2`) from reading as a cycle. Teams
    // nested in teams are never visited: only roadmap entries and their
    // track content are.
    const graph = buildDependencyGraph(
        file.roadmapEntries.filter((entry) => !isWaveDeclaration(entry)),
    );
    const reported = new Set<string>();
    for (const cycle of findCycles(graph)) {
        const message = cycleMessage(graph, cycle);
        if (reported.has(message)) continue;
        reported.add(message);
        accept('error', message, { node: file.roadmapDecl ?? file });
    }
}

// `Circular dependency detected: a1 → q → a2 → a1 (a2 follows a1 in swimlane "x").`
// A group's or parallel's start and end collapse to one step; each implicit
// edge on the loop is explained once, in order.
function cycleMessage(graph: DependencyGraph, cycle: number[]): string {
    const steps: string[] = [];
    const reasons: string[] = [];
    for (let k = 0; k < cycle.length; k++) {
        const why = k > 0 ? graph.deps[cycle[k - 1]].get(cycle[k]) : undefined;
        if (why?.kind === 'span') continue;
        steps.push(nodeLabel(graph.nodes[cycle[k]]));
        const reason = why && implicitReason(why);
        if (reason && !reasons.includes(reason)) reasons.push(reason);
    }
    const tail = reasons.length > 0 ? ` (${reasons.join('; ')})` : '';
    return `Circular dependency detected: ${steps.join(' → ')}${tail}.`;
}

function implicitReason(why: ImplicitEdge): string | undefined {
    switch (why.kind) {
        case 'sequence':
            return `${entityLabel(why.later)} follows ${entityLabel(why.earlier)} in ${flowLabel(why.flow)}`;
        case 'inside':
            return `${entityLabel(why.child)} is inside ${flowLabel(why.container)}`;
        case 'ends':
            return `${flowLabel(why.container)} ends when ${entityLabel(why.child)} ends`;
        case 'span':
            return undefined;
    }
}

function nodeLabel(node: GraphNode): string {
    return 'id' in node ? node.id : entityLabel(node.entity);
}

// An entity by id, else title, else position (`the group on line 5`).
function entityLabel(node: AstNode): string {
    const { name, title } = node as { name?: string; title?: string };
    if (name) return name;
    if (title !== undefined) return singleLine(title);
    return `the ${positionalKind(node)} on line ${lineOf(node)}`;
}

// A swimlane, group or parallel as a place: `swimlane "x"`, `group "g"`,
// `parallel "p"`, or `the group on line 5` when it has neither id nor title.
function flowLabel(node: AstNode): string {
    const { name, title } = node as { name?: string; title?: string };
    const label = name || (title === undefined ? undefined : singleLine(title));
    if (label === undefined) return `the ${positionalKind(node)} on line ${lineOf(node)}`;
    return `${entityTypeLabel(node)} "${label}"`;
}

function positionalKind(node: AstNode): string {
    return isParallelBlock(node) ? 'parallel block' : entityTypeLabel(node);
}

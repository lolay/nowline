// Forward reference, reference resolution, inline date pin and cycle checks
// (specs/core-ast-utilities.md §3.6). Moved out of nowline-validator.ts as-is; the class
// forwards one method per check.

import type { AstNode, ValidationAcceptor } from 'langium';
import type { EntityProperty, NowlineFile } from '../../generated/ast.js';
import {
    isBreakDeclaration,
    isDefaultDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isParallelBlock,
    isSizeDeclaration,
    isStatusDeclaration,
    isTeamDeclaration,
    isWaveDeclaration,
} from '../../generated/ast.js';
import { ISO_DATE_RE, isRealIsoDate, parseIsoDate, propKey } from '../../util/props.js';
import { singleLine } from '../../util/single-line.js';
import { declarations, visitProperties } from '../ast-walk.js';
import {
    buildDependencyGraph,
    type DependencyGraph,
    findCycles,
    type GraphNode,
    type ImplicitEdge,
} from '../dependency-graph.js';
import {
    crowdedFootnoteTargets,
    FOOTNOTE_NUMBERS_SHOWN_MAX,
    undrawableFootnoteTargets,
    unresolvedReferences,
} from '../references.js';
import { entityTypeLabel, lineOf } from '../validator-utils.js';
import { isWaveBannedProperty } from '../waves.js';
import { acceptTr, resolveLocalStart } from './support.js';
import { BUILTIN_STATUS_SET } from './tables.js';

// --- Rule 15: size:/status: references resolve to earlier declarations ---
export function checkForwardReferences(file: NowlineFile, accept: ValidationAcceptor): void {
    // Declarations in source order across the file.
    const sizeOrder = new Map<string, number>();
    const statusOrder = new Map<string, number>();

    for (let i = 0; i < file.roadmapEntries.length; i++) {
        const entry = file.roadmapEntries[i];
        if (isSizeDeclaration(entry) && entry.name) {
            if (!sizeOrder.has(entry.name)) sizeOrder.set(entry.name, i);
        } else if (isStatusDeclaration(entry) && entry.name) {
            if (!statusOrder.has(entry.name)) statusOrder.set(entry.name, i);
        }
    }

    // The roadmap line and the `default` lines come before every
    // declaration, so their `status:` may name a status declared anywhere in
    // the roadmap section. A file without a roadmap section is a shared
    // config: the files that include it declare its statuses, so its
    // default lines go unchecked here.
    const defaultProps = file.roadmapDecl
        ? file.configEntries.flatMap((entry) =>
              isDefaultDeclaration(entry) ? entry.properties : [],
          )
        : [];
    for (const prop of [...(file.roadmapDecl?.properties ?? []), ...defaultProps]) {
        if (propKey(prop) !== 'status') continue;
        for (const val of statusValues(prop)) {
            if (BUILTIN_STATUS_SET.has(val) || statusOrder.has(val)) continue;
            accept(
                'error',
                `Status "${val}" is not a built-in and has no declaration. Add "status ${val}" to the roadmap section.`,
                statusRange(prop),
            );
        }
    }

    for (let i = 0; i < file.roadmapEntries.length; i++) {
        const entry = file.roadmapEntries[i];
        visitProperties(entry, (prop) => {
            if (isWaveBannedProperty(prop)) return;
            const key = propKey(prop);
            if (key === 'size' && prop.value) {
                const val = prop.value;
                const declIdx = sizeOrder.get(val);
                if (declIdx === undefined) {
                    accept(
                        'error',
                        `Size "${val}" is not declared. Add "size ${val} effort:<literal>" earlier in the roadmap section.`,
                        { node: prop, property: 'value' },
                    );
                } else if (declIdx >= i) {
                    accept(
                        'error',
                        `Size "${val}" is referenced before its declaration. Move "size ${val}" above this entity.`,
                        { node: prop, property: 'value' },
                    );
                }
            } else if (key === 'status') {
                for (const val of statusValues(prop)) {
                    if (BUILTIN_STATUS_SET.has(val)) continue;
                    const declIdx = statusOrder.get(val);
                    if (declIdx === undefined) {
                        accept(
                            'error',
                            `Status "${val}" is not a built-in and has no declaration. Add "status ${val}" earlier in the roadmap section.`,
                            statusRange(prop),
                        );
                    } else if (declIdx >= i) {
                        accept(
                            'error',
                            `Status "${val}" is referenced before its declaration. Move "status ${val}" above this entity.`,
                            statusRange(prop),
                        );
                    }
                }
            }
        });
    }
}

// A status is written `status:x`, but the list form `status:[x]` parses too,
// so rule 15 checks every value either way.
function statusValues(prop: EntityProperty): readonly string[] {
    return prop.value ? [prop.value] : (prop.values ?? []);
}

function statusRange(prop: EntityProperty): { node: EntityProperty; property: 'value' | 'values' } {
    return { node: prop, property: prop.value ? 'value' : 'values' };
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

// --- Rule 13a: a footnote's `on:` names an entity that shows its number ---
// The check itself is `undrawableFootnoteTargets` (../references.ts), shared
// with the include resolver, which reports it for included files.
export function checkFootnoteTargets(file: NowlineFile, accept: ValidationAcceptor): void {
    for (const { prop, value, index, type } of undrawableFootnoteTargets(file)) {
        acceptTr(
            accept,
            'error',
            index === undefined
                ? { node: prop, property: 'value' }
                : { node: prop, property: 'values', index },
            'NL.E0506',
            { value, type },
        );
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
// An inline ISO date literal in `after:` or `before:` pins the entity
// directly to a calendar position without a named `anchor` declaration
// (see specs/dsl.md "Inline date pins"). This check enforces:
//   - 24a: inline date allowed only on item / parallel / group, and on a
//          wave's after: (its start floor). A wave's before: is skipped
//          entirely: NL.E1105 is its only diagnostic.
//   - 24b: at most one inline date per direction (per `after:` / `before:`)
//   -  27: file with any inline date requires roadmap `start:`
//   -  28: every inline date must be on or after roadmap `start:`
//   -   1: every inline date names a real calendar day (NL.E0405)
//
// Cycle detection (`checkCircularDependencies`) skips dates entirely —
// they are not graph nodes — so this is the only validator that touches
// their date semantics. The grammar's DATE_LITERAL terminal already
// enforces the YYYY-MM-DD shape; an impossible day such as `2026-02-30`
// is NL.E0405 and skips rules 27 and 28, since layout reads it as no date
// and `Date` would roll it over to March 2.
export function checkInlineDatePins(file: NowlineFile, accept: ValidationAcceptor): void {
    const start = resolveLocalStart(file);

    const visit = (entry: AstNode): void => {
        const props = (entry as { properties?: EntityProperty[] }).properties ?? [];
        const wave = isWaveDeclaration(entry);
        const allowed =
            isItemDeclaration(entry) ||
            isParallelBlock(entry) ||
            isGroupBlock(entry) ||
            isBreakDeclaration(entry) ||
            wave;

        for (const prop of props) {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before') continue;
            if (wave && key === 'before') continue;
            const vals = prop.value ? [prop.value] : prop.values;
            const dateVals = vals.filter((v): v is string => !!v && ISO_DATE_RE.test(v));
            if (dateVals.length === 0) continue;

            if (!allowed) {
                acceptTr(accept, 'error', { node: prop }, 'NL.E0411', {
                    key,
                    type: entityTypeLabel(entry),
                });
                continue;
            }

            if (dateVals.length > 1) {
                acceptTr(accept, 'error', { node: prop }, 'NL.E0410', { key });
            }

            for (const dateVal of dateVals) {
                if (!isRealIsoDate(dateVal)) {
                    acceptTr(
                        accept,
                        'error',
                        prop.value !== undefined
                            ? { node: prop, property: 'value' }
                            : {
                                  node: prop,
                                  property: 'values',
                                  index: prop.values.indexOf(dateVal),
                              },
                        'NL.E0405',
                        { key, value: dateVal },
                    );
                    continue;
                }
                switch (start.kind) {
                    case 'invalid':
                        // Roadmap start: itself is malformed; the user
                        // already sees that error. Suppress this one to
                        // avoid noise (mirrors anchor / milestone behavior).
                        continue;
                    case 'missing':
                        acceptTr(accept, 'error', { node: prop }, 'NL.E0412', {
                            key,
                            date: dateVal,
                        });
                        continue;
                    case 'valid': {
                        const d = parseIsoDate(dateVal);
                        if (d && d < start.date) {
                            acceptTr(accept, 'error', { node: prop }, 'NL.E0413', {
                                key,
                                date: dateVal,
                                start: start.iso,
                            });
                        }
                    }
                }
            }
        }
    };

    for (const node of declarations(file)) {
        if (isNestedTeam(node)) continue;
        visit(node);
        // A date on a break follows the item's inline-date rules (specs/break.md §4.5).
        if (isItemDeclaration(node)) for (const brk of node.breaks) visit(brk);
    }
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

// The rule 24 and rule 25 walks never looked inside a team, so a team nested
// in a team is skipped to keep their diagnostics (specs/core-ast-utilities.md §6).
function isNestedTeam(node: AstNode): boolean {
    return isTeamDeclaration(node) && isTeamDeclaration(node.$container);
}

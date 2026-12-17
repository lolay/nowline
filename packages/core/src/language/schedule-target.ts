// What an `after:` or `before:` element can name and have the schedule read.
//
// Item, group, parallel, swimlane, milestone, anchor and wave ids are schedule
// targets: layout and the exporters place work against them. A person, team,
// label, size, status, footnote or the roadmap is a declared id too (so
// NL.E0302 passes), but nothing schedules against it. Inline ISO dates and a
// break's duration offsets are not ids at all and are checked where they are
// written; this predicate is only about declared nodes.

import type { AstNode } from 'langium';
import type { EntityProperty, MilestoneDeclaration, NowlineFile } from '../generated/ast.js';
import {
    isAnchorDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isMilestoneDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
    isWaveDeclaration,
} from '../generated/ast.js';
import { findWrittenProp, ISO_DATE_RE, propKey } from '../util/props.js';
import { declarations } from './ast-walk.js';

/**
 * True when `node` is something `after:` or `before:` can schedule against:
 * an item, group, parallel, swimlane, milestone, anchor or wave.
 */
export function isScheduleTarget(node: AstNode | undefined): boolean {
    return (
        node !== undefined &&
        (isItemDeclaration(node) ||
            isGroupBlock(node) ||
            isParallelBlock(node) ||
            isSwimlaneDeclaration(node) ||
            isMilestoneDeclaration(node) ||
            isAnchorDeclaration(node) ||
            isWaveDeclaration(node))
    );
}

/**
 * The ids declared in `file` that are not schedule targets: an id counts only
 * when no schedule-target declaration shares it (a repeated id is NL.E0300's,
 * and the target is the one a schedule reads).
 */
export function nonTargetIds(file: NowlineFile): Set<string> {
    const targets = new Set<string>();
    const others = new Set<string>();
    for (const node of declarations(file, { roadmap: true })) {
        const name = (node as { name?: string }).name;
        if (!name) continue;
        (isScheduleTarget(node) ? targets : others).add(name);
    }
    for (const id of targets) others.delete(id);
    return others;
}

/**
 * The ids of the milestones declared in `file` with no `date:`. Layout places
 * such a milestone after all work, so an `after:` or `before:` on an item,
 * group, parallel or swimlane that names one is read by nothing (NL.W1101) and
 * the exporters leave it out. A milestone's own `after:` is the exception:
 * layout resolves milestones in declaration order, so it reads one declared
 * before it; `ignoredMilestoneAfterTerms` holds the rule for one declared after
 * it. An id counts only when no other schedule target shares it (a
 * repeated id is NL.E0300's, and the other target is the one a schedule reads).
 */
export function floatingMilestoneIds(file: NowlineFile): Set<string> {
    const floating = new Set<string>();
    const others = new Set<string>();
    for (const node of declarations(file, { roadmap: true })) {
        const name = (node as { name?: string }).name;
        if (!name) continue;
        if (isMilestoneDeclaration(node) && !findWrittenProp(node.properties, 'date')) {
            floating.add(name);
        } else if (isScheduleTarget(node)) {
            others.add(name);
        }
    }
    for (const id of others) floating.delete(id);
    return floating;
}

/**
 * Each `after:` term of a floating milestone that layout reads nothing from:
 * one naming a floating milestone declared after it. Layout resolves
 * milestones in declaration order (`milestones` is that order), so the later
 * one has no day yet and the term reads as the roadmap start (NL.W1101). A
 * dated owner keeps its date, so its `after:` is never read and never listed;
 * a term naming itself is a loop, left to the circular-dependency check.
 *
 * `isFloating` says whether an id names a floating milestone, and is the one
 * place callers differ: the validator reads its scope's lookup, the exporters
 * the file's own ids. It is the only home of the order rule, which the
 * validator and both exporters call.
 */
export function ignoredMilestoneAfterTerms(
    milestones: readonly MilestoneDeclaration[],
    isFloating: (ref: string) => MilestoneDeclaration | undefined,
): Array<{ milestone: MilestoneDeclaration; prop: EntityProperty; ref: string }> {
    const position = new Map<MilestoneDeclaration, number>(milestones.map((m, i) => [m, i]));
    const found: Array<{ milestone: MilestoneDeclaration; prop: EntityProperty; ref: string }> = [];
    milestones.forEach((milestone, i) => {
        if (findWrittenProp(milestone.properties, 'date')) return;
        for (const prop of milestone.properties) {
            if (propKey(prop) !== 'after') continue;
            for (const ref of prop.value !== undefined ? [prop.value] : prop.values) {
                if (ISO_DATE_RE.test(ref)) continue;
                const target = isFloating(ref);
                if (target && (position.get(target) ?? -1) > i)
                    found.push({ milestone, prop, ref });
            }
        }
    });
    return found;
}

/**
 * The ids in each floating milestone's own `after:` that layout reads nothing
 * from (`ignoredMilestoneAfterTerms`), by milestone, for the exporters: they
 * drop these terms, so the milestone lands where the chart puts it. A
 * milestone with no such term has no entry.
 */
export function ignoredMilestoneAfterIds(
    file: NowlineFile,
): Map<MilestoneDeclaration, Set<string>> {
    const floating = floatingMilestoneIds(file);
    const milestones = file.roadmapEntries.filter(isMilestoneDeclaration);
    // The first declaration of an id is the one layout keeps.
    const first = new Map<string, MilestoneDeclaration>();
    for (const m of milestones) if (m.name && !first.has(m.name)) first.set(m.name, m);
    const ignored = new Map<MilestoneDeclaration, Set<string>>();
    for (const { milestone, ref } of ignoredMilestoneAfterTerms(milestones, (id) =>
        floating.has(id) ? first.get(id) : undefined,
    )) {
        const refs = ignored.get(milestone) ?? new Set<string>();
        refs.add(ref);
        ignored.set(milestone, refs);
    }
    return ignored;
}

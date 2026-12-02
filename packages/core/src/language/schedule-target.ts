// What an `after:` or `before:` element can name and have the schedule read.
//
// Item, group, parallel, swimlane, milestone, anchor and wave ids are schedule
// targets: layout and the exporters place work against them. A person, team,
// label, size, status, footnote or the roadmap is a declared id too (so
// NL.E0302 passes), but nothing schedules against it. Inline ISO dates and a
// break's duration offsets are not ids at all and are checked where they are
// written; this predicate is only about declared nodes.

import type { AstNode } from 'langium';
import type { NowlineFile } from '../generated/ast.js';
import {
    isAnchorDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isMilestoneDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
    isWaveDeclaration,
} from '../generated/ast.js';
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

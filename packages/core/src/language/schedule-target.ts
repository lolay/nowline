// What an `after:` or `before:` element can name and have the schedule read.
//
// Item, group, parallel, swimlane, milestone, anchor and wave ids are schedule
// targets: layout and the exporters place work against them. A person, team,
// label, size, status, footnote or the roadmap is a declared id too (so
// NL.E0302 passes), but nothing schedules against it. Inline ISO dates and a
// break's duration offsets are not ids at all and are checked where they are
// written; this predicate is only about declared nodes.

import type { AstNode } from 'langium';
import {
    isAnchorDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isMilestoneDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
    isWaveDeclaration,
} from '../generated/ast.js';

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

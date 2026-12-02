// Unresolved `after:`, `before:` and `on:` references (a break's after: and before: included) (specs/dsl.md, Reference
// rule 1, NL.E0302), footnote `on:` targets the chart can't mark (rule 13a,
// NL.E0506), and entities with more footnotes than the chart shows (rule
// 13b, NL.W0707). Shared by the validator, for the file it validates, and the
// include resolver, for each included file (which is never validated).

import type { AstNode } from 'langium';
import {
    type EntityProperty,
    isAnchorDeclaration,
    isFootnoteDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isMilestoneDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
    isWaveDeclaration,
    type NowlineFile,
} from '../generated/ast.js';
import { ISO_DATE_RE, propKey } from '../util/props.js';
import { declarations, firstDeclarations, referenceableIds, visitProperties } from './ast-walk.js';
import { isBreakOffset } from './break-values.js';
import { nonTargetIds } from './schedule-target.js';
import { describeNode, entityTypeLabel } from './validator-utils.js';
import { isWaveBannedProperty } from './waves.js';

/**
 * Most footnote numbers the chart shows on one entity. Past this the run
 * truncates to its first two numbers and "+" (specs/rendering.md §
 * Footnotes), and the validator warns (NL.W0707). Layout reads the same
 * constant, so the warning and the truncation can't disagree.
 */
export const FOOTNOTE_NUMBERS_SHOWN_MAX = 3;

/** One `after:`, `before:` or `on:` element that names no id declared in its file. */
export interface UnresolvedReference {
    prop: EntityProperty;
    key: 'after' | 'before' | 'on';
    value: string;
}

/**
 * Every `after:`, `before:` and `on:` element in `file` that names no id
 * declared in that same file (NL.E0302). References never cross a file
 * boundary, so the include resolver runs this on each included file too.
 */
export function unresolvedReferences(file: NowlineFile): UnresolvedReference[] {
    const declaredIds = referenceableIds(file);
    const out: UnresolvedReference[] = [];
    for (const entry of file.roadmapEntries) {
        visitProperties(entry, (prop) => {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before' && key !== 'on') return;
            // A wave's before: is NL.E1105 only.
            if (isWaveBannedProperty(prop)) return;
            const vals = prop.value ? [prop.value] : prop.values;
            for (const v of vals) {
                if (!v) continue;
                if ((key === 'after' || key === 'before') && ISO_DATE_RE.test(v)) continue;
                if (!declaredIds.has(v)) out.push({ prop, key, value: v });
            }
        });
    }
    // A break's after: and before: name the same ids (specs/break.md §4.5); an
    // offset (`2w`, `50%`) is not an id, and one inside a list is NL.E1203's.
    for (const node of declarations(file)) {
        if (!isItemDeclaration(node)) continue;
        for (const brk of node.breaks) {
            for (const prop of brk.properties) {
                const key = propKey(prop);
                if (key !== 'after' && key !== 'before') continue;
                const vals = prop.value ? [prop.value] : prop.values;
                for (const v of vals) {
                    if (!v || ISO_DATE_RE.test(v) || isBreakOffset(v)) continue;
                    if (!declaredIds.has(v)) out.push({ prop, key, value: v });
                }
            }
        }
    }
    return out;
}

/** One `after:` or `before:` element that names a declared id nothing schedules against. */
export interface NonTargetReference {
    prop: EntityProperty;
    key: 'after' | 'before';
    value: string;
    /** The entity that wrote the reference, as `item "a"`. */
    owner: string;
    /** The named entity's kind, as diagnostics print it (`person`, `roadmap`). */
    type: string;
}

/**
 * Every `after:` or `before:` element on an item, group, parallel, milestone
 * or swimlane in `file` that names an id declared there which is not a
 * schedule target (`isScheduleTarget`): a person, team, label, size, status,
 * footnote or the roadmap (NL.W0709). Ids that name nothing are NL.E0302's,
 * a wave's own `after:` is WV4's, and a break's references are NL.E1205's.
 */
export function nonTargetReferences(file: NowlineFile): NonTargetReference[] {
    const byId = firstDeclarations(file);
    const nonTargets = nonTargetIds(file);
    const out: NonTargetReference[] = [];
    for (const entry of file.roadmapEntries) {
        visitProperties(entry, (prop, owner) => {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before') return;
            if (
                !isItemDeclaration(owner) &&
                !isGroupBlock(owner) &&
                !isParallelBlock(owner) &&
                !isMilestoneDeclaration(owner) &&
                !isSwimlaneDeclaration(owner)
            ) {
                return;
            }
            const vals = prop.value ? [prop.value] : prop.values;
            for (const v of vals) {
                if (!v || ISO_DATE_RE.test(v)) continue;
                const target = byId.get(v);
                if (!target || !nonTargets.has(v)) continue;
                out.push({
                    prop,
                    key,
                    value: v,
                    owner: describeNode(owner as { $type: string; name?: string; title?: string }),
                    type: entityTypeLabel(target),
                });
            }
        });
    }
    return out;
}

/** One footnote `on:` element that names an entity the chart can't mark. */
export interface UndrawableFootnoteTarget {
    prop: EntityProperty;
    value: string;
    /** The element's index in `on:[...]`; undefined for a single `on:id`. */
    index: number | undefined;
    /** The named entity's kind, as diagnostics print it (`team`, `roadmap`). */
    type: string;
    /**
     * True when another `on:` element of the same footnote names an entity the
     * chart marks: this one is dropped (NL.W0710). False when none does, so the
     * footnote has nowhere to attach (NL.E0506).
     */
    othersRemain: boolean;
}

/**
 * Whether the chart draws a footnote's number on `node`: items, swimlanes,
 * groups, parallels, anchors, milestones and waves (specs/rendering.md §
 * Footnotes).
 */
function hostsFootnoteNumber(node: AstNode): boolean {
    return (
        isItemDeclaration(node) ||
        isSwimlaneDeclaration(node) ||
        isGroupBlock(node) ||
        isParallelBlock(node) ||
        isAnchorDeclaration(node) ||
        isMilestoneDeclaration(node) ||
        isWaveDeclaration(node)
    );
}

/**
 * Every footnote `on:` element in `file` that names a declared id the chart
 * can't mark (a person, team, label, size, status, footnote or the roadmap):
 * NL.W0710 when the footnote has another target the chart marks, NL.E0506 when
 * it has none. An id that names nothing is NL.E0302's (`unresolvedReferences`).
 */
export function undrawableFootnoteTargets(file: NowlineFile): UndrawableFootnoteTarget[] {
    const byId = firstDeclarations(file);
    const out: UndrawableFootnoteTarget[] = [];
    for (const entry of file.roadmapEntries) {
        if (!isFootnoteDeclaration(entry)) continue;
        const found: Omit<UndrawableFootnoteTarget, 'othersRemain'>[] = [];
        let drawn = false;
        for (const prop of entry.properties) {
            if (propKey(prop) !== 'on') continue;
            const single = prop.value !== undefined;
            const vals = single ? [prop.value as string] : prop.values;
            vals.forEach((value, i) => {
                const target = value ? byId.get(value) : undefined;
                if (target && hostsFootnoteNumber(target)) drawn = true;
                if (!target || hostsFootnoteNumber(target)) return;
                found.push({
                    prop,
                    value,
                    index: single ? undefined : i,
                    type: entityTypeLabel(target),
                });
            });
        }
        for (const f of found) out.push({ ...f, othersRemain: drawn });
    }
    return out;
}

/** One entity named by more footnotes than the chart shows. */
export interface CrowdedFootnoteTarget {
    /** The `on:` property of the footnote that goes past the limit. */
    prop: EntityProperty;
    value: string;
    /** The element's index in `on:[...]`; undefined for a single `on:id`. */
    index: number | undefined;
    /** How many footnotes in the file name `value`. */
    count: number;
}

/**
 * Each id that more than `FOOTNOTE_NUMBERS_SHOWN_MAX` footnotes in `file`
 * name (NL.W0707), reported once, at the first footnote past the limit. An
 * `on:` resolves in its own file only, so the file's count is the whole
 * count. A footnote naming the same id twice counts once. Only ids that
 * draw a number count: an unresolved id is NL.E0302's alone, and one the
 * chart can't mark is NL.E0506's.
 */
export function crowdedFootnoteTargets(file: NowlineFile): CrowdedFootnoteTarget[] {
    const byId = firstDeclarations(file);
    const seen = new Map<string, { count: number; first?: Omit<CrowdedFootnoteTarget, 'count'> }>();
    for (const entry of file.roadmapEntries) {
        if (!isFootnoteDeclaration(entry)) continue;
        const named = new Set<string>();
        for (const prop of entry.properties) {
            if (propKey(prop) !== 'on') continue;
            const single = prop.value !== undefined;
            const vals = single ? [prop.value as string] : prop.values;
            vals.forEach((value, i) => {
                if (!value || named.has(value)) return;
                const target = byId.get(value);
                if (!target || !hostsFootnoteNumber(target)) return;
                named.add(value);
                const tally = seen.get(value) ?? { count: 0 };
                tally.count += 1;
                if (tally.count === FOOTNOTE_NUMBERS_SHOWN_MAX + 1) {
                    tally.first = { prop, value, index: single ? undefined : i };
                }
                seen.set(value, tally);
            });
        }
    }
    const out: CrowdedFootnoteTarget[] = [];
    for (const { count, first } of seen.values()) {
        if (first) out.push({ ...first, count });
    }
    return out;
}

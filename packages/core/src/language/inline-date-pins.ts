// Inline-date pins on `after:` / `before:` (specs/dsl.md Validation Rules 24a,
// 24b, 27, 28 and the real-day check). One definition for the validator, which
// passes the file's own `start:`, and the include resolver, which runs it on
// each included file with a start it does not judge. A leaf module: it imports
// no validator code.

import type { AstNode, ValidationAcceptor } from 'langium';
import type { EntityProperty, NowlineFile, RoadmapDeclaration } from '../generated/ast.js';
import {
    isBreakDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isParallelBlock,
    isTeamDeclaration,
    isWaveDeclaration,
} from '../generated/ast.js';
import {
    findWrittenProp,
    ISO_DATE_RE,
    isRealIsoDate,
    parseIsoDate,
    propKey,
} from '../util/props.js';
import { acceptTr } from './accept-tr.js';
import { declarations } from './ast-walk.js';
import { entityTypeLabel } from './validator-utils.js';

/** A roadmap `start:` as the date rules see it. */
export type StartState =
    | { kind: 'valid'; iso: string; date: Date }
    | { kind: 'invalid' }
    | { kind: 'missing' };

/**
 * A start that is not judged: rules 27 and 28 (NL.E0412, NL.E0413) stay
 * silent. The include resolver passes it for a child whose `start:` disagrees
 * with its parent's, which is NL.E0207's to report (Include rule 11).
 */
export const UNJUDGED_START: StartState = { kind: 'invalid' };

/**
 * The roadmap `start:` as written. An impossible day (`2026-02-30`) reads as
 * absent, as it does in layout; the validator reports it as NL.E0405. (`new
 * Date` would roll it over to March 2, so a parent and child could disagree
 * on a day neither names.)
 */
export function readStartProp(decl: RoadmapDeclaration | undefined): string | undefined {
    const prop = findWrittenProp(decl?.properties ?? [], 'start');
    if (!prop?.value || !isRealIsoDate(prop.value)) return undefined;
    return prop.value;
}

/** True when the file's `roadmap` line carries a `start:` key, valid or not. */
export function declaresStart(file: NowlineFile): boolean {
    return findWrittenProp(file.roadmapDecl?.properties ?? [], 'start') !== undefined;
}

/** The start a file's own `roadmap` line gives it, as the validator reads it. */
export function resolveLocalStart(file: NowlineFile | undefined): StartState {
    const prop = findWrittenProp(file?.roadmapDecl?.properties ?? [], 'start');
    if (!prop) return { kind: 'missing' };
    const raw = prop.value;
    if (!raw || !isRealIsoDate(raw)) return { kind: 'invalid' };
    return { kind: 'valid', iso: raw, date: new Date(raw) };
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
export function inlineDatePins(
    file: NowlineFile,
    accept: ValidationAcceptor,
    start: StartState,
): void {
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
                            acceptTr(accept, 'warning', { node: prop }, 'NL.E0413', {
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

// The rule 24 and rule 25 walks never looked inside a team, so a team nested
// in a team is skipped to keep their diagnostics (specs/core-ast-utilities.md §6).
export function isNestedTeam(node: AstNode): boolean {
    return isTeamDeclaration(node) && isTeamDeclaration(node.$container);
}

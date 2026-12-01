// Inline-date pins on `after:` / `before:` (specs/dsl.md Validation Rules 24a,
// 24b, 27, 28 and the real-day check). One definition for the validator, which
// passes the file's own `start:`, and the include resolver, which runs it on
// each included file with a start it does not judge. A leaf module: it imports
// no validator code.

import type { AstNode, ValidationAcceptor } from 'langium';
import type { EntityProperty, NowlineFile } from '../generated/ast.js';
import {
    isBreakDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isParallelBlock,
    isTeamDeclaration,
    isWaveDeclaration,
} from '../generated/ast.js';
import { ISO_DATE_RE, isRealIsoDate, parseIsoDate, propKey } from '../util/props.js';
import { acceptTr } from './accept-tr.js';
import { declarations } from './ast-walk.js';
import { entityTypeLabel } from './validator-utils.js';

/** A roadmap `start:` as the date rules see it. */
export type StartState =
    | { kind: 'valid'; iso: string; date: Date }
    | { kind: 'invalid' }
    | { kind: 'missing' };

/**
 * The start an included file's pins are checked against: none, so rules 27
 * and 28 (NL.E0412, NL.E0413) stay silent. A child with no `roadmap` takes
 * its start from its parent, so judging its dates against its own absent
 * `start:` would report a file that renders correctly.
 */
export const UNJUDGED_START: StartState = { kind: 'invalid' };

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

// The rule 24 and rule 25 walks never looked inside a team, so a team nested
// in a team is skipped to keep their diagnostics (specs/core-ast-utilities.md §6).
export function isNestedTeam(node: AstNode): boolean {
    return isTeamDeclaration(node) && isTeamDeclaration(node.$container);
}

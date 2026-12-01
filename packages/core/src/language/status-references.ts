// Status references (specs/dsl.md, Validation Rule 15, NL.E0303). A
// `status:` names a built-in or a `status` declared in the file's roadmap
// section, earlier than the entry that uses it; the roadmap line and the
// `default` lines come before every declaration, so they may name any of
// the file's statuses. Statuses never cross a file. Shared by the validator,
// for the file it validates, and the include resolver, for each included
// file (which is never validated) and for the `default` lines a
// `config:merge` include contributes to the root.

import type { DefaultDeclaration, EntityProperty, NowlineFile } from '../generated/ast.js';
import { isDefaultDeclaration, isStatusDeclaration } from '../generated/ast.js';
import { propKey } from '../util/props.js';
import { visitProperties } from './ast-walk.js';
import { BUILTIN_STATUSES, UNSET_VALUE } from './value-tables.js';
import { isWaveBannedProperty } from './waves.js';

const BUILTIN_STATUS_SET: ReadonlySet<string> = new Set(BUILTIN_STATUSES);

/**
 * How a status reference fails, which picks NL.E0303's wording:
 * `section`, a roadmap or default line naming a status the roadmap section
 * does not declare; `earlier`, an entry naming one the file never declares;
 * `before`, an entry naming one declared at or after it.
 */
export type StatusProblemKind = 'section' | 'earlier' | 'before';

/** One `status:` value that does not resolve. */
export interface StatusProblem {
    prop: EntityProperty;
    /** The property the validator narrows the diagnostic to. */
    property: 'value' | 'values';
    value: string;
    kind: StatusProblemKind;
}

/** Each status a file's roadmap section declares, with its entry index (first wins). */
export function declaredStatuses(file: NowlineFile): ReadonlyMap<string, number> {
    const order = new Map<string, number>();
    file.roadmapEntries.forEach((entry, i) => {
        if (isStatusDeclaration(entry) && entry.name && !order.has(entry.name)) {
            order.set(entry.name, i);
        }
    });
    return order;
}

/**
 * Every `status:` value in `file` that names neither a built-in nor a status
 * the file declares in time. A file without a roadmap section is a shared
 * config: the files that include it declare its statuses, so its default
 * lines are left to `mergedDefaultStatusProblems`.
 */
export function statusProblems(file: NowlineFile): StatusProblem[] {
    const order = declaredStatuses(file);
    const out: StatusProblem[] = [];

    const defaultProps = file.roadmapDecl
        ? file.configEntries.flatMap((entry) =>
              isDefaultDeclaration(entry) ? entry.properties : [],
          )
        : [];
    for (const prop of [...(file.roadmapDecl?.properties ?? []), ...defaultProps]) {
        if (propKey(prop) !== 'status') continue;
        for (const value of statusValues(prop)) {
            if (BUILTIN_STATUS_SET.has(value) || order.has(value)) continue;
            out.push({ prop, property: statusProperty(prop), value, kind: 'section' });
        }
    }

    file.roadmapEntries.forEach((entry, i) => {
        visitProperties(entry, (prop) => {
            if (isWaveBannedProperty(prop) || propKey(prop) !== 'status') return;
            for (const value of statusValues(prop)) {
                if (BUILTIN_STATUS_SET.has(value)) continue;
                const declIdx = order.get(value);
                if (declIdx !== undefined && declIdx < i) continue;
                out.push({
                    prop,
                    property: statusProperty(prop),
                    value,
                    kind: declIdx === undefined ? 'earlier' : 'before',
                });
            }
        });
    });
    return out;
}

/**
 * Every `status:` value on `decl`, a `default` line the root's merged config
 * took from an included file, that names neither a built-in nor a status
 * the root file declares: the line applies to the root's entities, so it is
 * checked as if the root had written it.
 */
export function mergedDefaultStatusProblems(
    decl: DefaultDeclaration,
    rootFile: NowlineFile,
): StatusProblem[] {
    const order = declaredStatuses(rootFile);
    const out: StatusProblem[] = [];
    for (const prop of decl.properties) {
        if (propKey(prop) !== 'status') continue;
        for (const value of statusValues(prop)) {
            if (BUILTIN_STATUS_SET.has(value) || order.has(value)) continue;
            out.push({ prop, property: statusProperty(prop), value, kind: 'section' });
        }
    }
    return out;
}

// A status is written `status:x`, but the list form `status:[x]` parses too,
// so rule 15 checks every value either way.
// `none` unsets the key rather than naming a status (specs/dsl.md § Defaults,
// "Unsetting a key"); in a list it is NL.E0415.
function statusValues(prop: EntityProperty): readonly string[] {
    const values = prop.value ? [prop.value] : (prop.values ?? []);
    return values.filter((value) => value !== UNSET_VALUE);
}

function statusProperty(prop: EntityProperty): 'value' | 'values' {
    return prop.value ? 'value' : 'values';
}

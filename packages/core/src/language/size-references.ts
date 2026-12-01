// Size references (specs/dsl.md, Validation Rule 15, NL.E0304). A `size:`
// names a `size` declared in the file's roadmap section, earlier than the
// entry that uses it. Sizes never cross a file. Shared by the validator, for
// the file it validates, and the include resolver, for each included file
// (which is never validated).

import type { EntityProperty, NowlineFile } from '../generated/ast.js';
import { isSizeDeclaration } from '../generated/ast.js';
import { propKey } from '../util/props.js';
import { visitProperties } from './ast-walk.js';
import { isWaveBannedProperty } from './waves.js';

/**
 * How a size reference fails, which picks NL.E0304's wording: `earlier`, the
 * file never declares the size; `before`, it declares it at or after the
 * entry that uses it.
 */
export type SizeProblemKind = 'earlier' | 'before';

/** One `size:` value that does not resolve. */
export interface SizeProblem {
    prop: EntityProperty;
    value: string;
    kind: SizeProblemKind;
}

/** Every `size:` value in `file` that names no size the file declares in time, in source order. */
export function sizeProblems(file: NowlineFile): SizeProblem[] {
    // Declarations in source order across the file (first wins).
    const order = new Map<string, number>();
    file.roadmapEntries.forEach((entry, i) => {
        if (isSizeDeclaration(entry) && entry.name && !order.has(entry.name)) {
            order.set(entry.name, i);
        }
    });

    const out: SizeProblem[] = [];
    file.roadmapEntries.forEach((entry, i) => {
        visitProperties(entry, (prop) => {
            if (isWaveBannedProperty(prop) || propKey(prop) !== 'size' || !prop.value) return;
            const declIdx = order.get(prop.value);
            if (declIdx !== undefined && declIdx < i) return;
            out.push({
                prop,
                value: prop.value,
                kind: declIdx === undefined ? 'earlier' : 'before',
            });
        });
    });
    return out;
}

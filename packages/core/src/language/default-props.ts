// The non-style keys a `default <entity>` line applies (specs/dsl.md §
// Defaults), in one place for layout and the exporters. Style keys apply
// through `style-chain.ts` instead. Exported only through
// `@nowline/core/internal`. A leaf module: it imports nothing but the
// generated AST types, `value-tables.ts` and `util/props.ts`.

import type { DefaultDeclaration, EntityProperty } from '../generated/ast.js';
import { propKey } from '../util/props.js';
import { DEFAULT_APPLIED_KEYS } from './value-tables.js';

/**
 * `props` plus each key of the `default <entityKeyword>` line in `defaults`
 * that the entity does not set and that a default applies
 * (`DEFAULT_APPLIED_KEYS`). The entity's own value wins the whole key: an
 * item's `labels:[a]` replaces a default `labels:[b]`, it does not merge.
 * Returns `props` itself when nothing applies.
 */
export function withDefaultProps(
    entityKeyword: string,
    props: EntityProperty[],
    defaults: ReadonlyMap<string, DefaultDeclaration> | undefined,
): EntityProperty[] {
    const decl = defaults?.get(entityKeyword);
    if (!decl) return props;
    const applied = DEFAULT_APPLIED_KEYS[entityKeyword];
    if (!applied || applied.length === 0) return props;
    const own = new Set(props.map(propKey));
    const added: EntityProperty[] = [];
    for (const prop of decl.properties) {
        const key = propKey(prop);
        if (!applied.includes(key) || own.has(key)) continue;
        // First occurrence wins, as `findProp` reads it.
        own.add(key);
        added.push(prop);
    }
    return added.length === 0 ? props : [...props, ...added];
}

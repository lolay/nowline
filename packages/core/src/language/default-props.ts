// The non-style keys a `default <entity>` line applies (specs/dsl.md §
// Defaults), in one place for layout and the exporters. Style keys apply
// through `style-chain.ts` instead. Exported only through
// `@nowline/core/internal`. A leaf module: it imports nothing but the
// generated AST types, `value-tables.ts` and `util/props.ts`.

import type { DefaultDeclaration, EntityProperty } from '../generated/ast.js';
import { propKey } from '../util/props.js';
import { DEFAULT_APPLIED_KEYS, UNSET_VALUE, UNSETTABLE_KEYS } from './value-tables.js';

/**
 * Whether `prop` unsets its key (specs/dsl.md § Defaults, Unsetting a key):
 * `none` written bare on an `UNSETTABLE_KEYS` key, or an empty list
 * (`labels:[]`) on one.
 */
export function isUnsetProp(prop: EntityProperty): boolean {
    if (!UNSETTABLE_KEYS.includes(propKey(prop))) return false;
    if (prop.value === undefined) return prop.values.length === 0;
    return prop.value === UNSET_VALUE;
}

// `props` minus every key whose first occurrence unsets it, later duplicates
// included, so the key reads as absent the way `findProp` would have read it.
function withoutUnsetKeys(props: EntityProperty[]): EntityProperty[] {
    const unset = new Set<string>();
    const seen = new Set<string>();
    for (const prop of props) {
        const key = propKey(prop);
        if (seen.has(key)) continue;
        seen.add(key);
        if (isUnsetProp(prop)) unset.add(key);
    }
    return unset.size === 0 ? props : props.filter((prop) => !unset.has(propKey(prop)));
}

/**
 * `props` as layout and the exporters read them: plus each key of the
 * `default <entityKeyword>` line in `defaults` that the entity does not set
 * and that a default applies (`DEFAULT_APPLIED_KEYS`), minus every key the
 * entity unsets (`isUnsetProp`). The entity's own value wins the whole key:
 * an item's `labels:[a]` replaces a default `labels:[b]`, it does not merge,
 * and its `labels:none` keeps the default off and then reads as no `labels:`
 * at all. Works for any keyword, so the roadmap line, a team or a wave drops
 * its unset keys too. Returns `props` itself when nothing changes.
 */
export function withDefaultProps(
    entityKeyword: string,
    props: EntityProperty[],
    defaults: ReadonlyMap<string, DefaultDeclaration> | undefined,
): EntityProperty[] {
    const own = withoutUnsetKeys(props);
    const decl = defaults?.get(entityKeyword);
    const applied = DEFAULT_APPLIED_KEYS[entityKeyword];
    if (!decl || !applied || applied.length === 0) return own;
    // Keys the entity writes, unset ones included: an unset key stops the default.
    const written = new Set(props.map(propKey));
    const added: EntityProperty[] = [];
    for (const prop of decl.properties) {
        const key = propKey(prop);
        if (!applied.includes(key) || written.has(key)) continue;
        // First occurrence wins, as `findProp` reads it.
        written.add(key);
        // A default line's own `none` sets nothing (NL.W0708).
        if (!isUnsetProp(prop)) added.push(prop);
    }
    return added.length === 0 ? own : [...own, ...added];
}

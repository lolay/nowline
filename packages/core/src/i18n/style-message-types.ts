// Argument shapes for the style-key-not-drawn warning (NL.W0703) and the
// attribution-position fallback insight (NL.I1009).

/**
 * A style key an entity does not draw (NL.W0703). On a `default <entity>`
 * line, `key` is the key and `roadmapOnly` says it is one only the roadmap
 * reads. On a `style:` reference, `style` names the style, `keys` lists every
 * key it sets that `entity` (the entity as `describeNode` names it, or
 * `"default <entity>"`) does not draw, and `key` is the first of them.
 * For a `hide:` part the entity does not draw, `part` is that part, `entity`
 * names the entity (or `"default <entity>"`) and `parts` lists the parts its
 * type can hide.
 */
export interface W0703Args {
    key: string;
    entityType: string;
    roadmapOnly?: boolean;
    style?: string;
    keys?: readonly string[];
    entity?: string;
    part?: string;
    parts?: readonly string[];
}

/**
 * `attribution-position` named a slot with no room for the mark, so it draws
 * at the bottom instead (NL.I1009). `slot` is the one asked for. `header` has
 * no room only when the roadmap draws no card. `pages` (1-based, ascending) is
 * set by a paged export: the pages whose last swimlane left no room, whose
 * mark then draws at the bottom of every page.
 */
export interface I1009Args {
    slot: 'swimlane' | 'header';
    pages?: readonly number[];
}

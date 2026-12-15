// Argument shape for the style-key-not-drawn warning (NL.W0703).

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

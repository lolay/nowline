// The style precedence chain of specs/rendering.md § Style Precedence, levels
// 2-4, in one place (specs/core-ast-utilities.md §3.3). Core owns the order;
// layout owns what a key means (colours, size buckets, theme fallbacks), and
// NL.W0704 reads the same order to predict the roadmap's resolved style.
// Exported only through `@nowline/core/internal`. A leaf module: it imports
// nothing but the generated AST types and `util/props.ts`.
//
// A label's `style:` is not a level: it styles the label's own chip, never the
// entity the label is on (specs/dsl.md § Label Declaration). Layout resolves
// the chip as a `label` entity of its own (`resolveLabelChipStyle`).

import type { DefaultDeclaration, EntityProperty, StyleDeclaration } from '../generated/ast.js';
import { findProp } from '../util/props.js';

/** Where `styleLayers` looks up `style:` and `default <entity>`. */
export interface StyleSources {
    /** Style id to its declaration. */
    styles: ReadonlyMap<string, StyleDeclaration>;
    /** Entity type (`roadmap`, `item`, ...) to its `default` line. */
    defaults: ReadonlyMap<string, DefaultDeclaration>;
}

/**
 * One layer of rendering.md § Style Precedence levels 2-4, in application
 * order. A style layer whose `decl` is undefined names a style that the
 * sources do not hold.
 */
export type StyleLayer =
    | {
          level: 'default-style' | 'entity-style';
          id: string;
          decl: StyleDeclaration | undefined;
      }
    | { level: 'default'; props: readonly EntityProperty[] };

/**
 * Levels 2-4 for an entity of `entityType` with `props`: the `default` line's
 * `style:` then its own keys, the entity's `style:`, its own keys. A later
 * layer wins a key. A `style:` that `sources` does not hold is a layer with
 * `decl` undefined, so a caller can tell "unset" from "set somewhere it cannot
 * see". The entity's `labels:` add no layer.
 */
export function styleLayers(
    entityType: string,
    props: readonly EntityProperty[],
    sources: StyleSources,
): StyleLayer[] {
    const layers: StyleLayer[] = [];

    // Level 2: the `default <entity>` line, its `style:` first and its own
    // keys on top (the same order levels 3 and 4 use on the entity).
    const defaultDecl = sources.defaults.get(entityType);
    if (defaultDecl) {
        const defaultStyle = styleLayer('default-style', defaultDecl.properties, sources);
        if (defaultStyle) layers.push(defaultStyle);
        layers.push({ level: 'default', props: defaultDecl.properties });
    }

    // Level 3: the entity's own `style:`.
    const entityStyle = styleLayer('entity-style', props, sources);
    if (entityStyle) layers.push(entityStyle);

    // No level 4: a raw style key on an entity is NL.E0804, a warning, and is
    // ignored, so only a declared style or a `default` line styles it.
    return layers;
}

/** The layer of the `style:` in `props`, or undefined when it has none. */
function styleLayer(
    level: 'default-style' | 'entity-style',
    props: readonly EntityProperty[],
    sources: StyleSources,
): StyleLayer | undefined {
    const id = findProp(props, 'style')?.value;
    if (!id) return undefined;
    return { level, id, decl: sources.styles.get(id) };
}

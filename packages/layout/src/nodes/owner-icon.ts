// The glyph that leads an owner's name in a swimlane's frame tab and a
// group's or parallel's header: a person or people glyph, replaced by the
// person's or team's own `icon:` (specs/rendering.md "Entity icons").

import { resolveEntityIcon } from '../entity-icon.js';
import type { LayoutContext } from '../layout-context.js';
import type { AuthoredStyle, LaneOwnerIcon } from '../types.js';

/**
 * The style of the person or team `raw` names; undefined when it has none.
 * A team wins over a person with the same id, as in `resolveOwnerDisplay`.
 */
export function ownerStyleOf(
    raw: string | undefined,
    ctx: Pick<LayoutContext, 'teams' | 'vocabularyStyles'>,
): AuthoredStyle | undefined {
    if (raw === undefined) return undefined;
    return ctx.teams.has(raw)
        ? ctx.vocabularyStyles.teams.get(raw)
        : ctx.vocabularyStyles.persons.get(raw);
}

/**
 * What an owner's `icon:` draws in place of the person or people glyph
 * (`ownerIcon`): the resolved icon, or `none`, which drops the glyph.
 * Empty when the owner sets no `icon:`, so the default glyph draws.
 */
export function ownerIconEntry(
    icon: string | undefined,
    ctx: Pick<LayoutContext, 'symbols'>,
): { ownerIcon?: LaneOwnerIcon } {
    if (icon === undefined) return {};
    const resolved = resolveEntityIcon(icon, ctx.symbols);
    return { ownerIcon: resolved ?? { kind: 'none' } };
}

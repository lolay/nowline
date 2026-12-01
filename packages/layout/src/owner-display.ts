// How a header shows an `owner:`: the person's or team's title (nested
// teams included), else the bare id, plus which glyph leads it and the
// owner's own style. Swimlane frame tabs, group and parallel headers, the
// roadmap header and footnote entries share it, and it resolves names the
// way an item's owner does.

import type { PersonDeclaration, SymbolDeclaration, TeamDeclaration } from '@nowline/core';
import { resolveEntityIcon } from './entity-icon.js';
import { estimateOwnerTextWidth } from './frame-tab-geometry.js';
import { estimateTextWidth } from './text-measure.js';
import type { AuthoredStyle, OwnerIcon, OwnerKind } from './types.js';

/** A resolved owner: the text to draw and the glyph that leads it. */
export interface OwnerDisplay {
    text: string;
    /** `person` for a declared person; `team` for a team or an id that names neither. */
    kind: OwnerKind;
    /** The owner's own `style:` (`text`, `font`, `weight`, `italic`, `icon`), when it sets any. */
    style?: AuthoredStyle;
    /** What the style's `icon:` swaps for the glyph; omitted to draw the person or people glyph. */
    icon?: OwnerIcon;
}

/** What resolves an owner id: the declared people and teams, their styles and the symbols an icon names. */
export interface OwnerActors {
    teams: Map<string, TeamDeclaration>;
    persons: Map<string, PersonDeclaration>;
    vocabularyStyles: {
        teams: ReadonlyMap<string, AuthoredStyle>;
        persons: ReadonlyMap<string, AuthoredStyle>;
    };
    symbols: Map<string, SymbolDeclaration>;
}

/** The owner icon a style's `icon` draws, or undefined to draw the person or people glyph. */
function ownerIcon(
    icon: string | undefined,
    symbols: Map<string, SymbolDeclaration>,
): OwnerIcon | undefined {
    if (icon === undefined) return undefined;
    return resolveEntityIcon(icon, symbols) ?? { kind: 'none' };
}

/**
 * The owner `raw` names, as a header draws it, with its own style; undefined
 * without one, and when that style sets `text:none`, unless it also sets an
 * `icon:` that draws: then `text` is `''` and the icon shows alone
 * (specs/rendering.md "Entity icons"). A team wins over a person with the
 * same id, as for an item's owner.
 */
export function resolveOwnerDisplay(
    raw: string | undefined,
    actors: OwnerActors,
): OwnerDisplay | undefined {
    if (!raw) return undefined;
    const team = actors.teams.get(raw);
    const person = team ? undefined : actors.persons.get(raw);
    const kind: OwnerKind = person ? 'person' : 'team';
    const text = (team ?? person)?.title ?? raw;
    const style = team
        ? actors.vocabularyStyles.teams.get(raw)
        : person
          ? actors.vocabularyStyles.persons.get(raw)
          : undefined;
    if (!style) return { text, kind };
    const icon = ownerIcon(style.icon, actors.symbols);
    if (style.text === 'none') {
        return icon && icon.kind !== 'none' ? { text: '', kind, style, icon } : undefined;
    }
    return { text, kind, style, ...(icon ? { icon } : {}) };
}

/** Width (px) of the glyph slot before an owner name; 0 when its style sets `icon:none`. */
export function ownerGlyphSlot(
    glyphPx: number,
    gapPx: number,
    style: AuthoredStyle | undefined,
): number {
    return style?.icon === 'none' ? 0 : glyphPx + gapPx;
}

/**
 * Width (px) of an owner name at `fontSizePx`: the surface's own estimate
 * (`base`, the flat pessimistic one by default), or the styled estimate when
 * that is wider, so a bold or mono name never overruns what layout reserved.
 * Unstyled, it is `base` exactly.
 */
export function estimateOwnerNameWidth(
    text: string,
    fontSizePx: number,
    style: AuthoredStyle | undefined,
    base: number = estimateTextWidth(text, fontSizePx),
): number {
    return style ? Math.max(base, estimateOwnerTextWidth(text, fontSizePx, style)) : base;
}

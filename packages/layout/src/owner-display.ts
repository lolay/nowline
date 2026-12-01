// How a header shows an `owner:`: the person's or team's title (nested
// teams included), else the bare id, plus which glyph leads it. Swimlane
// frame tabs, group and parallel headers and the roadmap header share it,
// and it resolves names the way an item's owner does.

import type { PersonDeclaration, TeamDeclaration } from '@nowline/core';
import type { OwnerKind } from './types.js';

/** A resolved owner: the text to draw and the glyph that leads it. */
export interface OwnerDisplay {
    text: string;
    /** `person` for a declared person; `team` for a team or an id that names neither. */
    kind: OwnerKind;
}

/**
 * The owner `raw` names, as a header draws it; undefined without one. A
 * team wins over a person with the same id, as for an item's owner.
 */
export function resolveOwnerDisplay(
    raw: string | undefined,
    actors: { teams: Map<string, TeamDeclaration>; persons: Map<string, PersonDeclaration> },
): OwnerDisplay | undefined {
    if (!raw) return undefined;
    const team = actors.teams.get(raw);
    if (team) return { text: team.title ?? raw, kind: 'team' };
    const person = actors.persons.get(raw);
    if (person) return { text: person.title ?? raw, kind: 'person' };
    return { text: raw, kind: 'team' };
}

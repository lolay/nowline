import type {
    AnchorDeclaration,
    ColorDeclaration,
    EntityProperty,
    FootnoteDeclaration,
    GroupBlock,
    ItemDeclaration,
    LabelDeclaration,
    MilestoneDeclaration,
    NonWorkingDeclaration,
    NowlineFile,
    ParallelBlock,
    PersonDeclaration,
    SizeDeclaration,
    StatusDeclaration,
    StyleDeclaration,
    SwimlaneDeclaration,
    SymbolDeclaration,
    TeamDeclaration,
    WaveDeclaration,
    WorkingDeclaration,
} from '@nowline/core';
import {
    isAnchorDeclaration,
    isColorDeclaration,
    isFootnoteDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isLabelDeclaration,
    isMilestoneDeclaration,
    isNonWorkingDeclaration,
    isNowlineFile,
    isParallelBlock,
    isPersonDeclaration,
    isSizeDeclaration,
    isStatusDeclaration,
    isStyleDeclaration,
    isSwimlaneDeclaration,
    isSymbolDeclaration,
    isTeamDeclaration,
    isWaveDeclaration,
    isWorkingDeclaration,
} from '@nowline/core';
import { declarations, propKey, visitProperties } from '@nowline/core/internal';
import type { AstNode, CstNode, LangiumDocument } from 'langium';
import { CstUtils, GrammarUtils } from 'langium';
import type { Range } from '../lsp-protocol.js';

/**
 * Property keys whose value(s) name another entity in the same file. Used by
 * definition / references / rename / completion to decide whether the cursor
 * sits on an id reference.
 *
 * Wider than the validator's `checkReferenceResolution` (which is strict only
 * for sequencing — `after` / `before` / `on`). Categorisation references
 * (`size` / `status` / `style` / `labels`), decoration references
 * (`icon` / `capacity-icon`), and the ownership reference (`owner`) are
 * permissive in the validator (an undeclared id is not an error) but still
 * navigable when a declaration exists.
 *
 * `footnote:` is intentionally absent — the legacy `item … footnote:foo`
 * form was removed in favor of the spec-mandated reverse direction.
 * Footnote association flows only from the footnote declaration's `on:`,
 * and the validator now rejects `footnote:` as a property on host entities.
 *
 * Every key here must be one the validator accepts; `reference-keys.test.ts`
 * checks that.
 */
export const REFERENCE_PROP_KEYS = new Set([
    'after',
    'before',
    'on',
    'owner',
    'size',
    'status',
    'style',
    'labels',
    'icon',
    'capacity-icon',
    'wave',
]);

/**
 * Value-completion sources. The vocabularies are core's (`value-tables.ts`):
 * the validator checks values against the same lists, so the editor offers
 * exactly what validates. Kept as `@nowline/lsp` exports. `WEEKDAY_NAMES` is
 * the weekday names `every:` takes, Sunday first.
 */
export {
    BREAK_KEYS,
    BUILTIN_CAPACITY_ICONS,
    BUILTIN_ICON_NAMES,
    BUILTIN_STATUSES,
    CALENDAR_MODES,
    COLOR_NAMES,
    COLOR_THEME_KEY_ALIASES,
    COLOR_THEME_KEYS,
    COLOR_VALUE_KEYS,
    HIDE_PARTS,
    INCLUDE_MODES,
    NON_WORKING_DISPLAYS,
    STYLE_PROP_ENUMS,
    UNSET_VALUE,
    UNSETTABLE_KEYS,
    WEEKDAYS as WEEKDAY_NAMES,
} from '@nowline/core/internal';

/** `prop.key` without a trailing `:` (core's, kept as an `@nowline/lsp` export). */
export { propKey };

/**
 * Named declaration shapes we expose for navigation. All have `name?: string`,
 * `title?: string`, and `properties?: EntityProperty[]`.
 *
 * Includes both roadmap-section declarations (item, swimlane, person, …) and
 * config-section declarations (`style`, `symbol`) so cmd+click on
 * `style:enterprise-style` and `icon:my-symbol` resolves to the right place.
 * `color` declarations are here so hover describes them, but colors have a
 * namespace of their own (specs/dsl.md rule 17q), so like the calendar
 * declarations they stay out of the shared id index (`isOutsideEntityIndex`).
 *
 * `non-working` and `working` declarations are here so `declarationAt` (hover)
 * sees them, but `collectNamedEntities` skips them: nothing references a
 * calendar declaration by id, so they stay out of reference completion,
 * definition and rename.
 */
export type NamedEntity =
    | RoadmapEntryNamed
    | ItemDeclaration
    | ParallelBlock
    | GroupBlock
    | StyleDeclaration
    | SymbolDeclaration
    | ColorDeclaration
    | NonWorkingDeclaration
    | WorkingDeclaration;

type RoadmapEntryNamed =
    | SwimlaneDeclaration
    | AnchorDeclaration
    | MilestoneDeclaration
    | FootnoteDeclaration
    | PersonDeclaration
    | TeamDeclaration
    | LabelDeclaration
    | SizeDeclaration
    | StatusDeclaration
    | WaveDeclaration;

/**
 * True for a `non-working` or `working` declaration. Hover describes them, but
 * nothing references a calendar declaration by id, so definition, references
 * and rename leave them alone.
 */
export function isCalendarDeclaration(entity: AstNode): boolean {
    return isNonWorkingDeclaration(entity) || isWorkingDeclaration(entity);
}

/**
 * True for a declaration that stays out of the shared id index, and so out of
 * definition, references and rename: a calendar declaration (nothing names
 * it) or a `color` (its ids live in their own namespace, so a color and a
 * style or item may share an id; `bg:`, `fg:` and `text:` are not reference
 * keys). Hover still describes the declaration itself.
 */
export function isOutsideEntityIndex(entity: AstNode): boolean {
    return isCalendarDeclaration(entity) || isColorDeclaration(entity);
}

/** The file's named `color` declarations, in source order. */
export function colorDeclarations(file: NowlineFile): ColorDeclaration[] {
    return file.configEntries.filter(
        (e): e is ColorDeclaration => isColorDeclaration(e) && Boolean(e.name),
    );
}

/**
 * Collect every entity that owns an `id`, in the order of core's declaration
 * walk (config entries first, then roadmap entries with their track content or
 * nested teams): the roadmap-section entities `@nowline/core`'s
 * `referenceableIds` covers, plus the named config-section declarations
 * (`style`, `symbol`) so style and symbol references navigate correctly.
 * The LSP skips the roadmap line itself (not walked here) and the calendar
 * declarations (`isCalendarDeclaration`); anonymous declarations have no id.
 */
export function collectNamedEntities(file: NowlineFile): NamedEntity[] {
    const out: NamedEntity[] = [];
    for (const node of declarations(file, { config: true })) {
        if (!(node as { name?: string }).name || isOutsideEntityIndex(node)) continue;
        out.push(node as NamedEntity);
    }
    return out;
}

/**
 * Build a map from id → declaring entity. When a name appears multiple times
 * the validator already flags it; we keep the first occurrence so navigation
 * is deterministic.
 */
export function buildEntityIndex(file: NowlineFile): Map<string, NamedEntity> {
    const index = new Map<string, NamedEntity>();
    for (const ent of collectNamedEntities(file)) {
        const id = ent.name;
        if (id && !index.has(id)) index.set(id, ent);
    }
    return index;
}

/** Visit every `EntityProperty` reachable from a roadmap entry, depth-first. */
export { visitProperties };

/**
 * Iterate every `EntityProperty` in the file, including those on the roadmap
 * declaration itself, plus the properties on top-level config entries (style /
 * default / symbol blocks). Useful for find-references and completion when the
 * cursor isn't necessarily inside a roadmap entry.
 */
export function visitAllProperties(
    file: NowlineFile,
    visit: (prop: EntityProperty, owner: AstNode) => void,
): void {
    if (file.roadmapDecl) {
        for (const p of file.roadmapDecl.properties) visit(p, file.roadmapDecl);
    }
    for (const entry of file.roadmapEntries) visitProperties(entry, visit);
    // `BreakDeclaration` is not a declaration the shared walkers visit (it has
    // no id), so the ids a break's `after:` / `before:` name are walked here
    // (specs/break.md §8).
    for (const node of declarations(file)) {
        if (!isItemDeclaration(node)) continue;
        for (const brk of node.breaks) {
            for (const p of brk.properties) visit(p, brk);
        }
    }
}

/**
 * Pull the `NowlineFile` AST root from a Langium document.
 */
export function fileFromDocument(document: LangiumDocument): NowlineFile | undefined {
    const root = document.parseResult?.value as AstNode | undefined;
    return root && isNowlineFile(root) ? (root as NowlineFile) : undefined;
}

/**
 * Find the leaf CST node directly under the given offset. Wraps
 * `CstUtils.findLeafNodeAtOffset` to make the call sites read clearly.
 */
export function leafAt(document: LangiumDocument, offset: number): CstNode | undefined {
    const root = document.parseResult?.value?.$cstNode;
    if (!root) return undefined;
    return CstUtils.findLeafNodeAtOffset(root, offset);
}

/**
 * When `leaf` sits inside the value(s) of an `EntityProperty`, return the
 * containing property along with the matched value text. Returns `undefined`
 * when the leaf is the property key, surrounding punctuation, or otherwise
 * outside a property value.
 *
 * Used by definition / hover / references to detect "cursor on a reference".
 */
export function propertyValueAt(
    leaf: CstNode | undefined,
): { prop: EntityProperty; value: string; valueNode: CstNode } | undefined {
    if (!leaf) return undefined;
    let node: CstNode | undefined = leaf;
    while (node && node.astNode.$type !== 'EntityProperty') node = node.container;
    if (!node) return undefined;
    const prop = node.astNode as EntityProperty;
    const text = leaf.text;
    if (prop.value === text) {
        return { prop, value: prop.value, valueNode: leaf };
    }
    if (prop.values?.includes(text)) {
        return { prop, value: text, valueNode: leaf };
    }
    return undefined;
}

/**
 * When `leaf` is the `name=ID` token of a named entity declaration, return the
 * declaring entity. Returns `undefined` for any other position, including the
 * declaration keyword (`wave wave "W"` names its wave after the keyword).
 */
export function declarationAt(leaf: CstNode | undefined): NamedEntity | undefined {
    if (!leaf) return undefined;
    const owner = leaf.astNode as AstNode & { name?: string };
    if (!owner || typeof owner.name !== 'string') return undefined;
    if (owner.name !== leaf.text) return undefined;
    const nameNode = nameNodeOf(owner);
    if (!nameNode || leaf.offset < nameNode.offset || leaf.end > nameNode.end) return undefined;
    if (
        isSwimlaneDeclaration(owner) ||
        isItemDeclaration(owner) ||
        isParallelBlock(owner) ||
        isGroupBlock(owner) ||
        isAnchorDeclaration(owner) ||
        isMilestoneDeclaration(owner) ||
        isFootnoteDeclaration(owner) ||
        isPersonDeclaration(owner) ||
        isTeamDeclaration(owner) ||
        isLabelDeclaration(owner) ||
        isSizeDeclaration(owner) ||
        isStatusDeclaration(owner) ||
        isWaveDeclaration(owner) ||
        isStyleDeclaration(owner) ||
        isSymbolDeclaration(owner) ||
        isColorDeclaration(owner) ||
        isNonWorkingDeclaration(owner) ||
        isWorkingDeclaration(owner)
    ) {
        return owner as NamedEntity;
    }
    return undefined;
}

/**
 * Look up the `name=ID` token range of the entity that declares `id`. Walks
 * `collectNamedEntities` so config-section declarations (style / symbol)
 * participate. Returns `undefined` when no declaration matches.
 *
 * Replaces the per-provider `findDeclarationRange` helpers in
 * references.ts and rename.ts so all providers agree on what "declared"
 * means.
 */
export function findDeclarationRange(file: NowlineFile, id: string): Range | undefined {
    for (const ent of collectNamedEntities(file)) {
        if (ent.name === id) {
            const range = nameRangeOf(ent);
            if (range) return range;
        }
    }
    return undefined;
}

/**
 * Render a one-line "type id" label used by hover and document-symbols.
 */
export function entityKind(entity: AstNode): string {
    // `NonWorkingDeclaration` would lowercase to `nonworking`; the keyword is hyphenated.
    if (entity.$type === 'NonWorkingDeclaration') return 'non-working';
    return entity.$type
        .replace(/Declaration$/, '')
        .replace(/Block$/, '')
        .toLowerCase();
}

/**
 * Find the range of the given entity's `name=ID` token. Uses the grammar
 * assignment rather than matching leaf text, so a name that equals the
 * declaration keyword (`wave wave "W"`) resolves to the name, not the
 * keyword. Returns `undefined` when the entity has no `name` (anonymous
 * declaration) or no CST node.
 */
export function nameRangeOf(entity: AstNode): Range | undefined {
    return nameNodeOf(entity)?.range;
}

// The CST node assigned to the entity's `name` property.
function nameNodeOf(entity: AstNode): CstNode | undefined {
    const name = (entity as { name?: string }).name;
    if (!name || !entity.$cstNode) return undefined;
    return GrammarUtils.findNodeForProperty(entity.$cstNode, 'name');
}

/**
 * Iterate every leaf CST node inside the given root. Convenience wrapper over
 * `CstUtils.flattenCst` so call sites don't need to import the namespace.
 */
export function* flattenLeaves(root: CstNode): IterableIterator<CstNode> {
    for (const leaf of CstUtils.flattenCst(root)) yield leaf;
}

import { isSwimlaneDeclaration } from '@nowline/core';
import { HIDE_PARTS_BY_ENTITY } from '@nowline/core/internal';
import { type AstNode, CstUtils, type LangiumDocument, type MaybePromise } from 'langium';
import {
    type CompletionAcceptor,
    type CompletionContext,
    DefaultCompletionProvider,
    type NextFeature,
} from 'langium/lsp';
import {
    type CancellationToken,
    type CompletionItem,
    CompletionItemKind,
    type CompletionList,
    type CompletionParams,
} from '../lsp-protocol.js';
import type { NowlineLspServices } from '../nowline-lsp-module.js';
import {
    BREAK_KEYS,
    BUILTIN_CAPACITY_ICONS,
    BUILTIN_ICON_NAMES,
    BUILTIN_STATUSES,
    CALENDAR_MODES,
    COLOR_NAMES,
    COLOR_THEME_KEY_ALIASES,
    COLOR_THEME_KEYS,
    COLOR_VALUE_KEYS,
    collectNamedEntities,
    colorDeclarations,
    entityKind,
    fileFromDocument,
    HIDE_PARTS,
    INCLUDE_MODES,
    type NamedEntity,
    NON_WORKING_DISPLAYS,
    REFERENCE_PROP_KEYS,
    STYLE_PROP_ENUMS,
    UNSET_VALUE,
    UNSETTABLE_KEYS,
    WEEKDAY_NAMES,
} from '../references/ast-utils.js';

/**
 * Per-key allowlist of entity kinds that make sense as values. Keeps
 * suggestions focused — typing `style:` only shows styles instead of every
 * declared id in the file.
 *
 * The string values match the output of `entityKind()`
 * (`StyleDeclaration` → `style`, `ItemDeclaration` → `item`, …).
 */
const REF_KEY_TO_KINDS: Record<string, ReadonlySet<string>> = {
    after: new Set(['item', 'milestone', 'anchor', 'parallel', 'group', 'swimlane', 'wave']),
    before: new Set(['item', 'milestone', 'anchor', 'parallel', 'group', 'swimlane', 'wave']),
    on: new Set(['item', 'swimlane', 'parallel', 'group', 'anchor', 'milestone', 'wave']),
    owner: new Set(['person', 'team']),
    style: new Set(['style']),
    size: new Set(['size']),
    status: new Set(['status']),
    labels: new Set(['label']),
    icon: new Set(['symbol']),
    'capacity-icon': new Set(['symbol']),
    wave: new Set(['wave']),
};

/** Style keys whose value is a colour (the validator's `isColorValue` keys). */
const COLOR_KEYS: ReadonlySet<string> = new Set(COLOR_VALUE_KEYS);

/** The per-theme keys of a `color` declaration; each takes a built-in colour or hex. */
const COLOR_THEME_KEY_SET: ReadonlySet<string> = new Set([
    ...COLOR_THEME_KEYS,
    ...Object.keys(COLOR_THEME_KEY_ALIASES),
]);

/** Keys on an `include` line; both take an include mode. */
const INCLUDE_MODE_KEYS: ReadonlySet<string> = new Set(['config', 'roadmap']);

/**
 * Custom completion provider. Defers to Langium's keyword + property-key
 * completion (free from the grammar) and adds:
 *
 *  - Id-reference completion when the cursor sits in a reference property's
 *    value position (`after:`, `before:`, `style:`, `size:`, `wave:`, `labels:[...]`,
 *    etc.). Each key only suggests entities whose kind makes sense for it
 *    (see `REF_KEY_TO_KINDS`).
 *  - Status-value completion: built-in values plus custom `status`
 *    declarations.
 *  - Icon / capacity-icon built-in vocabulary plus user-declared symbols.
 *  - Working-calendar values: the weekday names after `every:` and `hide` /
 *    `show` after the `non-working:` display key.
 *  - Style values: each enumerated style key's values, and the built-in
 *    colour names plus the file's `color` declarations after `bg:`, `fg:` and
 *    `text:` (hex stays free-form). A `color` line's `light:`, `dark:` and
 *    `grayscale:` take the built-in names only: a colour id is not a value.
 *  - `calendar:` modes on the roadmap line and `config:` / `roadmap:` modes
 *    on an `include` line.
 */
export class NowlineCompletionProvider extends DefaultCompletionProvider {
    constructor(services: NowlineLspServices) {
        super(services);
    }

    /**
     * A `break` line takes `after:`, `before:` and `duration:` and nothing else
     * (specs/break.md §3.2), but the keys are not grammar keywords, so Langium
     * offers none of them and, in a value position, offers line-start keywords
     * a value cannot take. On a break line this keeps the id and wave
     * completions of the value position, drops the keywords, and offers the
     * break keys not yet on the line. A blank line under a break offers
     * another `break`.
     */
    override async getCompletion(
        document: LangiumDocument,
        params: CompletionParams,
        cancelToken?: CancellationToken,
    ): Promise<CompletionList | undefined> {
        const list = await super.getCompletion(document, params, cancelToken);
        const text = document.textDocument.getText();
        const offset = document.textDocument.offsetAt(params.position);
        const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
        const before = text.slice(lineStart, offset);

        if (BREAK_LINE.test(before)) {
            const valued = inValuePosition(before);
            // Outside a value only the break keys are valid, so the ids Langium's
            // value detection offers after `after:2w ` go too.
            const items = valued
                ? (list?.items ?? []).filter((i) => i.kind !== CompletionItemKind.Keyword)
                : [];
            if (!valued) {
                const lineEnd = text.indexOf('\n', offset);
                const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
                const present = new Set(
                    [...line.matchAll(/(?<![\w-])(after|before|duration):/g)].map((m) => m[1]),
                );
                for (const key of BREAK_KEYS) {
                    if (present.has(key)) continue;
                    items.push({
                        label: key,
                        kind: CompletionItemKind.Property,
                        detail: BREAK_KEY_DETAIL[key],
                        insertText: `${key}:`,
                    });
                }
            }
            return { isIncomplete: list?.isIncomplete ?? false, items };
        }

        // Blank line under a break line: Langium offers nothing there, but
        // another `break` (never a `description`) is valid.
        if (/^[ \t]*$/.test(before) && followsBreakLine(text, lineStart, before.length)) {
            const items = (list?.items ?? []).filter((i) => i.label !== 'description');
            if (!items.some((i) => i.label === 'break')) {
                items.push({
                    label: 'break',
                    kind: CompletionItemKind.Keyword,
                    detail: 'pause the item between two points',
                    insertText: 'break',
                });
            }
            return { isIncomplete: list?.isIncomplete ?? false, items };
        }
        return list;
    }

    protected override completionFor(
        context: CompletionContext,
        next: NextFeature,
        acceptor: CompletionAcceptor,
    ): MaybePromise<void> {
        const valueHint = detectPropertyValueContext(context);
        if (valueHint) {
            this.acceptValueCompletions(context, valueHint, acceptor);
        }
        return super.completionFor(context, next, acceptor);
    }

    /**
     * Public so subclasses (and tests) can extend the value-completion table
     * without rewriting the dispatch logic.
     */
    protected acceptValueCompletions(
        context: CompletionContext,
        hint: PropertyValueContext,
        acceptor: CompletionAcceptor,
    ): void {
        const file = fileFromDocument(context.document);
        if (!file) return;

        const offer = (values: readonly string[], detail: string): void => {
            for (const value of values) {
                acceptor(context, {
                    label: value,
                    kind: CompletionItemKind.EnumMember,
                    detail,
                    insertText: value,
                });
            }
        };

        if (hint.key === 'status') offer(BUILTIN_STATUSES, 'built-in status');
        // `none` unsets the key, written bare: inside a list it is NL.E0415.
        if (UNSETTABLE_KEYS.includes(hint.key) && !hint.inList) {
            offer([UNSET_VALUE], `unset ${hint.key}:`);
        }
        if (hint.key === 'every') offer(WEEKDAY_NAMES, 'weekday');
        if (hint.key === 'non-working') offer(NON_WORKING_DISPLAYS, 'non-working display');
        if (hint.key === 'icon') offer(BUILTIN_ICON_NAMES, 'built-in icon');
        if (hint.key === 'capacity-icon') offer(BUILTIN_CAPACITY_ICONS, 'built-in capacity icon');
        if (hint.key === 'hide') {
            offer(hideParts(context), 'hidden from the entity');
            // `hide:none` shows everything; inside a list `none` is NL.E0415.
            if (!hint.inList) offer([UNSET_VALUE], 'hide nothing');
        }
        if (Object.hasOwn(STYLE_PROP_ENUMS, hint.key)) {
            offer(STYLE_PROP_ENUMS[hint.key], `${hint.key} value`);
        }
        if (COLOR_KEYS.has(hint.key) || COLOR_THEME_KEY_SET.has(hint.key)) {
            offer(COLOR_NAMES, 'built-in color');
        }
        if (COLOR_KEYS.has(hint.key)) {
            for (const color of colorDeclarations(file)) acceptor(context, buildEntityItem(color));
        }
        if (hint.key === 'calendar') offer(CALENDAR_MODES, 'calendar mode');
        if (INCLUDE_MODE_KEYS.has(hint.key)) offer(INCLUDE_MODES, 'include mode');

        if (REFERENCE_PROP_KEYS.has(hint.key)) {
            const allowed = REF_KEY_TO_KINDS[hint.key];
            const entities = collectNamedEntities(file);
            // Work inside a swimlane that names that lane waits on itself (a
            // circular dependency), so the lane around the cursor is not offered.
            const ownLane =
                hint.key === 'after' || hint.key === 'before' ? enclosingLane(context) : undefined;
            for (const ent of entities) {
                if (!ent.name) continue;
                if (allowed && !allowed.has(entityKind(ent))) continue;
                if ((ent as AstNode) === ownLane) continue;
                acceptor(context, buildEntityItem(ent));
            }
        }
    }
}

/**
 * The swimlane the cursor is in, from the syntax tree: the swimlane that
 * contains the last token before the cursor, itself included (`swimlane b
 * after:|`). A top-level line, even one continued on an indented line with
 * `\\`, is in none.
 */
// The parts `hide:` can name on the entity (or `default` line) the cursor's
// line declares, read from its leading keyword: an unfinished line does not
// parse into its entity yet. Every part elsewhere, such as in a style block.
function hideParts(context: CompletionContext): readonly string[] {
    const text = context.textDocument.getText();
    const lineStart = text.lastIndexOf('\n', context.offset - 1) + 1;
    const head = /^\s*(?:default\s+)?([a-z]+)\s/.exec(text.slice(lineStart, context.offset));
    return (head && HIDE_PARTS_BY_ENTITY[head[1]]) ?? HIDE_PARTS;
}

function enclosingLane(context: CompletionContext): AstNode | undefined {
    const root = context.document.parseResult?.value.$cstNode;
    if (!root) return undefined;
    const leaf = CstUtils.findLeafNodeBeforeOffset(root, context.offset);
    for (let n: AstNode | undefined = leaf?.astNode; n; n = n.$container) {
        if (isSwimlaneDeclaration(n)) return n;
    }
    return undefined;
}

/** What each key of a `break` line means, offered as completion detail. */
const BREAK_KEY_DETAIL: Record<(typeof BREAK_KEYS)[number], string> = {
    after: 'when the pause starts: an offset or a reference',
    before: 'when the pause ends: an offset or a reference',
    duration: 'how long the pause lasts',
};

/** The text of a line up to the cursor starts a `break` line and has left the keyword. */
const BREAK_LINE = /^[ \t]*break[ \t]/;

/** True when the cursor is inside a property value (right after `key:`, `[` or `,`). */
function inValuePosition(beforeCursor: string): boolean {
    const word = /[A-Za-z0-9_%.-]*$/.exec(beforeCursor)?.[0].length ?? 0;
    const head = beforeCursor.slice(0, beforeCursor.length - word).trimEnd();
    if (head.endsWith(':') || head.endsWith('[') || head.endsWith(',')) {
        // `after:2w ` ends a value; only a colon, bracket or comma with no space
        // before the word, or a list in progress, is still a value.
        return (
            beforeCursor.length - word === head.length || head.endsWith(',') || head.endsWith('[')
        );
    }
    return false;
}

/** True when the closest non-blank line above is a `break` line at the cursor's indent. */
function followsBreakLine(text: string, lineStart: number, indent: number): boolean {
    let end = lineStart - 1;
    while (end >= 0) {
        const start = text.lastIndexOf('\n', end - 1) + 1;
        const line = text.slice(start, end);
        if (line.trim() !== '') {
            const lead = /^[ \t]*/.exec(line)?.[0].length ?? 0;
            return lead === indent && /^[ \t]*break(?:[ \t]|$)/.test(line);
        }
        end = start - 1;
    }
    return false;
}

export interface PropertyValueContext {
    key: string;
    /** The cursor sits inside the value's `[...]` list. */
    inList: boolean;
}

/**
 * Best-effort detection of "we're typing inside a property value".
 *
 * The grammar tokenises `key:` as a single PROPERTY_KEY_WITH_COLON, so we
 * walk the text backwards from the cursor over identifier characters, list
 * separators, and `[` to find the closest `key:` token. If we hit `\n` or any
 * other terminator before finding one, the cursor isn't inside a property
 * value.
 *
 * Returns the property key (without the trailing colon) when a match is
 * found.
 */
function detectPropertyValueContext(context: CompletionContext): PropertyValueContext | undefined {
    const text = context.textDocument.getText();
    let i = context.tokenOffset - 1;
    let inList = false;
    while (i >= 0) {
        const ch = text[i];
        if (ch === ':') break;
        if (ch === '[') inList = true;
        if (ch === '\n' || ch === '\r') return undefined;
        if (!/[A-Za-z0-9_\-,. \t[\]"'%/]/.test(ch)) return undefined;
        i--;
    }
    if (i < 0) return undefined;
    let j = i - 1;
    while (j >= 0 && /[A-Za-z0-9_-]/.test(text[j])) j--;
    const key = text.slice(j + 1, i);
    if (!key) return undefined;
    return { key, inList };
}

function buildEntityItem(entity: NamedEntity): CompletionItem {
    const kind = entityKind(entity);
    return {
        label: entity.name!,
        kind: kindFor(kind),
        detail: entity.title ? `${kind} — ${entity.title}` : kind,
        insertText: entity.name!,
    };
}

function kindFor(kind: string): CompletionItemKind {
    switch (kind) {
        case 'item':
            return CompletionItemKind.Field;
        case 'swimlane':
            return CompletionItemKind.Class;
        case 'parallel':
        case 'group':
            return CompletionItemKind.Module;
        case 'anchor':
        case 'milestone':
            return CompletionItemKind.Event;
        case 'person':
            return CompletionItemKind.Constant;
        case 'team':
            return CompletionItemKind.Module;
        case 'label':
            return CompletionItemKind.EnumMember;
        case 'size':
            return CompletionItemKind.Value;
        case 'status':
            return CompletionItemKind.Enum;
        case 'style':
            return CompletionItemKind.Color;
        case 'symbol':
            return CompletionItemKind.Snippet;
        case 'color':
            return CompletionItemKind.Color;
        case 'footnote':
            return CompletionItemKind.Text;
        case 'wave':
            return CompletionItemKind.Struct;
        default:
            return CompletionItemKind.Reference;
    }
}

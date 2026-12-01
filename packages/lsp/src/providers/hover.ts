import {
    assignWaves,
    type BreakDeclaration,
    type EntityProperty,
    isBreakDeclaration,
    isColorDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isNonWorkingDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
    isWaveDeclaration,
    isWorkingDeclaration,
    type NowlineFile,
    ownWaves,
    singleLine,
    type WaveAssignment,
    type WaveDeclaration,
    waveIndexMap,
} from '@nowline/core';
import { classifyCalendarDeclaration } from '@nowline/core/internal';
import type { AstNode, CstNode, LangiumDocument, MaybePromise } from 'langium';
import type { HoverProvider } from 'langium/lsp';
import type { CancellationToken, Hover, HoverParams, Range } from '../lsp-protocol.js';
import { MarkupKind } from '../lsp-protocol.js';
import type { NowlineLspServices } from '../nowline-lsp-module.js';
import {
    buildEntityIndex,
    declarationAt,
    entityKind,
    fileFromDocument,
    isCalendarDeclaration,
    leafAt,
    type NamedEntity,
    propertyValueAt,
    propKey,
    REFERENCE_PROP_KEYS,
} from '../references/ast-utils.js';

/**
 * Hover provider. Surfaces the resolved entity (kind + id + title), plus the
 * subset of properties most authors care about while editing — status, owner,
 * link, date, duration / size — when the cursor sits on either:
 *
 *  - The `name=ID` token of an entity declaration.
 *  - The value of a reference property (`after:`, `before:`, `owner:`, etc.).
 *
 * Waves (specs/waves.md): a wave shows its position (`wave k of n`), title,
 * description and member count; an item in a roadmap with waves shows its
 * effective wave, or `background (no wave)`. Waves come from the file's own
 * declarations only — the LSP does not resolve includes.
 *
 * Calendar declarations (`non-working`, `working`, specs/working-calendar.md):
 * the declaration shows its id, title, and `date`, `every`, `start` and `end`,
 * plus a note when its title is never drawn on the chart (§7.4).
 */
export class NowlineHoverProvider implements HoverProvider {
    constructor(_services: NowlineLspServices) {
        /* AST helpers are pure. */
    }

    getHoverContent(
        document: LangiumDocument,
        params: HoverParams,
        _cancelToken?: CancellationToken,
    ): MaybePromise<Hover | undefined> {
        const file = fileFromDocument(document);
        if (!file) return undefined;
        const offset = document.textDocument.offsetAt(params.position);
        const leaf = leafAt(document, offset);
        if (!leaf) return undefined;

        const decl = declarationAt(leaf);
        if (decl) return this.hoverFor(file, decl, leaf.range);

        const propHit = propertyValueAt(leaf);
        if (propHit && REFERENCE_PROP_KEYS.has(propKey(propHit.prop))) {
            const target = buildEntityIndex(file).get(propHit.value);
            if (!target) return undefined;
            return this.hoverFor(file, target, leaf.range);
        }

        const brk = breakAt(leaf);
        if (brk) {
            return {
                range: leaf.range,
                contents: {
                    kind: MarkupKind.Markdown,
                    value: ['**break**', '', describeBreak(brk, buildEntityIndex(file))].join('\n'),
                },
            };
        }

        return undefined;
    }

    private hoverFor(file: NowlineFile, entity: NamedEntity, range: Range): Hover {
        const kind = entityKind(entity);
        const id = entity.name ?? '';
        const title = entity.title;

        const lines: string[] = [];
        const header = id ? `**${kind} \`${id}\`**` : `**${kind}**`;
        lines.push(header);
        if (title) lines.push(`_${title}_`);
        // Own paragraph so Markdown does not fold the wave lines into the title.
        const waveInfo = waveLines(file, entity);
        if (waveInfo.length) lines.push('', ...waveInfo);

        const props =
            (entity as { properties?: { key: string; value?: string; values?: string[] }[] })
                .properties ?? [];
        const surfaced = isCalendarDeclaration(entity)
            ? CALENDAR_SURFACED
            : isColorDeclaration(entity)
              ? COLOR_SURFACED
              : ITEM_SURFACED;
        const rendered: string[] = [];
        for (const key of surfaced) {
            const prop = props.find((p) => propKey(p as { key: string }) === key);
            if (!prop) continue;
            const value = prop.value ?? prop.values?.join(', ');
            if (value) rendered.push(`- \`${key}:\` ${value}`);
        }
        if (rendered.length) {
            lines.push('');
            lines.push(...rendered);
        }
        const note = undrawnTitleNote(entity);
        if (note) lines.push('', `_${note}_`);

        return {
            range,
            contents: {
                kind: MarkupKind.Markdown,
                value: lines.join('\n'),
            },
        };
    }
}

/** The `break` line the leaf sits on, wherever on the line (keyword, key or value). */
function breakAt(leaf: CstNode): BreakDeclaration | undefined {
    let node: AstNode | undefined = leaf.astNode;
    while (node && !isBreakDeclaration(node)) node = node.$container;
    return node;
}

const OFFSET = /^\d+(?:\.\d+)?(?:%|[a-zA-Z]+)$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function valuesOf(prop: EntityProperty | undefined): string[] {
    if (!prop) return [];
    if (prop.values.length) return [...prop.values];
    return prop.value === undefined ? [] : [prop.value];
}

/** One reference in a break's `after:` / `before:`, as the event it names. */
function describeRef(
    ref: string,
    side: 'after' | 'before',
    entities: ReadonlyMap<string, NamedEntity>,
): string {
    if (ISO_DATE.test(ref)) return `${ref} is reached`;
    const ent = entities.get(ref);
    const kind = ent ? entityKind(ent) : 'item';
    switch (kind) {
        case 'wave':
            return `wave ${ref} ${side === 'after' ? 'closes' : 'opens'}`;
        case 'anchor':
        case 'milestone':
            return `${kind} ${ref} is reached`;
        default:
            return `${kind} ${ref} ${side === 'after' ? 'finishes' : 'starts'}`;
    }
}

function describeRefs(
    refs: readonly string[],
    side: 'after' | 'before',
    entities: ReadonlyMap<string, NamedEntity>,
): string {
    const parts = refs.map((r) => describeRef(r, side, entities));
    if (parts.length === 1) return parts[0];
    return `${side === 'after' ? 'the last' : 'the first'} of: ${parts.join('; ')}`;
}

/**
 * A break's pair in plain words, from the syntax alone (specs/break.md §13,
 * decision 13): no schedule is needed, so it reads the same with a loop or an
 * unresolved id. Anything the pair lacks or has too many of is described as
 * written; the validator reports the shape.
 */
function describeBreak(brk: BreakDeclaration, entities: ReadonlyMap<string, NamedEntity>): string {
    const prop = (key: string) => brk.properties.find((p) => propKey(p) === key);
    const after = valuesOf(prop('after'));
    const before = valuesOf(prop('before'));
    const duration = valuesOf(prop('duration'))[0];
    const isOffset = (v: readonly string[]) => v.length === 1 && OFFSET.test(v[0]);
    const share = (v: string) => (v.endsWith('%') ? `${v} of the work` : `${v} of work`);
    const left = (v: string) => `${share(v)} left`;

    const parts: string[] = [];
    if (after.length) {
        parts.push(
            isOffset(after)
                ? `starts after ${share(after[0])}`
                : `starts when ${describeRefs(after, 'after', entities)}`,
        );
    } else if (before.length && isOffset(before) && duration) {
        parts.push(`starts with ${left(before[0])}`);
    }
    if (duration) parts.push(`lasts ${duration}`);
    if (before.length && !(isOffset(before) && !after.length)) {
        parts.push(
            isOffset(before)
                ? `ends with ${left(before[0])}`
                : `ends when ${describeRefs(before, 'before', entities)}`,
        );
    }
    return parts.length ? `Pause: ${parts.join(', ')}` : 'Pause';
}

const ITEM_SURFACED = ['status', 'owner', 'link', 'date', 'duration', 'size', 'effort', 'capacity'];

// A `non-working` / `working` declaration is described by its days, not by an
// item's status or duration (specs/working-calendar.md §4.1).
const CALENDAR_SURFACED = ['date', 'every', 'start', 'end'];

// A `color` declaration is described by its value per theme (specs/dsl.md
// § Config Section, Colors).
const COLOR_SURFACED = ['light', 'dark', 'grayscale', 'link'];

/**
 * Why a calendar declaration's title is never drawn, or undefined when it is
 * drawn, there is no title, or the shape is malformed (NW1, §4.1; core's
 * `classifyCalendarDeclaration` reads the shape). Dated,
 * titled declarations are labelled, `non-working` or `working`; a titled
 * bounded recurrence is not (specs/working-calendar.md §7.4 "Which rules are
 * labelled"). The open-ended week is the baseline and gets no note.
 */
function undrawnTitleNote(entity: NamedEntity): string | undefined {
    if (!isNonWorkingDeclaration(entity) && !isWorkingDeclaration(entity)) return undefined;
    if (!entity.title) return undefined;
    const { shape } = classifyCalendarDeclaration(entity);
    if (shape === 'half-bounded-recurrence' || shape === 'bounded-recurrence') {
        return 'Title not drawn on the chart: bounded recurrences are not labelled.';
    }
    return undefined;
}

/**
 * Wave lines for the hover: the wave summary on a wave declaration, the
 * effective wave on an item. Empty when the file declares no waves.
 */
function waveLines(file: NowlineFile, entity: NamedEntity): string[] {
    if (!isWaveDeclaration(entity) && !isItemDeclaration(entity)) return [];
    const waves = ownWaves(file);
    if (waves.length === 0) return [];
    const waveIds = waveIndexMap(file);
    const lanes = file.roadmapEntries.filter(isSwimlaneDeclaration);
    const assignment = assignWaves(lanes, waveIds);
    if (isWaveDeclaration(entity)) return waveSummary(entity, waves, waveIds, assignment);
    const ew = assignment.waveOf.get(entity);
    if (ew === undefined) return ['background (no wave)'];
    const wave = waves[ew - 1];
    const source = waveSource(entity, assignment);
    if (source === entity) return [`wave "${wave.name}"`];
    return [`wave "${wave.name}" (inherited from ${describeContainer(source)})`];
}

function waveSummary(
    wave: WaveDeclaration,
    waves: readonly WaveDeclaration[],
    waveIds: ReadonlyMap<string, number>,
    assignment: WaveAssignment,
): string[] {
    const k = wave.name ? waveIds.get(wave.name) : undefined;
    // A repeated wave id (NL.E0300) only counts its first declaration.
    if (k === undefined || waves[k - 1] !== wave) return [];
    const lines = [`wave ${k} of ${waves.length}`];
    if (wave.description?.text) lines.push('', wave.description.text);
    let members = 0;
    for (const [node, ew] of assignment.waveOf) {
        if (ew === k && isItemDeclaration(node)) members++;
    }
    lines.push('', `${members} ${members === 1 ? 'member' : 'members'}`);
    const labels = wave.properties.find((p) => propKey(p) === 'labels');
    const labelIds = labels?.values ?? (labels?.value ? [labels.value] : []);
    if (labelIds.length) lines.push('', `labels: ${labelIds.join(', ')}`);
    return lines;
}

// The node that sets an item's effective wave: the outermost of the item and
// its enclosing groups / parallels that has one. An enclosing container's wave
// wins over the item's own (specs/waves.md §4.4), and it reaches the item only
// through the containers in between.
function waveSource(item: AstNode, assignment: WaveAssignment): AstNode {
    let source = item;
    let node = item.$container;
    while ((isGroupBlock(node) || isParallelBlock(node)) && assignment.waveOf.has(node)) {
        source = node;
        node = node.$container;
    }
    return source;
}

function describeContainer(node: AstNode): string {
    const kind = entityKind(node);
    const named = node as { name?: string; title?: string };
    const label = named.name ?? (named.title === undefined ? undefined : singleLine(named.title));
    return label ? `${kind} "${label}"` : kind;
}

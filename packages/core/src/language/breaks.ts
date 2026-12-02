// Break rules (specs/break.md §5). Pure functions over the AST, in the style of
// `waves.ts`: the validator translates the findings into Langium diagnostics, and
// the include resolver (children are parsed with `validation:false`) calls the
// same helper.
//
// Rules implemented here:
//   - BK2 NL.E1200  exactly two of after:, before:, duration:
//   - BK3 NL.E1201  no other key
//   - BK4 NL.E1202  no pair of two offsets, no `before:<offset>` with `after:<ref>`
//   - BK5 NL.E1203  value limits; no offset inside a list; `duration:` is one value
//   - BK6 NL.E1204  wave order
//   - BK7 NL.E1205  floating milestone, an id that is no schedule target, `before:<enclosing>`
//                   (a swimlane id is a valid reference)
// BK1 is the grammar. BK8 lives in `dependency-graph.ts` (a break's references
// are edges of its item) and reports through the circular-dependency check. An
// unresolved reference is NL.E0302 (`unresolvedReferences`) and an inline date
// is checked by `checkInlineDatePins`; neither is repeated here.
//
// Cascade control (§5): a break that fails BK2 skips BK4 to BK6, because its
// pair is unknown. A break whose values do not read as offset or reference
// (an offset inside a list) skips BK4 and BK6 for the same reason, and so does
// a `duration:` that is not one valid literal (NL.E0400 or the list variant of
// NL.E1203): the break is errored and collapses, with no further diagnostic. BK7 runs on
// every reference that resolves; one that does not is NL.E0302's alone. The
// validator never runs the entity-property checks (NL.W0700 and friends) on a
// break's keys: BK3 owns them.

import { type AstNode, AstUtils } from 'langium';
import type {
    BreakDeclaration,
    EntityProperty,
    ItemDeclaration,
    NowlineFile,
} from '../generated/ast.js';
import {
    isBreakDeclaration,
    isGroupBlock,
    isItemDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
} from '../generated/ast.js';
import type { BreakContainerKind } from '../i18n/break-message-types.js';
import type { MessageArgs } from '../i18n/index.js';
import { hasValue, ISO_DATE_RE, parseIsoDate, propKey } from '../util/props.js';
import { trackNodes } from './ast-walk.js';
import {
    BREAK_DURATION_RE,
    BREAK_KEYS,
    BREAK_PERCENT_RE,
    type BreakKey,
    isBreakKey,
    isBreakOffset,
} from './break-values.js';
import { resolveLocalStart, type StartState } from './inline-date-pins.js';
import { isScheduleTarget } from './schedule-target.js';
import { displayName, entityTypeLabel } from './validator-utils.js';
import { assignWaves, fileRefLookup, ownWaves, waveIndexMap } from './waves.js';
import { isFloatingMilestone } from './waves-order.js';

// --- Findings ---

/** Codes the break rules emit. */
export type BreakFindingCode =
    | 'NL.E1200'
    | 'NL.E1201'
    | 'NL.E1202'
    | 'NL.E1203'
    | 'NL.E1204'
    | 'NL.E1205'
    | 'NL.W0711';

type FindingBase = {
    /** `NL.E1201` alone is a warning: the stray key is ignored and the break stands. */
    severity: 'error' | 'warning';
    /** Node whose range the diagnostic covers. */
    node: AstNode;
    /** Optional property of `node` to narrow the range (`'key'`, `'value'`, `'values'`). */
    property?: string;
    /** Element of a `values` list, with `property: 'values'`. */
    index?: number;
};

/** A localized finding: the caller formats it with `tr(locale, code, args)`. */
export type BreakFinding = {
    [K in BreakFindingCode]: FindingBase & { code: K; args: MessageArgs<K>[0] };
}[BreakFindingCode];

// --- Helpers ---

/** The item's breaks in document order. */
export function breaksOf(item: ItemDeclaration): readonly BreakDeclaration[] {
    return item.breaks ?? [];
}

// One element of an `after:`/`before:` value: its text and where it sits.
interface Element {
    value: string;
    /** Index in a bracket list; undefined for a single value. */
    index: number | undefined;
}

function elementsOf(prop: EntityProperty): Element[] {
    if (prop.value !== undefined) return [{ value: prop.value, index: undefined }];
    return prop.values.map((value, index) => ({ value, index }));
}

/**
 * The terms of an `after:`/`before:` list that survive: every term but an
 * inline date before the roadmap start, which is dropped (NL.E0413). With no
 * valid start nothing is dropped. One helper, so the shape check, the
 * reference check and layout agree on what the break reads.
 */
function survivingElements(prop: EntityProperty, start: StartState): Element[] {
    const all = elementsOf(prop);
    if (start.kind !== 'valid') return all;
    return all.filter(({ value }) => {
        const date = parseIsoDate(value);
        return !date || date >= start.date;
    });
}

/**
 * The `after:` or `before:` property a break reads, or undefined when it reads
 * nothing from that key: absent, an empty list (NL.E0408), or only inline dates
 * before the roadmap start (NL.E0413), which are dropped. `start` is the
 * roadmap start the file is judged against (an included file with no
 * `roadmap` line inherits its parent's); it defaults to the file's own.
 */
function readProp(
    brk: BreakDeclaration,
    key: 'after' | 'before',
    start: StartState = resolveLocalStart(AstUtils.findRootNode(brk) as NowlineFile),
): EntityProperty | undefined {
    const prop = brk.properties.find((p) => propKey(p) === key);
    if (!prop || !hasValue(prop)) return undefined;
    return survivingElements(prop, start).length > 0 ? prop : undefined;
}

function locate(index: number | undefined): Pick<FindingBase, 'property' | 'index'> {
    if (index === undefined) return { property: 'value' };
    return { property: 'values', index };
}

// What an `after:` or `before:` value is, for the pair rules: an offset into
// the item's work, a reference (an id, a date, or a list of those), or
// 'invalid' for a list that holds an offset (BK5's error, so the shape is unknown).
type Shape = 'offset' | 'ref' | 'invalid';

function shapeOf(prop: EntityProperty): Shape {
    if (prop.value !== undefined) return isBreakOffset(prop.value) ? 'offset' : 'ref';
    return prop.values.some(isBreakOffset) ? 'invalid' : 'ref';
}

/** The text a value is echoed as in a message: a scalar as written, a list bracketed. */
function valueText(prop: EntityProperty): string {
    if (prop.value !== undefined) return prop.value;
    return prop.values.length === 1 ? prop.values[0] : `[${prop.values.join(', ')}]`;
}

// --- BK2, BK3, BK5: the break on its own ---

function checkShape(
    brk: BreakDeclaration,
    start?: StartState,
): { findings: BreakFinding[]; pairKnown: boolean } {
    const findings: BreakFinding[] = [];
    const byKey = new Map<BreakKey, EntityProperty[]>();

    // BK3: a key a break may not take.
    for (const prop of brk.properties) {
        const key = propKey(prop);
        if (isBreakKey(key)) {
            byKey.set(key, [...(byKey.get(key) ?? []), prop]);
            continue;
        }
        findings.push({
            severity: 'warning',
            code: 'NL.E1201',
            args:
                key === 'size'
                    ? { reason: 'size' }
                    : key === 'wave'
                      ? { reason: 'wave' }
                      : { reason: 'other', key },
            node: prop,
            property: 'key',
        });
    }

    // BK2: a repeated key is reported on its own (the count would read it as
    // two keys); otherwise the break needs exactly two distinct keys.
    let repeated = false;
    for (const key of BREAK_KEYS) {
        for (const extra of (byKey.get(key) ?? []).slice(1)) {
            repeated = true;
            findings.push({
                severity: 'error',
                code: 'NL.E1200',
                args: { reason: 'repeated', key },
                node: extra,
                property: 'key',
            });
        }
    }
    // A key with nothing left to read (an empty list, or only dropped dates) is not written.
    const written = (k: BreakKey): boolean =>
        k === 'duration'
            ? (byKey.get(k) ?? []).some(hasValue)
            : (byKey.get(k) ?? []).length > 0 && readProp(brk, k, start) !== undefined;
    const present = BREAK_KEYS.filter(written);
    if (!repeated) {
        // A key a break may not take is ignored (NL.E1201, a warning), so the
        // count is of the pause keys left: `size:2w after:1w` has one.
        if (present.length < 2) {
            findings.push({
                severity: 'error',
                code: 'NL.E1200',
                args: {
                    reason: 'too-few',
                    count: present.length,
                    missing: BREAK_KEYS.filter((k) => !written(k)),
                },
                node: brk,
            });
        } else if (present.length > 2) {
            findings.push({
                severity: 'error',
                code: 'NL.E1200',
                args: { reason: 'too-many' },
                node: brk,
            });
        }
    }

    // BK5: value limits. Malformed literals keep the duration-pattern error
    // (NL.E0400), which is not repeated here. A `duration:` that is not one
    // valid literal (malformed, or a list) leaves the break without a pause
    // length, so it is errored on the status path and collapses (`badDuration`).
    let badDuration = false;
    for (const key of BREAK_KEYS) {
        for (const prop of byKey.get(key) ?? []) {
            // An empty list sets nothing (NL.E0408): there is no value to limit.
            if (!hasValue(prop)) continue;
            if (key === 'duration') {
                const v = prop.value;
                if (v === undefined) {
                    badDuration = true;
                    findings.push({
                        severity: 'error',
                        code: 'NL.E1203',
                        args: {
                            reason: 'duration-list',
                            key,
                            value: `[${prop.values.join(', ')}]`,
                        },
                        node: prop,
                        property: 'values',
                    });
                    continue;
                }
                if (!BREAK_DURATION_RE.test(v)) badDuration = true;
                if (v !== undefined && BREAK_DURATION_RE.test(v) && Number.parseFloat(v) === 0) {
                    findings.push({
                        severity: 'error',
                        code: 'NL.E1203',
                        args: { reason: 'zero', key, value: v },
                        node: prop,
                        property: 'value',
                    });
                }
                continue;
            }
            if (prop.value === undefined) {
                prop.values.forEach((v, index) => {
                    if (!isBreakOffset(v)) return;
                    findings.push({
                        severity: 'error',
                        code: 'NL.E1203',
                        args: { reason: 'list', key, value: v },
                        node: prop,
                        property: 'values',
                        index,
                    });
                });
                continue;
            }
            const v = prop.value;
            if (BREAK_DURATION_RE.test(v) && Number.parseFloat(v) === 0) {
                findings.push({
                    severity: 'error',
                    code: 'NL.E1203',
                    args: { reason: 'zero', key, value: v },
                    node: prop,
                    property: 'value',
                });
            } else if (BREAK_PERCENT_RE.test(v)) {
                const p = Number.parseFloat(v);
                if (p <= 0 || p > 100) {
                    findings.push({
                        severity: 'error',
                        code: 'NL.E1203',
                        args: { reason: 'percent', key, value: v },
                        node: prop,
                        property: 'value',
                    });
                }
            }
        }
    }

    // A list that holds an offset has no shape: BK5 reported it, and the pair
    // rules wait for it to be fixed.
    const shaped = ['after', 'before'].every((key) =>
        (byKey.get(key as BreakKey) ?? []).every((p) => shapeOf(p) !== 'invalid'),
    );
    return {
        findings,
        pairKnown: !repeated && present.length === 2 && shaped && !badDuration,
    };
}

// --- BK4: invalid pairs ---

function checkPair(brk: BreakDeclaration, start?: StartState): BreakFinding[] {
    const after = readProp(brk, 'after', start);
    const before = readProp(brk, 'before', start);
    if (!after || !before) return [];
    const a = shapeOf(after);
    const b = shapeOf(before);
    if (a === 'invalid' || b === 'invalid') return [];
    if (a === 'offset' && b === 'offset') {
        return [
            {
                severity: 'error',
                code: 'NL.E1202',
                args: { reason: 'two-splits', a: valueText(after), b: valueText(before) },
                node: brk,
            },
        ];
    }
    if (b === 'offset' && a === 'ref') {
        return [
            {
                severity: 'error',
                code: 'NL.E1202',
                args: { reason: 'two-stops', a: valueText(before), b: valueText(after) },
                node: brk,
            },
        ];
    }
    return [];
}

// --- BK6: wave order ---

export interface WaveContext {
    /** Wave id to its 1-based index. */
    ids: ReadonlyMap<string, number>;
    /** Wave names by 0-based position. */
    names: readonly string[];
    /** `ew(x)`, 1-based, for every node with an effective wave. */
    waveOf: Pick<ReadonlyMap<AstNode, number>, 'get' | 'has'>;
}

// The enclosing group or parallel an item takes its wave from, when it has one.
function inheritedContainer(
    item: ItemDeclaration,
    waveOf: WaveContext['waveOf'],
): BreakContainerKind | undefined {
    const parent = item.$container;
    if (!waveOf.has(parent)) return undefined;
    if (isGroupBlock(parent)) return 'group';
    if (isParallelBlock(parent)) return 'parallel';
    return undefined;
}

// BK6 for the whole item, so the wave current at each break is known: the
// item's wave, then the wave each earlier valid break named. A break that
// failed BK2 (`skip`) or errs here leaves the current wave alone: it resolves
// as collapsed (§5, cascade control, decision 25). `pieces[i]` is the wave of
// the item's i-th piece: the item's own wave, then the wave current after each
// break, one entry per break plus one.
function walkBreakWaves(
    item: ItemDeclaration,
    skip: ReadonlySet<BreakDeclaration>,
    waves: WaveContext,
): { findings: BreakFinding[]; pieces: Array<number | undefined> } {
    const ew = waves.waveOf.get(item);
    const breaks = breaksOf(item);
    // Background work: before:<wave> only times the resume.
    if (ew === undefined) {
        return { findings: [], pieces: new Array<undefined>(breaks.length + 1).fill(undefined) };
    }
    const name = displayName(item);
    const container = inheritedContainer(item, waves.waveOf);
    const findings: BreakFinding[] = [];
    const pieces: Array<number | undefined> = [ew];
    let current = ew;
    for (const brk of breaks) {
        if (skip.has(brk)) {
            pieces.push(current);
            continue;
        }
        let errored = false;
        const after = brk.properties.find((p) => propKey(p) === 'after');
        const before = brk.properties.find((p) => propKey(p) === 'before');
        if (after) {
            for (const { value, index } of elementsOf(after)) {
                if (!waves.ids.has(value)) continue;
                errored = true;
                findings.push({
                    severity: 'error',
                    code: 'NL.E1204',
                    args: { reason: 'after-wave', name, value, wave: waves.names[current - 1] },
                    node: after,
                    ...locate(index),
                });
            }
        }
        // The earliest declared wave in the list is the one named.
        let named: number | undefined;
        if (before) {
            for (const { value } of elementsOf(before)) {
                const k = waves.ids.get(value);
                if (k !== undefined && (named === undefined || k < named)) named = k;
            }
        }
        if (before && named !== undefined) {
            const value = waves.names[named - 1];
            const at = elementsOf(before).find((e) => e.value === value);
            const where = { node: before, ...locate(at?.index) };
            if (container !== undefined) {
                errored = true;
                findings.push({
                    severity: 'error',
                    code: 'NL.E1204',
                    args: {
                        reason: 'container-wave',
                        name,
                        value,
                        wave: waves.names[ew - 1],
                        container,
                    },
                    ...where,
                });
            } else if (named <= current) {
                errored = true;
                findings.push({
                    severity: 'error',
                    code: 'NL.E1204',
                    args: { reason: 'not-later', name, value, current: waves.names[current - 1] },
                    ...where,
                });
            } else if (!errored) {
                current = named;
            }
        }
        pieces.push(current);
    }
    return { findings, pieces };
}

function checkWaves(
    item: ItemDeclaration,
    skip: ReadonlySet<BreakDeclaration>,
    waves: WaveContext,
): BreakFinding[] {
    return walkBreakWaves(item, skip, waves).findings;
}

/**
 * The breaks of `item` that carry an error under BK2 to BK5 or BK7, which
 * layout resolves as collapsed (§5, cascade control). BK6 is not here: the
 * wave walk decides it, because it depends on the wave current at the break.
 * `lookup` resolves reference ids for BK7; without it BK7 is not checked.
 */
export function erroredBreaks(
    item: ItemDeclaration,
    lookup?: (id: string) => AstNode | undefined,
    start?: StartState,
): Set<BreakDeclaration> {
    const out = new Set<BreakDeclaration>();
    for (const brk of breaksOf(item)) {
        const shape = checkShape(brk, start);
        if (
            shape.findings.some((f) => f.severity === 'error') ||
            !shape.pairKnown ||
            checkPair(brk, start).length > 0 ||
            (lookup !== undefined &&
                checkReferences(item, brk, lookup, start).some((f) => f.severity === 'error'))
        ) {
            out.add(brk);
        }
    }
    return out;
}

/**
 * The wave of each of `item`'s pieces, statically (specs/break.md §4.4): the
 * item's effective wave, then the wave current after each break. One entry per
 * break plus one, in order. A break with an error, or one on an item whose
 * wave is inherited from a container, does not move the wave, and an unwaved
 * item is background (`undefined`) in every piece. Consistent with BK6.
 */
export function pieceWavesOf(
    item: ItemDeclaration,
    waves: WaveContext,
    lookup?: (id: string) => AstNode | undefined,
): Array<number | undefined> {
    if (breaksOf(item).length === 0) return [waves.waveOf.get(item)];
    return walkBreakWaves(item, erroredBreaks(item, lookup), waves).pieces;
}

/**
 * What layout needs to resolve one item's breaks (specs/break.md §4.1, §5):
 * the breaks the validator marks errored, which resolve as collapsed and move
 * no wave (BK2 to BK5, BK7 on a reference `lookup` resolves, and BK6), and the
 * wave of each piece (`pieceWavesOf`). For an item with no breaks the set is
 * empty. Pass a `WaveContext` with empty maps for a roadmap without waves.
 */
export function breakStatus(
    item: ItemDeclaration,
    waves: WaveContext,
    lookup?: (id: string) => AstNode | undefined,
): {
    errored: Set<BreakDeclaration>;
    pieces: Array<number | undefined>;
    /** Per break, the reference ids layout drops (NL.W0711: nothing schedules against them). */
    ignored: Map<BreakDeclaration, Set<string>>;
} {
    const errored = erroredBreaks(item, lookup);
    const ignored = new Map<BreakDeclaration, Set<string>>();
    if (lookup !== undefined) {
        for (const brk of breaksOf(item)) {
            for (const f of checkReferences(item, brk, lookup)) {
                if (f.code !== 'NL.W0711') continue;
                const ids = ignored.get(brk) ?? new Set<string>();
                ids.add(f.args.ref);
                ignored.set(brk, ids);
            }
        }
    }
    const walk = walkBreakWaves(item, errored, waves);
    // BK6 findings sit on a break's `after:` or `before:` property.
    for (const finding of walk.findings) {
        const owner = finding.node.$container;
        if (isBreakDeclaration(owner)) errored.add(owner);
    }
    return { errored, pieces: walk.pieces, ignored };
}

// --- BK7: references a break cannot take ---

function checkReferences(
    item: ItemDeclaration,
    brk: BreakDeclaration,
    lookup: (id: string) => AstNode | undefined,
    start?: StartState,
): BreakFinding[] {
    const findings: BreakFinding[] = [];
    const name = displayName(item);
    const ancestors = new Set<AstNode>();
    for (let n: AstNode | undefined = item.$container; n; n = n.$container) ancestors.add(n);
    for (const prop of brk.properties) {
        const key = propKey(prop);
        if (key !== 'after' && key !== 'before') continue;
        // A date dropped before the start is not a term the break reads.
        const elements = survivingElements(
            prop,
            start ?? resolveLocalStart(AstUtils.findRootNode(brk) as NowlineFile),
        );
        // A term nothing schedules against is dropped with a warning when the
        // list keeps another term, and is an error when it was the only one.
        const unschedulable = elements.filter(({ value }) => {
            if (!value || ISO_DATE_RE.test(value) || isBreakOffset(value)) return false;
            const t = lookup(value);
            return t !== undefined && !isFloatingMilestone(t) && !isScheduleTarget(t);
        }).length;
        const othersRemain = unschedulable < elements.length;
        for (const { value, index } of elements) {
            if (!value || ISO_DATE_RE.test(value) || isBreakOffset(value)) continue;
            const target = lookup(value);
            if (!target) continue; // does not resolve: NL.E0302's alone
            if (isFloatingMilestone(target)) {
                findings.push({
                    severity: 'error',
                    code: 'NL.E1205',
                    args: { reason: 'floating-milestone', key, ref: value, name },
                    node: prop,
                    ...locate(index),
                });
            } else if (!isScheduleTarget(target)) {
                // A person, team, label, size, status, footnote or the
                // roadmap: nothing schedules against it. Dropped (NL.W0711)
                // when the list keeps another term; with none left the break
                // would read nothing from this key (NL.E1205).
                if (othersRemain) {
                    findings.push({
                        severity: 'warning',
                        code: 'NL.W0711',
                        args: { key, ref: value, name, type: entityTypeLabel(target) },
                        node: prop,
                        ...locate(index),
                    });
                    continue;
                }
                findings.push({
                    severity: 'error',
                    code: 'NL.E1205',
                    args: {
                        reason: 'not-schedulable',
                        key,
                        ref: value,
                        name,
                        type: entityTypeLabel(target),
                    },
                    node: prop,
                    ...locate(index),
                });
            } else if (key === 'before' && ancestors.has(target)) {
                findings.push({
                    severity: 'error',
                    code: 'NL.E1205',
                    args: { reason: 'enclosing', ref: value, name },
                    node: prop,
                    ...locate(index),
                });
            }
        }
    }
    return findings;
}

// --- Entry point ---

/**
 * BK2 to BK7 for every break in the file's own swimlanes, in document order.
 * Reference and wave lookups resolve against this file alone, as
 * `after:`/`before:` do everywhere (NL.E0302 never crosses a file).
 */
export function evaluateBreaks(
    file: NowlineFile,
    start: StartState = resolveLocalStart(file),
): BreakFinding[] {
    const lanes = file.roadmapEntries.filter(isSwimlaneDeclaration);
    const items = [...trackNodes(lanes)].filter(
        (n): n is ItemDeclaration => isItemDeclaration(n) && breaksOf(n).length > 0,
    );
    if (items.length === 0) return [];

    const lookup = fileRefLookup(file);
    const ids = waveIndexMap(file);
    const waves: WaveContext = {
        ids,
        names: ownWaves(file).map((w) => w.name as string),
        waveOf: assignWaves(lanes, ids).waveOf,
    };

    const findings: BreakFinding[] = [];
    for (const item of items) {
        for (const brk of breaksOf(item)) {
            const shape = checkShape(brk, start);
            findings.push(...shape.findings);
            if (shape.pairKnown) findings.push(...checkPair(brk, start));
            findings.push(...checkReferences(item, brk, lookup, start));
        }
        // The walk skips the breaks layout treats as errored (`breakStatus`),
        // so the validator's wave never advances on a break layout ignores.
        findings.push(...checkWaves(item, erroredBreaks(item, lookup, start), waves));
    }
    // Document order, so the wave rules (run per item) do not trail the per-break ones.
    const offset = (f: BreakFinding): number => f.node.$cstNode?.offset ?? 0;
    return findings.sort((a, b) => offset(a) - offset(b));
}

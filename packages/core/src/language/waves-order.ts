// Wave order rules (specs/waves.md §6.3): the G set.
//
//   - WV10 NL.E1103: the wave order can be realized; no member is forced to
//     start after its own wave ends.
//   - WV11 NL.W1100: a `before:` that can never be met.
//   - WV12 NL.W1101: an `after:` or `before:` that layout ignores (a floating
//     milestone). It needs no waves: `evaluateFloatingReferences` runs in every
//     roadmap, the rest of the G set only where waves are declared.
//
// The rules run over a layout scope: an ordered list of lanes that layout
// places together. The validator passes a file's own lanes; the include
// resolver passes the merged main lanes and each isolated region (§6.1), so
// nothing here assumes the lanes share a file. Findings keep their AST node,
// which maps to a file and line through `AstUtils.getDocument` and `$cstNode`.

import type { AstNode } from 'langium';
import type {
    EntityProperty,
    GroupBlock,
    ItemDeclaration,
    MilestoneDeclaration,
    ParallelBlock,
    SwimlaneDeclaration,
    WaveDeclaration,
} from '../generated/ast.js';
import {
    isGroupBlock,
    isMilestoneDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
} from '../generated/ast.js';
import type {
    BlockRef,
    E1103Args,
    FlowRef,
    WaveContainerKind,
} from '../i18n/wave-message-types.js';
import { findWrittenProp, ISO_DATE_RE, propKey } from '../util/props.js';
import { singleLine } from '../util/single-line.js';
import { trackChildren, trackNodes } from './ast-walk.js';
import { pieceWavesOf } from './breaks.js';
import { buildDependencyGraph, scheduleGraph } from './dependency-graph.js';
import { displayName, lineOf } from './validator-utils.js';
import { assignWaves, type WaveFinding, type WaveRefLookup } from './waves.js';

/** A layout scope for `evaluateWaveOrder`. */
export interface WaveOrderScope {
    /**
     * Lanes in the order layout places them. They may come from several
     * files; an id reused across them resolves last-writer-wins, as in
     * layout's shared edge maps.
     */
    lanes: readonly SwimlaneDeclaration[];
    /**
     * Resolves an id that is not placed work (anchors, milestones) to its
     * declaration. Used to tell floating milestones, which layout ignores,
     * from anchors and dated milestones, which it resolves.
     */
    lookup: WaveRefLookup;
    /**
     * The milestones in the order layout resolves them (declaration order,
     * across merged files). Only `evaluateFloatingReferences` reads it, to
     * find a milestone's own `after:` that names a floating milestone declared
     * later. Omit it to check lanes' references only.
     */
    milestones?: readonly MilestoneDeclaration[];
}

/** Options for `evaluateWaveOrder`. */
export interface WaveOrderOptions {
    /**
     * Leave a floating-milestone reference that closes a cycle to the
     * circular-dependency check (default true). That check runs per file,
     * so the include resolver passes false for its merged scopes: a cycle
     * that crosses files would otherwise go unreported.
     */
    suppressCycleRefs?: boolean;
}

type Work = ItemDeclaration | GroupBlock | ParallelBlock;

// One item, group or parallel in placement order.
interface Slot {
    node: Work;
    lane: number;
    /** Enclosing group or parallel, or -1 at lane level. */
    parent: number;
    children: number[];
    /** Previous sibling in a lane or group flow; -1 for a first child or a track. */
    prev: number;
    /** Tick at which layout reads the node's `after:` (its start). */
    start: number;
    /** Tick at which layout registers the node's id (a container: after its content). */
    reg: number;
    ew?: number;
    /**
     * The wave the work ends in: the last piece's wave for an item with breaks
     * (specs/break.md §4.4), else `ew`. `ew` is where the work starts.
     */
    endEw?: number;
    lw?: number;
    /** `after:` edges layout resolves to placed work. */
    after: Array<{ from: number; prop: EntityProperty; ref: string }>;
    /** `after:<wave>` references: constant `j`. */
    afterWaves: Array<{ prop: EntityProperty; ref: string; j: number }>;
}

// A term of the lower-bound system (§6.3) that feeds S(i) or E(i).
type Term =
    | { kind: 'wave' | 'lead' }
    | { kind: 'after-wave'; prop: EntityProperty; ref: string }
    | { kind: 'parent'; from: number }
    | { kind: 'seq'; from: number }
    | { kind: 'after'; from: number; prop: EntityProperty; ref: string }
    | { kind: 'start' }
    | { kind: 'child'; from: number };

type ContainerRef = { kind: WaveContainerKind; name: string; line?: number };

// A violation's root cause, in the §6.3 preference order.
type Cause =
    | { variant: 'after-wave'; owner: number; prop: EntityProperty; ref: string }
    | { variant: 'after-item'; owner: number; from: number; prop: EntityProperty; ref: string }
    | { variant: 'sequence'; owner: number; pred: number; ref: string | BlockRef }
    | { variant: 'join'; owner: number; block: number; track: string };

const PREFERENCE: Cause['variant'][] = ['after-wave', 'after-item', 'sequence', 'join'];

// One NL.E1103 diagnostic and the violating items it explains.
interface OrderReport {
    node: AstNode;
    run: number[];
    build: (run: number[]) => E1103Args;
    /** A `sequence` run: its predecessor, and which items its flow holds. */
    seq?: { pred: number; ref: string | BlockRef; inFlow: (i: number) => boolean };
}

function nameOf(node: { name?: string; title?: string }): string | undefined {
    return node.name ?? (node.title === undefined ? undefined : singleLine(node.title));
}

function flowRef(node: SwimlaneDeclaration | GroupBlock | ParallelBlock): FlowRef {
    const name = nameOf(node);
    if (isSwimlaneDeclaration(node)) return { kind: 'swimlane', name: displayName(node) };
    const group = isGroupBlock(node);
    if (name) return { kind: group ? 'group' : 'parallel', name };
    return { kind: group ? 'group-block' : 'parallel-block', line: lineOf(node) };
}

// How a `sequence` message names its predecessor: by id or title, or by
// position when it is an unnamed group or parallel. An unnamed item has no
// name to give.
function predRef(node: Work): string | BlockRef | undefined {
    const name = nameOf(node);
    if (name !== undefined || node.$type === 'ItemDeclaration') return name;
    return { kind: isGroupBlock(node) ? 'group-block' : 'parallel-block', line: lineOf(node) };
}

// How a W1100/W1101 names the entity it is on: by id or title, or by
// position when it is an unnamed group or parallel.
function ownerOf(node: Work | SwimlaneDeclaration): {
    name: string;
    kind?: WaveContainerKind;
    line?: number;
} {
    if (
        node.$type === 'ItemDeclaration' ||
        isSwimlaneDeclaration(node) ||
        nameOf(node) !== undefined
    ) {
        return { name: displayName(node) };
    }
    return { name: '', kind: isGroupBlock(node) ? 'group' : 'parallel', line: lineOf(node) };
}

function containerRef(node: GroupBlock | ParallelBlock): ContainerRef {
    const kind = isGroupBlock(node) ? 'group' : 'parallel';
    const name = nameOf(node);
    return name ? { kind, name } : { kind, name: '', line: lineOf(node) };
}

function refValues(prop: EntityProperty): string[] {
    return (prop.value !== undefined ? [prop.value] : prop.values).filter((v) => !!v);
}

/** True for a milestone with no `date:`: layout places it after all work. */
export function isFloatingMilestone(node: AstNode | undefined): boolean {
    return isMilestoneDeclaration(node) && !findWrittenProp(node.properties, 'date');
}

/**
 * The G rules WV10 and WV11 over one layout scope. `waves` is the roadmap's
 * wave list in declaration order (`ownWaves`); with no waves there are no
 * findings.
 *
 * - WV10 (NL.E1103). Lower bounds `lbS`/`lbE` per §6.3, relaxed to a fixpoint
 *   with a worklist. An item in wave k whose `lbS` reaches k is a violation.
 *   Each root cause is reported once, as `after-wave`, `after-item`,
 *   `sequence`, `join` or `chain`; a violation whose every achieving edge
 *   comes from an already explained violation is folded into that run. A
 *   `sequence` run lists the items of one wave, so it is kept per
 *   predecessor and wave.
 * - WV11 (NL.W1100). A `before:` whose target is work, or a wave, that the
 *   barrier makes unmeetable.
 * WV12 (NL.W1101) is `evaluateFloatingReferences`, which does not need waves.
 *
 * A reference to work placed later (a later swimlane, a later track, later in
 * the same flow) resolves like one to work placed earlier, so it feeds WV10's
 * lower bounds and WV11. A reference to an enclosing group or parallel is a
 * loop (rule 25) and is skipped.
 *
 * A swimlane's own `after:` (it only delays the lane's children) and
 * `before:` (soft, an overrun tint) are not read here: a lane `after:` is
 * not taken as a lower bound, so it can only hide a finding, never add one.
 */
export function evaluateWaveOrder(
    scope: WaveOrderScope,
    waves: readonly WaveDeclaration[],
    options: WaveOrderOptions = {},
): WaveFinding[] {
    if (waves.length === 0) return [];
    const waveIds = new Map<string, number>();
    waves.forEach((w, i) => {
        if (w.name) waveIds.set(w.name, i + 1);
    });
    const waveName = (index: number): string => waves[index - 1]?.name ?? '';

    const { lanes, lookup } = scope;
    const { waveOf, leadOf } = assignWaves(lanes, waveIds);
    const waveContext = {
        ids: waveIds,
        names: waves.map((w) => w.name ?? ''),
        waveOf,
    };
    // The last piece's wave of an item with breaks, else its effective wave.
    const endWaveOf = (node: Work): number | undefined => {
        if (node.$type !== 'ItemDeclaration') return waveOf.get(node);
        const pieces = pieceWavesOf(node, waveContext, lookup);
        return pieces[pieces.length - 1];
    };

    // --- Placement walk: lanes in order, children depth first. ---
    const slots: Slot[] = [];
    const byId = new Map<string, number[]>(); // in registration order
    let tick = 0;
    const visit = (node: Work, lane: number, parent: number, prev: number): number => {
        const i = slots.length;
        const slot: Slot = {
            node,
            lane,
            parent,
            children: [],
            prev,
            start: tick++,
            reg: -1,
            ew: waveOf.get(node),
            endEw: endWaveOf(node),
            lw: leadOf.get(node),
            after: [],
            afterWaves: [],
        };
        slots.push(slot);
        if (isGroupBlock(node) || isParallelBlock(node)) {
            let last = -1;
            for (const child of trackChildren(node)) {
                last = visit(child, lane, i, isGroupBlock(node) ? last : -1);
                slot.children.push(last);
            }
            slot.reg = tick++;
        } else {
            slot.reg = slot.start;
        }
        if (node.name) {
            const list = byId.get(node.name) ?? [];
            list.push(i);
            byId.set(node.name, list);
        }
        return i;
    };
    // A named swimlane is a schedule target (specs/dsl.md): its start is its
    // first work's, its end follows its last, like a group with no wave. The
    // lane's flow is sequential, so the last top-level child's end bounds all
    // of the lane's work.
    interface LaneSlot {
        lane: number;
        children: number[];
        last: number;
    }
    const laneById = new Map<string, LaneSlot>();
    lanes.forEach((lane, l) => {
        let last = -1;
        const children: number[] = [];
        for (const child of trackChildren(lane)) {
            last = visit(child, l, -1, last);
            children.push(last);
        }
        if (lane.name && children.length > 0) {
            laneById.set(lane.name, { lane: l, children, last });
        }
    });

    // resolve(r, v): the last node with id r that layout registered before
    // it reads v's references, else a forward reference: the node's last
    // registration (layout honours references to work it places later). A
    // group or parallel that encloses v is not resolved: waiting for it is an
    // `after:` loop, which rule 25 reports.
    const encloses = (a: number, v: number): boolean => {
        for (let p = slots[v].parent; p >= 0; p = slots[p].parent) {
            if (p === a) return true;
        }
        return false;
    };
    const resolve = (r: string, v: number): number | undefined => {
        const list = byId.get(r);
        if (!list) return undefined;
        for (let k = list.length - 1; k >= 0; k--) {
            if (slots[list[k]].reg < slots[v].start) return list[k];
        }
        const last = list[list.length - 1];
        return encloses(last, v) ? undefined : last;
    };

    const findings: WaveFinding[] = [];
    const onCycle = (options.suppressCycleRefs ?? true) ? cycleTest(lanes, lookup) : () => false;

    // --- References: the after: edges layout resolves. ---
    for (let v = 0; v < slots.length; v++) {
        const slot = slots[v];
        for (const prop of slot.node.properties) {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before') continue;
            for (const ref of refValues(prop)) {
                if (ISO_DATE_RE.test(ref)) continue;
                let target = resolve(ref, v);
                // A lane id: the lane's last work stands for its end. Work
                // inside the lane that names its own lane is a loop (rule 25).
                const laneRef = target === undefined ? laneById.get(ref) : undefined;
                if (laneRef !== undefined) {
                    if (laneRef.lane === slot.lane) continue;
                    target = laneRef.last;
                }
                const j = target === undefined ? waveIds.get(ref) : undefined;
                if (key === 'after') {
                    // A forward target that closes a loop is rule 25's error,
                    // and layout ignores it: it feeds no bound here, so the
                    // loop gets no wave-order advice that cannot fix it.
                    const loops =
                        target !== undefined &&
                        slots[target].reg >= slot.start &&
                        onCycle(slot.node, key, ref);
                    if (target !== undefined && !loops)
                        slot.after.push({ from: target, prop, ref });
                    else if (j !== undefined) slot.afterWaves.push({ prop, ref, j });
                }
            }
        }
    }

    // --- WV11: before: that the barrier makes unmeetable. ---
    // maxW / minW: the largest / smallest effective wave over a subtree's items.
    const maxW: Array<number | undefined> = new Array(slots.length);
    const minW: Array<number | undefined> = new Array(slots.length);
    for (let i = slots.length - 1; i >= 0; i--) {
        const slot = slots[i];
        if (slot.node.$type === 'ItemDeclaration') {
            // `before:` caps the item's end (its last piece's wave) and a
            // `before:<item>` target is read at its start (its first piece's).
            maxW[i] = slot.endEw;
            minW[i] = slot.ew;
            continue;
        }
        for (const c of slot.children) {
            const hi = maxW[c];
            const lo = minW[c];
            if (hi !== undefined) maxW[i] = Math.max(maxW[i] ?? hi, hi);
            if (lo !== undefined) minW[i] = Math.min(minW[i] ?? lo, lo);
        }
    }
    for (let v = 0; v < slots.length; v++) {
        const own = maxW[v];
        if (own === undefined) continue; // background subtree
        const owner = ownerOf(slots[v].node);
        for (const prop of slots[v].node.properties) {
            if (propKey(prop) !== 'before') continue;
            for (const ref of refValues(prop)) {
                if (ISO_DATE_RE.test(ref)) continue;
                const laneRef = laneById.get(ref);
                const target = resolve(ref, v);
                if (
                    target !== undefined ||
                    (laneRef !== undefined && laneRef.lane !== slots[v].lane)
                ) {
                    // A lane's start wave is its earliest first-level work's.
                    let theirs: number | undefined;
                    if (target !== undefined) theirs = minW[target];
                    else {
                        for (const c of (laneRef as LaneSlot).children) {
                            const lo = minW[c];
                            if (lo !== undefined) theirs = Math.min(theirs ?? lo, lo);
                        }
                    }
                    if (theirs === undefined || own <= theirs) continue;
                    findings.push({
                        severity: 'warning',
                        code: 'NL.W1100',
                        args: {
                            reason: 'item',
                            ref,
                            ...owner,
                            wave: waveName(own),
                            refWave: waveName(theirs),
                        },
                        node: prop,
                    });
                    continue;
                }
                const j = waveIds.get(ref);
                if (j === undefined || own < j) continue;
                findings.push({
                    severity: 'warning',
                    code: 'NL.W1100',
                    args: { reason: 'wave', ref, ...owner, wave: waveName(own) },
                    node: prop,
                });
            }
        }
    }

    // --- WV10: lower bounds, relaxed to a fixpoint. ---
    const isContainer = (i: number): boolean => slots[i].node.$type !== 'ItemDeclaration';
    const hasParentEdge = (i: number): boolean => {
        const { parent } = slots[i];
        if (parent < 0) return false;
        return isParallelBlock(slots[parent].node) || slots[parent].children[0] === i;
    };
    const valS = new Array<number>(slots.length).fill(0);
    const valE = new Array<number>(slots.length).fill(0);

    // Every term that feeds S(i), with its current value.
    const termsS = (i: number): Array<{ term: Term; value: number }> => {
        const slot = slots[i];
        const out: Array<{ term: Term; value: number }> = [];
        if (slot.lw !== undefined) {
            out.push({
                term: { kind: slot.ew !== undefined ? 'wave' : 'lead' },
                value: slot.lw - 1,
            });
        }
        for (const a of slot.afterWaves) {
            out.push({ term: { kind: 'after-wave', prop: a.prop, ref: a.ref }, value: a.j });
        }
        if (hasParentEdge(i)) {
            out.push({ term: { kind: 'parent', from: slot.parent }, value: valS[slot.parent] });
        }
        if (slot.prev >= 0) {
            out.push({ term: { kind: 'seq', from: slot.prev }, value: valE[slot.prev] });
        }
        for (const a of slot.after) {
            out.push({
                term: { kind: 'after', from: a.from, prop: a.prop, ref: a.ref },
                value: valE[a.from],
            });
        }
        return out;
    };
    const computeE = (i: number): number => {
        // An item with breaks ends in its last piece's wave, which holds the end
        // at that wave's start.
        let v = isContainer(i) ? valS[i] : Math.max(valS[i], (slots[i].endEw ?? 0) - 1);
        for (const c of slots[i].children) v = Math.max(v, valE[c]);
        return v;
    };

    // Dependents of S(i) and E(i), as worklist keys (2i for S, 2i + 1 for E).
    const depsS: number[][] = slots.map((_, i) => [2 * i + 1]);
    const depsE: number[][] = slots.map(() => []);
    for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        if (hasParentEdge(i)) depsS[slot.parent].push(2 * i);
        if (slot.prev >= 0) depsE[slot.prev].push(2 * i);
        for (const a of slot.after) depsE[a.from].push(2 * i);
        if (slot.parent >= 0) depsE[i].push(2 * slot.parent + 1);
    }
    const queue: number[] = [];
    const queued = new Array<boolean>(2 * slots.length).fill(true);
    for (let i = 0; i < slots.length; i++) queue.push(2 * i, 2 * i + 1);
    // Values lie in [0, n] and only grow, so this stops even on cyclic input.
    for (let head = 0; head < queue.length; head++) {
        const k = queue[head];
        queued[k] = false;
        const i = k >> 1;
        const isE = (k & 1) === 1;
        const next = isE ? computeE(i) : Math.max(0, ...termsS(i).map((t) => t.value));
        if (next <= (isE ? valE[i] : valS[i])) continue;
        if (isE) valE[i] = next;
        else valS[i] = next;
        for (const d of isE ? depsE[i] : depsS[i]) {
            if (!queued[d]) {
                queued[d] = true;
                queue.push(d);
            }
        }
    }

    // --- WV10 reporting. ---
    const achieversS = (i: number, b: number): Term[] =>
        termsS(i)
            .filter((t) => t.value === b)
            .map((t) => t.term);
    // E(C) is explained by the children that reach b; S(C) only when none
    // does (an empty container), since the children already carry it.
    const achieversE = (i: number, b: number): Term[] => {
        if (!isContainer(i)) return [{ kind: 'start' }];
        const kids: Term[] = slots[i].children
            .filter((c) => valE[c] === b)
            .map((c) => ({ kind: 'child', from: c }));
        if (kids.length > 0) return isGroupBlock(slots[i].node) ? kids.reverse() : kids;
        return valS[i] === b ? [{ kind: 'start' }] : [];
    };

    // The member whose own wave sets E(s) = b, reached through containment
    // only (E(C) from a child, E(v) from S(v)), and the child of s it lies in.
    const ownWaveOrigin = (s: number, b: number): { origin: number; via: number } | undefined => {
        const stack: Array<{ i: number; via: number }> = [{ i: s, via: s }];
        while (stack.length > 0) {
            const { i, via } = stack.pop() as { i: number; via: number };
            const terms = achieversE(i, b);
            for (let t = terms.length - 1; t >= 0; t--) {
                const term = terms[t];
                if (term.kind === 'start') {
                    const ew = slots[i].endEw;
                    if (ew !== undefined && ew - 1 === b) return { origin: i, via };
                } else if (term.kind === 'child') {
                    stack.push({ i: term.from, via: i === s ? term.from : via });
                }
            }
        }
        return undefined;
    };

    // True when E(i) = b is i's own wave constant, ew(i) - 1: the condition
    // for `after-item` and `sequence`. A container without a wave of its
    // own may span waves, so there is no wave to name for it.
    const ownConstant = (i: number, b: number): boolean => {
        const ew = slots[i].endEw;
        return ew !== undefined && ew - 1 === b;
    };

    // The nearest work before x in its flow with a wave later than k:
    // earlier siblings first, then those of each enclosing container.
    const laterBefore = (x: number, k: number): number | undefined => {
        let u = x;
        while (slots[u].prev >= 0 || hasParentEdge(u)) {
            const prev = slots[u].prev;
            if (prev < 0) {
                u = slots[u].parent;
                continue;
            }
            const ew = slots[prev].endEw;
            if (ew !== undefined && ew > k) return prev;
            u = prev;
        }
        return undefined;
    };

    const runOf = new Map<number, OrderReport>();
    const reports: OrderReport[] = [];
    const reportByKey = new Map<string, OrderReport>();
    const propKeyOf = (owner: number, prop: EntityProperty, ref: string): string =>
        `${owner}:${slots[owner].node.properties.indexOf(prop)}:${ref}`;

    const causeOf = (x: number, b: number): Cause | undefined => {
        const causes: Cause[] = [];
        let u = x;
        for (;;) {
            const terms = achieversS(u, b);
            for (const term of terms) {
                if (term.kind === 'after-wave') {
                    causes.push({
                        variant: 'after-wave',
                        owner: u,
                        prop: term.prop,
                        ref: term.ref,
                    });
                } else if (term.kind === 'after') {
                    if (ownConstant(term.from, b)) {
                        causes.push({
                            variant: 'after-item',
                            owner: u,
                            from: term.from,
                            prop: term.prop,
                            ref: term.ref,
                        });
                    }
                } else if (term.kind === 'seq') {
                    const p = term.from;
                    const pNode = slots[p].node;
                    if (isParallelBlock(pNode) && slots[p].ew === undefined) {
                        const found = ownWaveOrigin(p, b);
                        const track =
                            found &&
                            (nameOf(slots[found.via].node) ?? nameOf(slots[found.origin].node));
                        if (track) causes.push({ variant: 'join', owner: u, block: p, track });
                    } else if (ownConstant(p, b)) {
                        const ref = predRef(pNode);
                        if (ref) causes.push({ variant: 'sequence', owner: u, pred: p, ref });
                    }
                }
            }
            const up = terms.find(
                (t): t is Extract<Term, { kind: 'parent' }> => t.kind === 'parent',
            );
            if (!up) break;
            u = up.from;
        }
        for (const variant of PREFERENCE) {
            const found = causes.find((c) => c.variant === variant);
            if (found) return found;
        }
        return undefined;
    };

    // Backward search over the achieving terms from S(x), stopping at
    // explained violations. Either a path from a constant (the chain), or
    // the first explained violation when every path goes through one.
    const searchBack = (
        x: number,
        b: number,
    ): { path: number[]; origin: string } | { hit: number | undefined } => {
        const nodes: Array<{ key: number; from: number }> = [{ key: 2 * x, from: -1 }];
        const seen = new Set<number>([2 * x]);
        let hit: number | undefined;
        const push = (key: number, from: number): void => {
            if (seen.has(key)) return;
            seen.add(key);
            nodes.push({ key, from });
        };
        for (let q = 0; q < nodes.length; q++) {
            const i = nodes[q].key >> 1;
            if (i !== x && runOf.has(i)) {
                hit ??= i;
                continue;
            }
            if ((nodes[q].key & 1) === 1) {
                for (const term of achieversE(i, b)) {
                    if (term.kind === 'start') push(2 * i, q);
                    else if (term.kind === 'child') push(2 * term.from + 1, q);
                }
                continue;
            }
            const terms = achieversS(i, b);
            const constant =
                terms.find((t) => t.kind === 'wave' || t.kind === 'lead') ??
                terms.find((t) => t.kind === 'after-wave');
            if (constant) {
                const path: number[] = [];
                for (let n = q; n >= 0; n = nodes[n].from) {
                    const s = nodes[n].key >> 1;
                    if (path[path.length - 1] !== s) path.push(s);
                }
                const label = displayName(slots[i].node);
                return {
                    path,
                    origin:
                        constant.kind === 'after-wave'
                            ? `${label} (after:${constant.ref})`
                            : `${label} (wave "${waveName(b + 1)}")`,
                };
            }
            for (const term of terms) {
                if (term.kind === 'parent') push(2 * term.from, q);
                else if (term.kind === 'seq' || term.kind === 'after') push(2 * term.from + 1, q);
            }
        }
        return { hit };
    };

    // The NL.E1103 report for a violation x in wave k whose root cause is
    // `cause`.
    const makeReport = (cause: Cause, x: number, k: number, b: number): OrderReport => {
        const name = displayName(slots[x].node);
        const wave = waveName(k);
        const refWave = waveName(b + 1);
        const owner = slots[cause.owner].node;
        const container =
            cause.owner === x ? undefined : containerRef(owner as GroupBlock | ParallelBlock);
        switch (cause.variant) {
            case 'after-wave': {
                // The container form names the container's wave, so a
                // container without one gets the item form, still on its
                // after:.
                const named = slots[cause.owner].ew === undefined ? undefined : container;
                return {
                    node: cause.prop,
                    run: [x],
                    build: () => ({
                        reason: 'after-wave',
                        name,
                        wave,
                        refId: cause.ref,
                        ...(named ? { container: named } : {}),
                    }),
                };
            }
            case 'after-item':
                return {
                    node: cause.prop,
                    run: [x],
                    build: () => ({
                        reason: 'after-item',
                        name,
                        wave,
                        refId: cause.ref,
                        ref: cause.ref,
                        refWave,
                        // A lane is in no wave: name the last work its end follows.
                        ...(laneById.get(cause.ref)?.last === cause.from
                            ? { refLastWork: displayName(slots[cause.from].node) }
                            : {}),
                        ...(container ? { container } : {}),
                    }),
                };
            case 'join': {
                const block = slots[cause.block];
                return {
                    node: slots[x].node,
                    run: [x],
                    build: () => ({
                        reason: 'join',
                        name,
                        wave,
                        block: flowRef(block.node as ParallelBlock),
                        flow: flowRef(flowOf(slots, lanes, cause.block)),
                        track: cause.track,
                        trackWave: refWave,
                    }),
                };
            }
            case 'sequence': {
                const p = cause.pred;
                const flowNode = slots[p].parent;
                // List the run's items that sit in p's flow; the advice moves
                // p below the last of them.
                const inFlow = (i: number): boolean => {
                    if (flowNode < 0) return slots[i].lane === slots[p].lane;
                    for (let a = slots[i].parent; a >= 0; a = slots[a].parent) {
                        if (a === flowNode) return true;
                    }
                    return false;
                };
                return {
                    node: slots[x].node,
                    run: [x],
                    build: (run) => {
                        const listed = run.filter(inFlow);
                        return {
                            reason: 'sequence',
                            items: listed.map((i) => displayName(slots[i].node)),
                            itemWave: wave,
                            ref: cause.ref,
                            refWave: waveName(slots[p].endEw ?? b + 1),
                            flow: flowRef(flowOf(slots, lanes, p)),
                            last: displayName(slots[listed[listed.length - 1]].node),
                        };
                    },
                    seq: { pred: p, ref: cause.ref, inFlow },
                };
            }
        }
    };

    const addReport = (key: string | undefined, report: OrderReport): OrderReport => {
        reports.push(report);
        if (key !== undefined) reportByKey.set(key, report);
        return report;
    };

    // Add violation x (wave k, bound b) to the report for `cause`, or start
    // it. A `sequence` report is kept per predecessor and wave: its message
    // names one wave for every item it lists. A `join` report is kept per
    // block and wave: its message names the first affected item of a wave.
    const joinCause = (cause: Cause, x: number, k: number, b: number): OrderReport => {
        const key =
            cause.variant === 'sequence'
                ? `sequence:${cause.pred}:${k}`
                : cause.variant === 'join'
                  ? `join:${cause.block}:${k}`
                  : `${cause.variant}:${propKeyOf(cause.owner, cause.prop, cause.ref)}`;
        const report = reportByKey.get(key);
        if (!report) return addReport(key, makeReport(cause, x, k, b));
        report.run.push(x);
        return report;
    };

    for (let x = 0; x < slots.length; x++) {
        const slot = slots[x];
        const k = slot.ew;
        if (slot.node.$type !== 'ItemDeclaration' || k === undefined || valS[x] < k) continue;
        const b = valS[x];
        const cause = causeOf(x, b);

        let report: OrderReport | undefined;
        if (cause) {
            report = joinCause(cause, x, k, b);
        } else {
            const back = searchBack(x, b);
            if ('path' in back) {
                const labels = back.path
                    .slice(1)
                    .filter((i) => !isContainer(i) || nameOf(slots[i].node) !== undefined)
                    .map((i) => displayName(slots[i].node));
                const chain = [back.origin, ...labels.filter((l, n) => labels[n - 1] !== l)];
                const name = displayName(slot.node);
                const wave = waveName(k);
                report = addReport(undefined, {
                    node: slot.node,
                    run: [x],
                    build: () => ({ reason: 'chain', name, wave, chain }),
                });
            } else {
                // Cascade: fold into the run of the violation it comes from.
                // An item a sequence run would list is listed after the
                // nearest earlier work in its flow with a later wave (at
                // worst the run's own predecessor), in that predecessor's run
                // for its own wave: the message names one wave, and moving
                // the predecessor below the run then clears what it lists.
                const hit = back.hit === undefined ? undefined : runOf.get(back.hit);
                const seq = hit?.seq;
                if (seq?.inFlow(x)) {
                    const q = laterBefore(x, k);
                    const ref = q === undefined ? undefined : predRef(slots[q].node);
                    const own: Cause =
                        q !== undefined && ref !== undefined
                            ? { variant: 'sequence', owner: x, pred: q, ref }
                            : { variant: 'sequence', owner: x, pred: seq.pred, ref: seq.ref };
                    report = joinCause(own, x, k, b);
                } else {
                    report = hit;
                    report?.run.push(x);
                }
            }
        }
        if (report) runOf.set(x, report);
    }

    for (const report of reports) {
        findings.push({
            severity: 'error',
            code: 'NL.E1103',
            args: report.build(report.run),
            node: report.node,
        });
    }
    return findings;
}

// The flow that holds slot i: its enclosing group or parallel, or its lane.
function flowOf(
    slots: readonly Slot[],
    lanes: readonly SwimlaneDeclaration[],
    i: number,
): SwimlaneDeclaration | GroupBlock | ParallelBlock {
    const parent = slots[i].parent;
    return parent < 0 ? lanes[slots[i].lane] : (slots[parent].node as GroupBlock | ParallelBlock);
}

/**
 * WV12 (NL.W1101). An `after:` or `before:` on an item, group, parallel or
 * swimlane that names a floating milestone. Layout places a milestone with no
 * `date:` after all work, so it reads no reference to one and the term has no
 * effect (specs/dsl.md S2); the exporters drop it too. It needs no waves.
 *
 * A milestone's own `after:` is checked only against a floating milestone
 * declared after it: layout resolves milestones in declaration order, so one
 * naming a floating milestone declared before it is honoured, and one naming a
 * later one reads nothing (`scope.milestones` holds the order). A reference
 * that closes a cycle is left to the circular-dependency check, unless
 * `options.suppressCycleRefs` is false.
 */
export function evaluateFloatingReferences(
    scope: WaveOrderScope,
    options: WaveOrderOptions = {},
): WaveFinding[] {
    const { lanes, lookup, milestones = [] } = scope;
    // An id that names placed work (or an enclosing container) is not the
    // milestone, whatever else shares it: the work is what layout resolves.
    const workIds = new Set<string>();
    const owners: Array<Work | SwimlaneDeclaration> = [...lanes, ...trackNodes(lanes)];
    for (const node of owners) {
        if (node.name) workIds.add(node.name);
    }
    const onCycle =
        (options.suppressCycleRefs ?? true) ? cycleTest(lanes, lookup, milestones) : () => false;
    const findings: WaveFinding[] = [];
    for (const node of owners) {
        for (const prop of node.properties) {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before') continue;
            for (const ref of refValues(prop)) {
                if (ISO_DATE_RE.test(ref) || workIds.has(ref)) continue;
                // Anchors and dated milestones resolve; an id that names
                // nothing is the "does not resolve" error's.
                if (!isFloatingMilestone(lookup(ref))) continue;
                if (onCycle(node, key, ref)) continue;
                findings.push({
                    severity: 'warning',
                    code: 'NL.W1101',
                    args: { reason: 'floating-milestone', key, ref, ...ownerOf(node) },
                    node: prop,
                });
            }
        }
    }

    // A milestone's own `after:` naming a floating milestone declared after it.
    const position = new Map<AstNode, number>(milestones.map((m, i) => [m, i]));
    milestones.forEach((milestone, i) => {
        // A dated milestone keeps its date, so its `after:` is never read.
        if (!isFloatingMilestone(milestone)) return;
        for (const prop of milestone.properties) {
            if (propKey(prop) !== 'after') continue;
            for (const ref of refValues(prop)) {
                if (ISO_DATE_RE.test(ref) || workIds.has(ref)) continue;
                const target = lookup(ref);
                if (!isFloatingMilestone(target)) continue;
                // Only a later declaration: an earlier one is honoured, and the
                // milestone itself is a loop for the cycle check.
                if ((position.get(target as AstNode) ?? -1) <= i) continue;
                if (onCycle(milestone, 'after', ref)) continue;
                findings.push({
                    severity: 'warning',
                    code: 'NL.W1101',
                    args: {
                        reason: 'milestone-declared-later',
                        key: 'after',
                        ref,
                        name: displayName(milestone),
                    },
                    node: prop,
                });
            }
        }
    });
    return findings;
}

// True when the reference `key:ref` on `entity` closes a cycle rule 25
// reports (../dependency-graph.ts): after:r on v is the edge start(v) ->
// end(r), plus the order layout schedules a lane's work in. A `before:` never
// closes one: a loop that needs it is an overrun, not an error. Lanes and the
// milestones the scope references take part, as they do there.
function cycleTest(
    lanes: readonly SwimlaneDeclaration[],
    lookup: WaveRefLookup,
    scopeMilestones: readonly MilestoneDeclaration[] = [],
): (entity: AstNode, key: 'after' | 'before', ref: string) => boolean {
    // The scope's own milestones are owners too, so their `after:` edges are
    // in the graph whether or not a lane names them.
    const milestones = new Set<MilestoneDeclaration>(scopeMilestones);
    const seen = new Set<string>();
    const pending: string[] = [];
    const collect = (node: AstNode): void => {
        for (const prop of (node as { properties?: EntityProperty[] }).properties ?? []) {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before') continue;
            for (const ref of refValues(prop)) {
                if (!ISO_DATE_RE.test(ref)) pending.push(ref);
            }
        }
    };
    for (const lane of lanes) collect(lane);
    for (const node of trackNodes(lanes)) collect(node);
    for (const milestone of scopeMilestones) collect(milestone);
    while (pending.length > 0) {
        const ref = pending.pop() as string;
        if (seen.has(ref)) continue;
        seen.add(ref);
        const decl = lookup(ref);
        if (isMilestoneDeclaration(decl) && !milestones.has(decl)) {
            milestones.add(decl);
            collect(decl);
        }
    }
    const graph = scheduleGraph(buildDependencyGraph([...lanes, ...milestones]));
    return (entity, key, ref) => {
        if (key !== 'after') return false;
        const own = graph.startOf(entity);
        const other = graph.endOfId(ref);
        if (own === undefined || other === undefined) return false;
        return graph.reaches(other, own);
    };
}

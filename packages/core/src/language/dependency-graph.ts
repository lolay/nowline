// The schedule dependency graph that rule 25 (circular dependencies) walks,
// and that the wave rules use to leave a cycle-closing reference to rule 25.
//
// An edge `from -> to` means "from cannot happen until to has happened". Work
// on a track (item, group, parallel) has a start and an end; an item's start
// and end are one node, a group or parallel has a start node and an end node.
// A swimlane has a start and an end node, like a group. Every other entity
// (milestone, anchor, team, ...) is one node.
//
// Explicit edges:
//   - `after:r` on v: start(v) -> end(r).
//   - `before:r` on v: start(r) -> end(v).
//   - `after:r` on a break of item v: start(v) -> end(r); `before:r` on a break:
//     start(v) -> start(r). Both count as `after:` edges (a break's `before:` is hard).
// Implicit edges, the order layout schedules in:
//   - sequence: in a swimlane or a group, each child starts after the previous
//     sibling ends. A parallel's children are concurrent tracks: no sequence.
//   - inside: a child starts no earlier than its group, parallel or swimlane
//     starts, so it inherits the container's `after:` and sequence
//     predecessor.
//   - ends: a group or swimlane ends with its last child; a parallel ends with
//     every track.
//   - span: a container ends no earlier than it starts.
//
// An id names its first declaration; a reference to a group, parallel or
// swimlane waits for its end, and a `before:` holds back its start. Inline
// date literals are not nodes.

import type { AstNode } from 'langium';
import type {
    EntityProperty,
    GroupBlock,
    ParallelBlock,
    SwimlaneDeclaration,
} from '../generated/ast.js';
import { isGroupBlock, isItemDeclaration, isSwimlaneDeclaration } from '../generated/ast.js';
import { ISO_DATE_RE, propKey } from '../util/props.js';
import { type TrackNode, trackChildren } from './ast-walk.js';
import { isBreakOffset } from './break-values.js';

/** Why an implicit edge exists. Explicit `after:`/`before:` edges carry none. */
export type ImplicitEdge =
    | {
          kind: 'sequence';
          later: TrackNode;
          earlier: TrackNode;
          flow: SwimlaneDeclaration | GroupBlock;
      }
    | {
          kind: 'inside';
          child: TrackNode;
          container: GroupBlock | ParallelBlock | SwimlaneDeclaration;
      }
    | {
          kind: 'ends';
          child: TrackNode;
          container: GroupBlock | ParallelBlock | SwimlaneDeclaration;
      }
    | { kind: 'span'; container: GroupBlock | ParallelBlock | SwimlaneDeclaration };

/** One graph node: a declared entity, or an id that names nothing. */
export type GraphNode = { entity: AstNode } | { id: string };

export interface DependencyGraph {
    nodes: GraphNode[];
    /** `deps[n]`: the nodes n waits for, with why (undefined: explicit). */
    deps: Array<Map<number, ImplicitEdge | undefined>>;
    /** The node an entity's start is. */
    startOf(entity: AstNode): number | undefined;
    /** The node an entity's end is. */
    endOf(entity: AstNode): number | undefined;
    /** The node a reference to `id` waits for (its end). */
    endOfId(id: string): number | undefined;
    /** The node a `before:id` holds back (its start). */
    startOfId(id: string): number | undefined;
    /** True when a path of one or more edges leads from `from` to `to`, or they are equal. */
    reaches(from: number, to: number): boolean;
    /** True when the explicit edge `from -> to` comes from an `after:` (not only a `before:`). */
    isAfter(from: number, to: number): boolean;
    /** True when layout's order makes the edge `from -> to`, even where a reference repeats it. */
    isImplicit(from: number, to: number): boolean;
}

function propsOf(node: AstNode): readonly EntityProperty[] {
    return (node as { properties?: EntityProperty[] }).properties ?? [];
}

function refValues(prop: EntityProperty): string[] {
    return (prop.value !== undefined ? [prop.value] : prop.values).filter(
        (v) => !!v && !ISO_DATE_RE.test(v),
    );
}

/**
 * Builds the graph over `entries`, in order. A swimlane contributes a start
 * and an end node and its track content; every other entry is one node. Callers leave out
 * what is not a schedule edge (wave declarations, teams nested in teams).
 */
export function buildDependencyGraph(entries: Iterable<AstNode>): DependencyGraph {
    const nodes: GraphNode[] = [];
    const deps: Array<Map<number, ImplicitEdge | undefined>> = [];
    const starts = new Map<AstNode, number>();
    const ends = new Map<AstNode, number>();
    const ids = new Map<string, AstNode>();
    const unresolved = new Map<string, number>();
    const owners: AstNode[] = [];
    // Explicit edges an `after:` made, as `from>to`; the rest came from `before:`.
    const afterEdges = new Set<string>();
    // Every implicit edge, as `from>to`, kept when an explicit one replaces it.
    const implicitEdges = new Set<string>();

    const addNode = (node: GraphNode): number => {
        nodes.push(node);
        deps.push(new Map());
        return nodes.length - 1;
    };
    // An explicit edge replaces an implicit one between the same nodes: the
    // author's own reference needs no explaining.
    const addEdge = (from: number, to: number, why?: ImplicitEdge): void => {
        const m = deps[from];
        if (why !== undefined) implicitEdges.add(`${from}>${to}`);
        if (why === undefined) m.set(to, undefined);
        else if (!m.has(to)) m.set(to, why);
    };
    const register = (entity: AstNode, start: number, end: number): void => {
        starts.set(entity, start);
        ends.set(entity, end);
        const name = (entity as { name?: string }).name;
        if (name && !ids.has(name)) ids.set(name, entity);
        owners.push(entity);
    };
    const single = (entity: AstNode): number => {
        const n = addNode({ entity });
        register(entity, n, n);
        return n;
    };
    const startNode = (entity: AstNode): number => starts.get(entity) as number;
    const endNode = (entity: AstNode): number => ends.get(entity) as number;

    // Sequence edges for one swimlane's or group's children, in order.
    const sequence = (flow: SwimlaneDeclaration | GroupBlock, children: TrackNode[]): void => {
        for (let k = 1; k < children.length; k++) {
            const later = children[k];
            const earlier = children[k - 1];
            addEdge(startNode(later), endNode(earlier), {
                kind: 'sequence',
                later,
                earlier,
                flow,
            });
        }
    };

    const visitTrack = (node: TrackNode): void => {
        if (isItemDeclaration(node)) {
            single(node);
            return;
        }
        const s = addNode({ entity: node });
        const e = addNode({ entity: node });
        register(node, s, e);
        addEdge(e, s, { kind: 'span', container: node });
        const children = trackChildren(node);
        for (const child of children) {
            visitTrack(child);
            addEdge(startNode(child), s, { kind: 'inside', child, container: node });
        }
        if (isGroupBlock(node)) {
            sequence(node, children);
            const last = children[children.length - 1];
            if (last) addEdge(e, endNode(last), { kind: 'ends', child: last, container: node });
        } else {
            for (const child of children) {
                addEdge(e, endNode(child), { kind: 'ends', child, container: node });
            }
        }
    };

    for (const entry of entries) {
        if (!isSwimlaneDeclaration(entry)) {
            single(entry);
            continue;
        }
        const s = addNode({ entity: entry });
        const e = addNode({ entity: entry });
        register(entry, s, e);
        addEdge(e, s, { kind: 'span', container: entry });
        const children = trackChildren(entry);
        for (const child of children) {
            visitTrack(child);
            addEdge(startNode(child), s, { kind: 'inside', child, container: entry });
        }
        sequence(entry, children);
        const last = children[children.length - 1];
        if (last) addEdge(e, endNode(last), { kind: 'ends', child: last, container: entry });
    }

    const declared = (id: string): AstNode | undefined => ids.get(id);
    const idNode = (id: string): number => {
        let n = unresolved.get(id);
        if (n === undefined) {
            n = addNode({ id });
            unresolved.set(id, n);
        }
        return n;
    };
    for (const owner of owners) {
        for (const prop of propsOf(owner)) {
            const key = propKey(prop);
            if (key !== 'after' && key !== 'before') continue;
            for (const ref of refValues(prop)) {
                const target = declared(ref);
                if (key === 'after') {
                    const from = startNode(owner);
                    const to = target ? endNode(target) : idNode(ref);
                    addEdge(from, to);
                    afterEdges.add(`${from}>${to}`);
                } else {
                    addEdge(target ? startNode(target) : idNode(ref), endNode(owner));
                }
            }
        }
        // A break's references are edges of its item (specs/break.md §4.5): its
        // `after:r` waits for r's end and its `before:r` for r's start. Both are
        // `after:`-class edges, since a break's `before:` is hard (it sets the
        // resume date), so a loop through either is an error, lane order
        // included. An offset (`2w`, `50%`) is no reference.
        if (isItemDeclaration(owner)) {
            for (const brk of owner.breaks) {
                for (const prop of brk.properties) {
                    const key = propKey(prop);
                    if (key !== 'after' && key !== 'before') continue;
                    for (const ref of refValues(prop)) {
                        if (isBreakOffset(ref)) continue;
                        const target = declared(ref);
                        const from = startNode(owner);
                        const to =
                            key === 'after'
                                ? target
                                    ? endNode(target)
                                    : idNode(ref)
                                : target
                                  ? startNode(target)
                                  : idNode(ref);
                        addEdge(from, to);
                        afterEdges.add(`${from}>${to}`);
                    }
                }
            }
        }
    }

    const reaches = (from: number, to: number): boolean => {
        const seen = new Set<number>([from]);
        const stack = [from];
        while (stack.length > 0) {
            const n = stack.pop() as number;
            if (n === to) return true;
            for (const next of deps[n].keys()) {
                if (!seen.has(next)) {
                    seen.add(next);
                    stack.push(next);
                }
            }
        }
        return false;
    };

    return {
        nodes,
        deps,
        startOf: (entity) => starts.get(entity),
        endOf: (entity) => ends.get(entity),
        endOfId: (id) => {
            const target = declared(id);
            return target ? ends.get(target) : unresolved.get(id);
        },
        startOfId: (id) => {
            const target = declared(id);
            return target ? starts.get(target) : unresolved.get(id);
        },
        reaches,
        isAfter: (from, to) => afterEdges.has(`${from}>${to}`),
        isImplicit: (from, to) => implicitEdges.has(`${from}>${to}`),
    };
}

/**
 * The loops to report, each as its node path closed by its first node
 * (`[a, b, a]`). Implicit edges alone never close a loop, so every loop holds
 * an explicit edge: for each explicit edge inside a strongly connected
 * component, in node order, the shortest loop through it, starting at the
 * edge's waiting end (the owner of an `after:`, the target of a `before:`). A
 * loop with the same explicit edges as an earlier one is left out, so one
 * mistake reads as one loop however many implicit paths close it.
 *
 * A loop of explicit edges alone is searched without the implicit edges, so
 * one is always reported. A loop that runs through an implicit edge is
 * reported only when it survives with the `before:` edges removed (the graph
 * `hasScheduleLoop` walks). A `before:` is soft: a loop that needs one to
 * close (`item a`, then `item b before:a`; or `after:` plus a `before:` on
 * the enclosing lane or group) cannot move a date, so layout paints the
 * overrun instead.
 */
export function findCycles(graph: DependencyGraph): number[][] {
    const out: number[][] = [];
    const covered = new Set<string>();
    const report = (cycle: number[]): void => {
        const explicit: string[] = [];
        for (let k = 1; k < cycle.length; k++) {
            if (graph.deps[cycle[k - 1]].get(cycle[k]) === undefined) {
                explicit.push(`${cycle[k - 1]}>${cycle[k]}`);
            }
        }
        const key = explicit.sort().join(',');
        if (covered.has(key)) return;
        covered.add(key);
        out.push(cycle);
    };

    // Loops of explicit edges alone, whichever keys made them: searched in
    // the graph without its implicit edges, so a shorter loop through lane
    // order can never hide one.
    const explicitOnly: DependencyGraph = {
        ...graph,
        deps: graph.deps.map((m) => new Map([...m].filter(([, why]) => why === undefined))),
    };
    const explicitComponent = components(explicitOnly);
    for (let u = 0; u < graph.nodes.length; u++) {
        for (const v of explicitOnly.deps[u].keys()) {
            if (explicitComponent[v] !== explicitComponent[u]) continue;
            const back = shortestPath(explicitOnly, explicitComponent, v, u);
            if (back) report([u, ...back]);
        }
    }

    // Loops through an implicit edge, searched in the graph `hasScheduleLoop`
    // uses (`before:` edges removed), so a loop that needs a `before:` to
    // close is left to layout, which paints it as an overrun.
    const afterOnly = scheduleGraph(graph);
    const component = components(afterOnly);
    for (let u = 0; u < graph.nodes.length; u++) {
        for (const [v, why] of afterOnly.deps[u]) {
            if (why !== undefined || !graph.isAfter(u, v)) continue;
            if (component[v] !== component[u]) continue;
            const back = shortestPath(afterOnly, component, v, u);
            if (!back) continue;
            const cycle = [u, ...back];
            let hasImplicit = false;
            for (let k = 1; k < cycle.length && !hasImplicit; k++) {
                hasImplicit = afterOnly.deps[cycle[k - 1]].get(cycle[k]) !== undefined;
            }
            if (hasImplicit) report(cycle);
        }
    }
    return out;
}

/**
 * True when the `after:` references and the order layout schedules in
 * (sequence, containment) form a loop over `lanes`: the loops the layout
 * engines cannot settle. `before:` is left out, since it never moves a date.
 * Engine C calls it per scope before honouring forward references, so a
 * loop costs one walk instead of walking until a cap.
 */
export function hasScheduleLoop(lanes: Iterable<SwimlaneDeclaration>): boolean {
    const afterOnly = scheduleGraph(buildDependencyGraph(lanes));
    const component = components(afterOnly);
    const size = new Map<number, number>();
    for (let u = 0; u < component.length; u++) {
        if (afterOnly.deps[u].has(u)) return true;
        const c = component[u];
        const n = (size.get(c) ?? 0) + 1;
        if (n > 1) return true;
        size.set(c, n);
    }
    return false;
}

/**
 * The graph layout schedules by: every edge but a `before:` one, which never
 * moves a date (a `before:` that repeats an implicit edge stays). A loop in
 * it is one rule 25 reports; a loop only the full graph has needs a
 * `before:` to close and is painted as an overrun.
 */
export function scheduleGraph(graph: DependencyGraph): DependencyGraph {
    const deps = graph.deps.map(
        (m, u) =>
            new Map(
                [...m].filter(
                    ([v, why]) =>
                        why !== undefined || graph.isAfter(u, v) || graph.isImplicit(u, v),
                ),
            ),
    );
    const reaches = (from: number, to: number): boolean => {
        const seen = new Set<number>([from]);
        const stack = [from];
        while (stack.length > 0) {
            const n = stack.pop() as number;
            if (n === to) return true;
            for (const next of deps[n].keys()) {
                if (!seen.has(next)) {
                    seen.add(next);
                    stack.push(next);
                }
            }
        }
        return false;
    };
    return { ...graph, deps, reaches };
}

// The shortest path from `from` to `to` inside their component, both ends
// included (`[from]` when they are equal); breadth first, edges in order.
function shortestPath(
    graph: DependencyGraph,
    component: Int32Array,
    from: number,
    to: number,
): number[] | undefined {
    if (from === to) return [from];
    const parent = new Map<number, number>([[from, -1]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const n = queue[head];
        for (const next of graph.deps[n].keys()) {
            if (parent.has(next) || component[next] !== component[from]) continue;
            parent.set(next, n);
            if (next === to) {
                const path: number[] = [];
                for (let p = to; p !== -1; p = parent.get(p) as number) path.push(p);
                return path.reverse();
            }
            queue.push(next);
        }
    }
    return undefined;
}

// Strongly connected components (Tarjan), iterative so a long swimlane does
// not exhaust the call stack. Two nodes share a component when each reaches
// the other.
function components(graph: DependencyGraph): Int32Array {
    const n = graph.nodes.length;
    const index = new Int32Array(n).fill(-1);
    const low = new Int32Array(n);
    const component = new Int32Array(n).fill(-1);
    const onStack = new Uint8Array(n);
    const stack: number[] = [];
    let next = 0;
    let count = 0;
    for (let root = 0; root < n; root++) {
        if (index[root] !== -1) continue;
        const frames: Array<{ node: number; edges: Iterator<number> }> = [];
        const enter = (node: number): void => {
            index[node] = next;
            low[node] = next;
            next++;
            stack.push(node);
            onStack[node] = 1;
            frames.push({ node, edges: graph.deps[node].keys() });
        };
        enter(root);
        while (frames.length > 0) {
            const frame = frames[frames.length - 1];
            const step = frame.edges.next();
            if (!step.done) {
                const w = step.value;
                if (index[w] === -1) enter(w);
                else if (onStack[w]) low[frame.node] = Math.min(low[frame.node], index[w]);
                continue;
            }
            frames.pop();
            const v = frame.node;
            if (frames.length > 0) {
                const parent = frames[frames.length - 1].node;
                low[parent] = Math.min(low[parent], low[v]);
            }
            if (low[v] === index[v]) {
                let w: number;
                do {
                    w = stack.pop() as number;
                    onStack[w] = 0;
                    component[w] = count;
                } while (w !== v);
                count++;
            }
        }
    }
    return component;
}
